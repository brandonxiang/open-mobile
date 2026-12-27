import { docsData } from './docs-data.js';

const translations = {
  en: {
    'meta.homeTitle': 'OpenMob — a real phone in the browser, an agent that asks first',
    'meta.homeDescription':
      'OpenMob mirrors an Android phone or emulator into the browser, lets an AI agent operate it with approval gates, and replays recorded paths as memories on a schedule.',
    'nav.home': 'Home',
    'nav.docs': 'Docs',
    'nav.features': 'Modules',
    'nav.highlight': 'Replay',
    'nav.install': 'Quick start',
    'hero.eyebrow': 'Local-first · Android over USB or emulator · Mirror · Agent · Replay',
    'hero.title':
      'A real phone in the browser.<br /><span class="hl">An agent that asks first — and repeats your workflow.</span>',
    'hero.lede':
      'OpenMob mirrors an Android phone or emulator into a WebCodecs canvas, hands an AI agent adb eyes and hands with approval gates, and records those paths as memories you can replay on a schedule. Everything runs locally.',
    'hero.ctaPrimary': 'Get started',
    'hero.ctaSecondary': 'Read the docs',
    'hero.readout1dt': 'Stream',
    'hero.readout2dt': 'Agent tools',
    'hero.readout2dd': '8 adb actions',
    'hero.readout3dt': 'Modules',
    'hero.readout3dd': 'Mirror · Agent · Replay',
    'hero.readout4dt': 'Cloud relays',
    'features.eyebrow': 'Modules',
    'features.title': 'Five building blocks, one process.',
    'features.lede':
      'Every module has a chapter in the docs. Pick one to read how it works, or jump straight to the replay walkthrough.',
    'mod.mirror.title': 'Screen mirroring',
    'mod.mirror.body':
      'USB phones and emulators streamed over H.264 to a WebCodecs canvas, with touch and keyboard input sent back to the device.',
    'mod.agent.title': 'Agent with approval gates',
    'mod.agent.body':
      'A local Pi agent reads the control tree, taps and types through adb — and waits for your yes on anything risky.',
    'mod.replay.title': 'Record once, replay on schedule',
    'mod.replay.body':
      'Save what you or the agent did as a memory with semantic anchors, then replay it on demand or on an interval, daily or weekly plan.',
    'mod.cli.title': 'One command line',
    'mod.cli.body':
      'Serve the app, replay a memory, list memories, check the environment or upgrade — all from openmob.',
    'mod.safety.title': 'Guardrails and boundaries',
    'mod.safety.body':
      'Risk classes, per-run approval, source locking between recorders and a device mutex so nothing fights over the phone.',
    'mod.start.title': 'Bring the bench up',
    'mod.start.body':
      'Node.js 20+, adb on PATH and a Chromium browser. Clone, build, run and pick your device.',
    'highlight.eyebrow': 'Replay module',
    'highlight.title': 'Record once, replay on schedule.',
    'highlight.lede':
      'A memory is a sequence of actions with semantic anchors. Record it by hand or from an agent run, then replay it for regression checks or unattended routines.',
    'highlight.cta': 'Read the Replay docs',
    'highlight.b1.title': 'Two recording sources',
    'highlight.b1.body':
      'Operate the mirrored phone by hand, or start an agent recording in a conversation. One memory keeps one source; the other channel is locked while recording.',
    'highlight.b2.title': 'Anchors that survive changes',
    'highlight.b2.body':
      'Each step locates its target by resource-id, text, content-desc, then relative bounds — and waits for the screen to settle before acting.',
    'highlight.b3.title': 'Inspectable runs',
    'highlight.b3.body':
      'Live step progress with cancel, failure screenshots, retry from the failed step, and a 20-run history per memory.',
    'highlight.b4.title': 'Scheduled and locked',
    'highlight.b4.body':
      'Run every N minutes, daily or weekly from the local sidecar — with a device mutex so recording, agent runs and replays never fight over one phone.',
    'install.eyebrow': 'Quick start',
    'install.title': 'One command to bring the bench up.',
    'install.lede':
      'You need Node.js 20+, adb on your PATH, a Chromium-based browser and an Android phone with USB debugging enabled — or an emulator already visible in adb devices.',
    'install.note':
      'WebCodecs needs a secure context: use http://localhost or http://127.0.0.1, or put HTTPS in front of the server.',
    'install.cli1':
      'Starts the local sidecar (web app + agent API + scheduler) and opens the browser.',
    'install.cli2': 'Replay one memory now on the connected device.',
    'install.cli3': 'List memories with source, steps, last result and next run.',
    'install.cli4': 'Check Node, web build, Pi models, adb devices, port and update state.',
    'meta.docsTitle': 'OpenMob Docs — mirror, agent, replay',
    'meta.docsDescription':
      'OpenMob documentation: mirror an Android phone into the browser, let an AI agent operate it with approval gates, and record those paths as replayable memories on a schedule.',
    skip: 'Skip to content',
    'theme.toDark': 'Switch to dark mode',
    'theme.toLight': 'Switch to light mode',
    'header.badge': 'Docs',
    'docs.menuToggle': 'Toggle navigation',
    'docs.sidebarNote':
      'Every module runs locally on your machine: the web app, the agent API and the scheduler are served by one sidecar process.',
    'docs.groupStart': 'Get started',
    'docs.groupModules': 'Modules',
    'docs.groupRef': 'Reference',
    'nav.overview': 'Overview',
    'nav.quickstart': 'Quick start',
    'nav.mirror': 'Mirror',
    'nav.agent': 'Agent',
    'nav.replay': 'Replay',
    'nav.cli': 'CLI',
    'nav.safety': 'Safety & limits',
    'rig.title': 'session · pixel-7-usb',
    'rig.tabScreen': 'Screen',
    'rig.tabTree': 'UI tree',
    'rig.caption': 'Tap Wi-Fi · touch input forwarded over /api/device/control',
    'rig.modeLabel': 'Approval policy',
    'rig.modeAsk': 'Always ask',
    'rig.modeSafe': 'Auto-safe (default)',
    'rig.modeFull': 'Full approve',
    'rig.run': 'Run the agent',
    'demo.prompt': 'Open Settings and Wi-Fi, then tell me which network is connected.',
    'demo.noteStart': 'Pick an approval policy, then run the agent.',
    'demo.noteRunning': 'Agent is working…',
    'demo.noteWaiting': 'Waiting for your decision.',
    'demo.noteRejected': 'Cancelled. Nothing was touched on the device.',
    'demo.noteDone': 'Session finished. 4 tool calls, all recorded locally.',
    'demo.approvalTitle': 'Approval required',
    'demo.approvalBody': 'Allow {tool} to run? This is a {risk}-risk action.',
    'demo.approve': 'Approve',
    'demo.reject': 'Reject',
    'demo.risk.read': 'read',
    'demo.risk.interactive': 'interactive',
    'demo.risk.high': 'high',
    'demo.tapMeta': 'Tap node #14 · Wi-Fi',
    'demo.uiaMeta': 'Read 38 nodes from Settings',
    'demo.uiwifiMeta': 'Read Wi-Fi screen (24 nodes)',
    'demo.stopMeta': 'am force-stop com.android.settings',
    'demo.answer': 'Wi-Fi is on and connected to Home-5G.',
    'install.copy': 'Copy',
    'install.copied': 'Copied',
    'footer.tagline': 'Mirror a real Android device. Keep the agent on a leash.',
    'footer.readme': 'README',
    'footer.issues': 'Issues',
  },
  zh: {
    'meta.homeTitle': 'OpenMob — 把真机放进浏览器，让 AI 动手前先问你',
    'meta.homeDescription':
      'OpenMob 把 Android 手机或模拟器投屏到浏览器，在审批护栏下交给 AI Agent 操作，并把操作路径录成可按计划回放的记忆。',
    'nav.home': '首页',
    'nav.docs': '文档',
    'nav.features': '模块',
    'nav.highlight': '记忆回放',
    'nav.install': '快速开始',
    'hero.eyebrow': '本地优先 · USB 真机或模拟器 · 投屏 · Agent · 记忆回放',
    'hero.title':
      '把真机放进浏览器，<br /><span class="hl">让 Agent 动手前先问你，还能替你重复流程。</span>',
    'hero.lede':
      'OpenMob 把 Android 真机或模拟器投到 WebCodecs 画布，在审批护栏下把 adb 的眼睛和双手交给 AI Agent，并把操作路径录成可按计划回放的记忆。全部在本机完成。',
    'hero.ctaPrimary': '开始使用',
    'hero.ctaSecondary': '阅读文档',
    'hero.readout1dt': '视频流',
    'hero.readout2dt': 'Agent 工具',
    'hero.readout2dd': '8 个 adb 动作',
    'hero.readout3dt': '模块',
    'hero.readout3dd': '投屏 · Agent · 记忆回放',
    'hero.readout4dt': '云端中转',
    'features.eyebrow': '模块',
    'features.title': '五块能力，一个进程。',
    'features.lede':
      '每个模块在文档里都有独立章节。挑一个看看它是怎么工作的，或者直接跳到记忆回放。',
    'mod.mirror.title': '屏幕镜像',
    'mod.mirror.body':
      'USB 真机与模拟器以 H.264 推到 WebCodecs 画布，触摸、滑动与键盘输入再回传给设备。',
    'mod.agent.title': '带审批关卡的 Agent',
    'mod.agent.body': '本地 Pi Agent 读取控件树，通过 adb 点击、输入，遇到有风险的动作先等你确认。',
    'mod.replay.title': '录一次，按计划回放',
    'mod.replay.body':
      '把你或 Agent 的操作存成带语义锚点的记忆，支持立即回放，也支持间隔、每天或每周的定时计划。',
    'mod.cli.title': '一条命令行',
    'mod.cli.body': '启动服务、回放记忆、列出记忆、检查环境或升级，全部通过 openmob 完成。',
    'mod.safety.title': '护栏与边界',
    'mod.safety.body': '风险分级、逐轮审批、录制来源锁定和设备互斥锁，避免多个任务同时抢一台手机。',
    'mod.start.title': '把工作台搭起来',
    'mod.start.body':
      'Node.js 20+、PATH 中的 adb 与 Chromium 浏览器；克隆、构建、运行，然后选择设备。',
    'highlight.eyebrow': '记忆回放模块',
    'highlight.title': '录一次，之后按计划自己跑。',
    'highlight.lede':
      '记忆是一串带语义锚点的动作。你可以亲手操作录下来，也可以从一轮 Agent 对话里直接录，之后用于回归验证或无人值守的定期操作。',
    'highlight.cta': '阅读 Replay 文档',
    'highlight.b1.title': '两种录制来源',
    'highlight.b1.body':
      '在镜像上亲手操作，或在对话里开启 Agent 录制。一条记忆只保留一种来源，录制时另一条通道会被锁定。',
    'highlight.b2.title': '不惧变化的锚点',
    'highlight.b2.body':
      '每一步按 resource-id、文本、content-desc、相对 bounds 依次定位目标，执行前先等界面稳定。',
    'highlight.b3.title': '可观察的回放',
    'highlight.b3.body':
      '逐步进度与取消运行、失败截图、从失败步骤重试，每条记忆保留最近 20 次运行历史。',
    'highlight.b4.title': '定时与互斥',
    'highlight.b4.body':
      '由本地 sidecar 按每 N 分钟、每天或每周触发；设备互斥锁保证录制、Agent 与回放不会同时抢一台手机。',
    'install.eyebrow': '快速开始',
    'install.title': '一条命令，把工作台搭起来。',
    'install.lede':
      '需要 Node.js 20+、PATH 中的 adb、Chromium 内核浏览器，以及一台开启 USB 调试的 Android 手机；或者一台已出现在 adb devices 里的 Android 模拟器。',
    'install.note':
      'WebCodecs 需要安全上下文：请使用 http://localhost 或 http://127.0.0.1，或在服务前加一层 HTTPS。',
    'install.cli1': '启动本地 sidecar（网页 + Agent API + 调度器）并打开浏览器。',
    'install.cli2': '在已连接设备上立即回放一条记忆。',
    'install.cli3': '列出记忆及其来源、步数、上次结果与下次运行时间。',
    'install.cli4': '检查 Node、网页构建、Pi 模型、adb 设备、端口与更新状态。',
    'meta.docsTitle': 'OpenMob 文档 — 投屏、Agent、记忆回放',
    'meta.docsDescription':
      'OpenMob 文档：把 Android 手机投屏到浏览器，让 AI Agent 在审批护栏下操作，并把操作路径录成可按计划回放的记忆。',
    skip: '跳到正文',
    'theme.toDark': '切换到暗黑模式',
    'theme.toLight': '切换到浅色模式',
    'header.badge': '文档',
    'docs.menuToggle': '展开或收起文档目录',
    'docs.sidebarNote':
      '所有模块都跑在你自己的电脑上：网页、Agent API 与调度器由同一个本地 sidecar 进程提供。',
    'docs.groupStart': '开始',
    'docs.groupModules': '模块',
    'docs.groupRef': '参考',
    'nav.overview': '概览',
    'nav.quickstart': '快速开始',
    'nav.mirror': '投屏 Mirror',
    'nav.agent': 'Agent 对话',
    'nav.replay': '记忆回放 Replay',
    'nav.cli': 'CLI 命令',
    'nav.safety': '安全与边界',
    'rig.title': '会话 · pixel-7-usb',
    'rig.tabScreen': '屏幕',
    'rig.tabTree': '控件树',
    'rig.caption': '点击 Wi-Fi · 触摸事件经 /api/device/control 回传',
    'rig.modeLabel': '审批策略',
    'rig.modeAsk': '每次都确认',
    'rig.modeSafe': '仅高风险确认（默认）',
    'rig.modeFull': '全部自动执行',
    'rig.run': '运行 Agent',
    'demo.prompt': '打开设置和 Wi-Fi，告诉我当前连的是哪个网络。',
    'demo.noteStart': '选择审批策略，然后运行 Agent。',
    'demo.noteRunning': 'Agent 正在执行…',
    'demo.noteWaiting': '等待你的决定。',
    'demo.noteRejected': '已取消，设备上什么也没有改动。',
    'demo.noteDone': '会话结束。4 次工具调用，全部记录在本地。',
    'demo.approvalTitle': '需要你的确认',
    'demo.approvalBody': '允许执行 {tool} 吗？这是 {risk} 风险操作。',
    'demo.approve': '允许',
    'demo.reject': '拒绝',
    'demo.risk.read': '只读',
    'demo.risk.interactive': '交互',
    'demo.risk.high': '高风险',
    'demo.tapMeta': '点击节点 #14 · Wi-Fi',
    'demo.uiaMeta': '读取设置页的 38 个控件',
    'demo.uiwifiMeta': '读取 Wi-Fi 页面（24 个控件）',
    'demo.stopMeta': 'am force-stop com.android.settings',
    'demo.answer': 'Wi-Fi 已开启，当前连接的是 Home-5G。',
    'install.copy': '复制',
    'install.copied': '已复制',
    'footer.tagline': '镜像一台真实的 Android 设备或模拟器，也给 Agent 系上牵引绳。',
    'footer.readme': 'README',
    'footer.issues': '问题反馈',
  },
};

const STORAGE_KEY = 'openmob-site-lang';
const THEME_KEY = 'openmob-site-theme';
let currentLang = 'en';

function detectLang() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'en' || stored === 'zh') return stored;
  } catch {
    /* ignore */
  }
  return navigator.language && navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

function t(key) {
  return translations[currentLang][key] ?? translations.en[key] ?? key;
}

function applyLang(lang, { rerender = true } = {}) {
  currentLang = lang;
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  const isDocsPage = document.body.dataset.page === 'docs';
  const title = t(isDocsPage ? 'meta.docsTitle' : 'meta.homeTitle');
  document.title = title;
  const meta = document.querySelector('meta[name="description"]');
  if (meta)
    meta.setAttribute('content', t(isDocsPage ? 'meta.docsDescription' : 'meta.homeDescription'));

  document.querySelectorAll('[data-doc]').forEach((el) => {
    const html = docsData[lang] && docsData[lang][el.dataset.doc];
    if (typeof html === 'string') el.innerHTML = html;
  });

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });

  document.querySelectorAll('.lang-switch button').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.lang === lang));
  });

  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* ignore */
  }

  updateThemeUi();
  if (rerender) resetDemo();
}

/* ---------- Theme ---------- */

function currentTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function updateThemeUi() {
  const dark = currentTheme() === 'dark';
  const label = t(dark ? 'theme.toLight' : 'theme.toDark');
  const button = document.getElementById('themeToggle');
  if (button) {
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0b1511' : '#f2f5f2');
}

function setTheme(theme, persist = true) {
  document.documentElement.dataset.theme = theme;
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }
  }
  updateThemeUi();
}

/* ---------- Interactive bench demo ---------- */

const steps = [
  { tool: 'ui', risk: 'read', meta: 'demo.uiaMeta', node: '11' },
  { tool: 'tap', risk: 'interactive', meta: 'demo.tapMeta', node: '14', tap: true },
  { tool: 'ui', risk: 'read', meta: 'demo.uiwifiMeta', node: '14' },
  { tool: 'adbShell', risk: 'high', meta: 'demo.stopMeta', node: '14' },
];

const transcript = document.getElementById('transcript');
const approvalSlot = document.getElementById('approvalSlot');
const runButton = document.getElementById('runDemo');
const modeSelect = document.getElementById('modeSelect');
const phone = document.getElementById('phone');
const tapRing = document.getElementById('tapRing');

let runToken = 0;
let running = false;

function wait(ms, token) {
  return new Promise((resolve) => {
    setTimeout(() => resolve(token === runToken), ms);
  });
}

function clearHighlights() {
  document.querySelectorAll('.is-lit').forEach((el) => el.classList.remove('is-lit'));
}

function highlightNode(node) {
  clearHighlights();
  if (!node) return;
  document.querySelectorAll(`[data-node="${node}"]`).forEach((el) => el.classList.add('is-lit'));
}

function pulseTap(node) {
  if (phone.dataset.view !== 'screen') return;
  const screen = phone.querySelector('.phone-screen');
  const row = screen.querySelector(`[data-node="${node}"]`);
  if (!screen || !row) return;
  const screenRect = screen.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  tapRing.style.left = `${rowRect.left + rowRect.width * 0.72 - screenRect.left}px`;
  tapRing.style.top = `${rowRect.top + rowRect.height / 2 - screenRect.top}px`;
  tapRing.classList.remove('pulse');
  tapRing.offsetWidth;
  tapRing.classList.add('pulse');
}

function riskLabel(risk) {
  return t(`demo.risk.${risk}`);
}

function makeStepEl(step) {
  const el = document.createElement('div');
  el.className = 'step is-active';

  const tool = document.createElement('span');
  tool.className = 'step-tool';
  tool.textContent = step.tool;

  const summary = document.createElement('span');
  summary.className = 'step-summary';
  summary.textContent = t(step.meta);

  const risk = document.createElement('span');
  risk.className = `risk risk-${step.risk}`;
  risk.textContent = riskLabel(step.risk);

  el.append(tool, summary, risk);
  return el;
}

function setNote(text, withAnswer = false) {
  const note = document.createElement('p');
  note.className = 'console-note';
  note.textContent = text;
  if (withAnswer) {
    const answer = document.createElement('div');
    answer.className = 'console-answer';
    answer.textContent = t('demo.answer');
    transcript.append(answer);
  } else {
    transcript.append(note);
  }
  transcript.scrollTop = transcript.scrollHeight;
}

function clearApproval() {
  approvalSlot.innerHTML = '';
}

function requestApproval(step) {
  return new Promise((resolve) => {
    const card = document.createElement('div');
    card.className = 'approval-card';

    const head = document.createElement('div');
    head.className = 'approval-head';
    const title = document.createElement('span');
    title.textContent = t('demo.approvalTitle');
    const risk = document.createElement('span');
    risk.textContent = riskLabel(step.risk);
    head.append(title, risk);

    const body = document.createElement('p');
    body.textContent = t('demo.approvalBody')
      .replace('{tool}', step.tool)
      .replace('{risk}', riskLabel(step.risk).toLowerCase());

    const actions = document.createElement('div');
    actions.className = 'approval-actions';

    const approve = document.createElement('button');
    approve.type = 'button';
    approve.className = 'approve';
    approve.textContent = t('demo.approve');

    const reject = document.createElement('button');
    reject.type = 'button';
    reject.textContent = t('demo.reject');

    const settle = (allowed) => {
      approve.disabled = true;
      reject.disabled = true;
      clearApproval();
      resolve(allowed);
    };
    approve.addEventListener('click', () => settle(true));
    reject.addEventListener('click', () => settle(false));

    actions.append(approve, reject);
    card.append(head, body, actions);
    approvalSlot.replaceChildren(card);
    approve.focus({ preventScroll: true });
  });
}

function needsApproval(risk, mode) {
  if (risk === 'read') return false;
  if (mode === 'full-approve') return false;
  if (mode === 'always-ask') return true;
  return risk === 'high'; // auto-safe
}

function resetDemo() {
  if (!runButton || !transcript || !approvalSlot || !phone || !tapRing) return;
  runToken += 1;
  running = false;
  transcript.innerHTML = '';
  clearApproval();
  clearHighlights();
  runButton.disabled = false;
  runButton.textContent = t('rig.run');
  setNote(t('demo.noteStart'));
}

async function runDemo() {
  if (running || !runButton || !transcript || !modeSelect) return;
  const token = ++runToken;
  running = true;
  runButton.disabled = true;
  runButton.textContent = t('demo.noteRunning');
  transcript.innerHTML = '';
  clearApproval();
  clearHighlights();
  setNote(t('demo.noteRunning'));

  for (const step of steps) {
    if (token !== runToken) return;
    const el = makeStepEl(step);
    transcript.append(el);
    transcript.scrollTop = transcript.scrollHeight;
    highlightNode(step.node);
    if (step.tap) pulseTap(step.node);

    const mode = modeSelect.value;
    if (needsApproval(step.risk, mode)) {
      setNote(t('demo.noteWaiting'));
      const allowed = await requestApproval(step);
      if (token !== runToken) return;
      if (!allowed) {
        el.classList.remove('is-active');
        el.classList.add('is-blocked');
        clearHighlights();
        setNote(t('demo.noteRejected'));
        finish(token);
        return;
      }
      if (step.tap) pulseTap(step.node);
    }

    const ok = await wait(620, token);
    if (!ok) return;
    el.classList.remove('is-active');
    el.classList.add('is-done');
  }

  if (token !== runToken) return;
  highlightNode(null);
  clearHighlights();
  setNote(t('demo.noteDone'), true);
  finish(token);
}

function finish(token) {
  if (token !== runToken) return;
  running = false;
  runButton.disabled = false;
  runButton.textContent = t('rig.run');
}

/* ---------- Wiring ---------- */

document.querySelectorAll('.lang-switch button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.lang !== currentLang) applyLang(btn.dataset.lang);
  });
});

document.getElementById('themeToggle')?.addEventListener('click', () => {
  setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
});

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (event) => {
  try {
    if (localStorage.getItem(THEME_KEY)) return;
  } catch {
    /* ignore */
  }
  setTheme(event.matches ? 'dark' : 'light', false);
});

document.querySelectorAll('.view-toggle button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const view = btn.dataset.view;
    phone.dataset.view = view;
    document.querySelectorAll('.view-toggle button').forEach((b) => {
      b.setAttribute('aria-selected', String(b === btn));
    });
  });
});

runButton?.addEventListener('click', () => {
  runDemo();
});

modeSelect?.addEventListener('change', () => {
  if (!running) resetDemo();
});

document.addEventListener('click', async (event) => {
  const btn = event.target instanceof Element ? event.target.closest('.copy-btn') : null;
  if (!btn) return;
  const terminal = btn.closest('.terminal');
  const target = btn.dataset.copy
    ? document.querySelector(btn.dataset.copy)
    : terminal?.querySelector('pre');
  if (!target) return;
  const text = target.innerText
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n')
    .trim();
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = t('install.copied');
    setTimeout(() => {
      btn.textContent = t('install.copy');
    }, 1600);
  } catch {
    /* clipboard unavailable; leave label unchanged */
  }
});

applyLang(detectLang(), { rerender: false });
updateThemeUi();
resetDemo();

/* ---------- Docs navigation ---------- */

const docsSidebar = document.getElementById('docsSidebar');
const docsMenuToggle = document.getElementById('docsMenuToggle');
const docsScrim = document.getElementById('docsScrim');
const docsNavLinks = Array.from(document.querySelectorAll('.docs-nav a'));

function setDocsNavOpen(open) {
  document.body.classList.toggle('docs-nav-open', open);
  docsMenuToggle?.setAttribute('aria-expanded', String(open));
}

docsMenuToggle?.addEventListener('click', () => {
  setDocsNavOpen(!document.body.classList.contains('docs-nav-open'));
});
docsScrim?.addEventListener('click', () => setDocsNavOpen(false));
docsNavLinks.forEach((link) => link.addEventListener('click', () => setDocsNavOpen(false)));
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setDocsNavOpen(false);
});

const docSections = Array.from(document.querySelectorAll('.doc-section'));
function syncDocsNav() {
  if (docSections.length === 0) return;
  let activeId = docSections[0].id;
  for (const section of docSections) {
    if (section.getBoundingClientRect().top <= 140) activeId = section.id;
  }
  docsNavLinks.forEach((link) => {
    link.classList.toggle('is-active', link.getAttribute('href') === `#${activeId}`);
  });
}
window.addEventListener('scroll', syncDocsNav, { passive: true });
window.addEventListener('resize', syncDocsNav);
syncDocsNav();
if (docsSidebar) docsSidebar.dataset.ready = 'true';
