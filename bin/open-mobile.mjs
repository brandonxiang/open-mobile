#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const entry = new URL('../dist-server/cli.mjs', import.meta.url);

if (!existsSync(fileURLToPath(entry))) {
  console.error('open-mobile: dist-server/cli.mjs not found.');
  console.error('Build it first: vp run build');
  process.exit(1);
}

await import(entry.href);
