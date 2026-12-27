#!/usr/bin/env node
// Renders docs/<lang>/*.md into site/docs-data.js (a zero-dependency mini Markdown subset).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = path.join(repoRoot, 'docs');
const outFile = path.join(repoRoot, 'site', 'docs-data.js');

const LANGS = ['en', 'zh'];
const SLUGS = ['overview', 'quickstart', 'mirror', 'agent', 'replay', 'cli', 'safety'];

function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInline(text) {
  const codes = [];
  let html = escapeHtml(text).replace(/`([^`]+)`/g, (_match, code) => {
    codes.push(code);
    return `\uE000${codes.length - 1}\uE000`;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label, href) => {
    const safeHref = /^(?:#|https?:\/\/|mailto:|\.?\/)/.test(href) ? href : '#';
    const external = /^https?:\/\//.test(safeHref);
    const attrs = external ? ' target="_blank" rel="noreferrer"' : '';
    return `<a href="${safeHref}"${attrs}>${label}</a>`;
  });
  html = html.replace(
    /\uE000(\d+)\uE000/g,
    (_match, index) => `<code>${codes[Number(index)]}</code>`,
  );
  return html;
}

function renderCodeBlock(label, lines) {
  const lang = label || 'code';
  const code = lines.join('\n');
  return [
    '<div class="terminal">',
    `<div class="terminal-bar"><span>${escapeHtml(lang)}</span><button class="copy-btn" type="button" data-i18n="install.copy">Copy</button></div>`,
    `<pre>${escapeHtml(code)}</pre>`,
    '</div>',
  ].join('');
}

function splitRow(row) {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function renderTable(headerCells, bodyRows) {
  const head = headerCells.map((cell) => `<th>${renderInline(cell)}</th>`).join('');
  const rows = bodyRows
    .map((cells) => `<tr>${cells.map((cell) => `<td>${renderInline(cell)}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="table-scroll"><table class="doc-table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function isTableSeparator(line) {
  return /^\s*\|?\s*:?-{2,}/.test(line);
}

function startsBlock(line) {
  return (
    /^#{1,3}\s+/.test(line) ||
    line.startsWith('```') ||
    line.trimStart().startsWith('|') ||
    line.startsWith('>') ||
    /^[-*]\s+/.test(line) ||
    /^\d+\.\s+/.test(line) ||
    line.trimStart().startsWith('<')
  );
}

/** Converts the Markdown subset used by docs/ into the HTML consumed by site/app.js. */
export function renderMarkdown(markdown) {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index += 1;
      continue;
    }

    if (line.startsWith('```')) {
      const label = line.slice(3).trim();
      const body = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith('```')) {
        body.push(lines[index]);
        index += 1;
      }
      index += 1;
      out.push(renderCodeBlock(label, body));
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`);
      index += 1;
      continue;
    }

    if (
      line.trimStart().startsWith('|') &&
      index + 1 < lines.length &&
      isTableSeparator(lines[index + 1])
    ) {
      const headerCells = splitRow(line);
      index += 2;
      const bodyRows = [];
      while (index < lines.length && lines[index].trimStart().startsWith('|')) {
        bodyRows.push(splitRow(lines[index]));
        index += 1;
      }
      out.push(renderTable(headerCells, bodyRows));
      continue;
    }

    if (line.startsWith('>')) {
      const quote = [];
      while (index < lines.length && lines[index].startsWith('>')) {
        quote.push(lines[index].replace(/^>\s?/, ''));
        index += 1;
      }
      out.push(
        `<blockquote class="doc-callout"><p>${renderInline(quote.join(' ').trim())}</p></blockquote>`,
      );
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const items = [];
      while (index < lines.length && /^[-*]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^[-*]\s+/, ''));
        index += 1;
      }
      out.push(
        `<ul class="doc-list">${items.map((item) => `<li>${renderInline(item)}</li>`).join('')}</ul>`,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items = [];
      while (index < lines.length && /^\d+\.\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\d+\.\s+/, ''));
        index += 1;
      }
      out.push(
        `<ol class="doc-steps">${items.map((item) => `<li>${renderInline(item)}</li>`).join('')}</ol>`,
      );
      continue;
    }

    if (line.trimStart().startsWith('<')) {
      const raw = [];
      while (index < lines.length && lines[index].trim()) {
        raw.push(lines[index]);
        index += 1;
      }
      out.push(raw.join('\n'));
      continue;
    }

    const paragraph = [line.trim()];
    index += 1;
    while (index < lines.length && lines[index].trim() && !startsBlock(lines[index])) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    out.push(`<p>${renderInline(paragraph.join(' '))}</p>`);
  }

  return out.join('\n');
}

function build() {
  const data = {};
  let count = 0;

  for (const lang of LANGS) {
    data[lang] = {};
    for (const slug of SLUGS) {
      const file = path.join(docsDir, lang, `${slug}.md`);
      if (!existsSync(file)) {
        throw new Error(`Missing doc file: ${file}`);
      }
      data[lang][slug] = renderMarkdown(readFileSync(file, 'utf8'));
      count += 1;
    }
  }

  const header =
    '// Generated by scripts/build-docs.mjs from docs/<lang>/*.md — do not edit by hand.\n';
  writeFileSync(outFile, `${header}export const docsData = ${JSON.stringify(data, null, 2)};\n`);
  console.log(`docs: rendered ${count} markdown files into ${path.relative(repoRoot, outFile)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  build();
}
