const translations = {
  en: {
    'meta.title': 'OpenMob — a real phone in the browser, an agent that asks first',
    'meta.description':
      'OpenMob mirrors an Android phone over USB or an Android emulator into the browser and lets an AI agent inspect, tap and type — locally, with approval gates on every risky action.',
    skip: 'Skip to content',
    'theme.toDark': 'Switch to dark mode',
    'theme.toLight': 'Switch to light mode',
    'nav.features': 'Capabilities',
    'nav.loop': 'How it works',
    'nav.why': 'Why it matters',
    'nav.install': 'Quick start',
    'hero.eyebrow': 'Local-first · Android over USB or emulator · AI agent',
    'hero.title':
      'A real phone in the browser.<br /><span class="hl">An agent that asks first.</span>',
    'hero.lede':
      'OpenMob mirrors an Android device — a phone over USB or an emulator — into a WebCodecs canvas, then hands an AI agent adb eyes and hands. Runs on your machine — and every risky move waits for your approval.',
    'hero.ctaPrimary': 'Get started',
    'hero.ctaSecondary': 'Read the source',
    'hero.readout1dt': 'Stream',
    'hero.readout2dt': 'Agent tools',
    'hero.readout2dd': '8 adb actions',
    'hero.readout3dt': 'Approval modes',
    'hero.readout3dd': '3, default auto-safe',
    'hero.readout4dt': 'Cloud relays',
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
    'demo.reset': 'Re-run',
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
    'features.eyebrow': 'Capabilities',
    'features.title': 'Mirror, inspect, act — with guardrails.',
    'features.lede':
      'Six pieces working as one loop. Nothing is mocked: the browser decodes the real device stream and the agent calls real adb on a phone or emulator.',
    'f1.title': 'USB and emulator screen mirroring',
    'f1.body':
      'The server bootstraps scrcpy through adb forward and streams H.264 to the page. WebCodecs decodes it, and pointer events travel back as touch gestures. Works with a USB phone or an emulator already visible to adb — no vendor driver, no plugins.',
    'f2.title': 'An agent that reads the screen',
    'f2.body':
      'Before choosing an action, the agent can dump the Android control tree, take a screenshot and check which app is in front. It works from the screen as it actually is, not from guesswork.',
    'f3.title': 'Eight tools, one phone',
    'f3.body':
      'Tap or long-press a node or coordinate, swipe, type up to 500 characters, send keys, launch or list apps, and fall back to adb shell when nothing else fits.',
    'f4.title': 'Risk-aware approval gates',
    'f4.body':
      'Every tool call is classified read, interactive or high. Pick always-ask, auto-safe (only high-risk confirms) or full-approve. Reject a request and the session stops without touching the device.',
    'f4.meta': 'read / interactive / high · per-run approval',
    'f5.title': 'Bring your own model',
    'f5.body':
      'The Pi SDK drives the agent with thinking enabled. Pick any provider you have keys for — OpenAI-compatible, DeepSeek or Anthropic — from a searchable model list. Reasoning and tool steps fold into a “thinking & actions” block per reply.',
    'f6.title': 'No account, no cloud relay',
    'f6.body':
      'The CLI serves the web app and agent API from localhost. Device traffic stays on USB, keys stay on disk, and each conversation is persisted under ~/.openmob/sessions so history can be rebuilt.',
    'loop.eyebrow': 'How it works',
    'loop.title': 'One loop, five beats.',
    'loop.lede':
      'Each turn is a short, inspectable run over server-sent events. You always see what the agent looked at, what it wants to do, and why.',
    'loop.toolsKicker': 'THE TOOLSET',
    'loop.toolsCopy':
      'Shell commands pass a safety classifier: read-only probes are cheap, input commands are interactive, and anything with shell metacharacters is high risk.',
    'beat1.title': 'Connect',
    'beat1.body':
      'Plug in an Android phone with USB debugging on — or start an emulator — pick it from the device list, and the H.264 stream starts in the browser.',
    'beat2.title': 'Inspect',
    'beat2.body':
      'The agent reads the control tree, captures a screenshot or checks the foreground app and device state.',
    'beat3.title': 'Decide',
    'beat3.body':
      'The Pi agent thinks with reasoning enabled and proposes the next tool call, with a plain-language summary.',
    'beat4.title': 'Approve',
    'beat4.body':
      'The risk classifier and approval policy decide whether the call runs immediately or waits for your yes or no.',
    'beat5.title': 'Act & record',
    'beat5.body':
      'The tool runs through adb, its result feeds back into the loop, and the whole session is saved locally for history.',
    'why.eyebrow': 'Why it matters',
    'why.title': 'Automation that can touch reality needs a brake and a paper trail.',
    'why.statement':
      'OpenMob turns the phone on your desk into an inspectable, automatable surface — one a person stays in charge of.',
    'why1.title': 'Test the phone people actually carry',
    'why1.body':
      'Emulators miss OEM skins, real sensors and real network conditions. Mirroring a USB device gives QA, support and accessibility audits the truth — in a browser tab. When an AVD is the right target, it works the same way.',
    'why2.title': 'Oversight is the feature',
    'why2.body':
      'LLM-driven automation is powerful and fallible. Risk classes, per-run approval and plain-language summaries keep a human in the loop exactly where consequences are real.',
    'why3.title': 'Transparent by construction',
    'why3.body':
      'Thinking deltas, tool steps and results stay attached to each reply instead of hiding in a log file. You can audit how the agent reached its answer while it happened.',
    'why4.title': 'Open, local, extensible',
    'why4.body':
      'No accounts, no relay server, no vendor lock-in. The CLI speaks adb directly and the Pi SDK leaves room for your own tools, prompts and models.',
    'install.eyebrow': 'Quick start',
    'install.title': 'One command to bring the bench up.',
    'install.lede':
      'You need Node.js 20+, adb on your PATH, a Chromium-based browser and an Android phone with USB debugging enabled — or an Android emulator already visible in adb devices.',
    'install.copy': 'Copy',
    'install.copied': 'Copied',
    'install.note':
      'WebCodecs needs a secure context: use http://localhost or http://127.0.0.1, or put HTTPS in front of the server.',
    'install.doctor': 'Reports Node, web build, Pi models, adb devices, port and update state.',
    'install.update':
      'Upgrades from git or your package manager, and warns when you fall behind upstream.',
    'install.flags':
      'Pick a port or bind host. Serving also prints where the web app and agent API live.',
    'install.model':
      'Set the default model at build time; the sidebar picker overrides it per browser.',
    'footer.tagline': 'Mirror a real Android device or emulator. Keep the agent on a leash.',
    'footer.readme': 'README',
    'footer.issues': 'Issues',
  },
  zh: {
    'meta.title': 'OpenMob — 把真机放进浏览器，让 AI 动手前先问你',
    'meta.description':
      'OpenMob 通过 USB 或 Android 模拟器把手机投屏到浏览器，并让 AI Agent 在本地读屏、点击、输入；高风险操作必须先经过你的确认。',
    skip: '跳到正文',
    'theme.toDark': '切换到暗黑模式',
    'theme.toLight': '切换到浅色模式',
    'nav.features': '功能',
    'nav.loop': '工作方式',
    'nav.why': '价值',
    'nav.install': '快速开始',
    'hero.eyebrow': '本地优先 · USB 真机或模拟器 · AI Agent',
    'hero.title': '把真机放进浏览器，<br /><span class="hl">让 AI 动手前先问你。</span>',
    'hero.lede':
      'OpenMob 把 Android 设备——USB 真机或模拟器——投到 WebCodecs 画布，再给 AI Agent 一副 adb 的眼睛和双手。全部跑在你的电脑上，每一个有风险的动作都会停下来等你确认。',
    'hero.ctaPrimary': '开始使用',
    'hero.ctaSecondary': '查看源码',
    'hero.readout1dt': '视频流',
    'hero.readout2dt': 'Agent 工具',
    'hero.readout2dd': '8 个 adb 动作',
    'hero.readout3dt': '审批模式',
    'hero.readout3dd': '3 种，默认 auto-safe',
    'hero.readout4dt': '云端中转',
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
    'demo.reset': '重新运行',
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
    'features.eyebrow': '功能',
    'features.title': '投屏、读屏、动手，全程有护栏。',
    'features.lede':
      '六块能力组成一个闭环。没有模拟数据：浏览器解码的是真实设备画面，Agent 调用的是真机或模拟器上的 adb。',
    'f1.title': 'USB 与模拟器屏幕镜像',
    'f1.body':
      '服务端通过 adb forward 启动 scrcpy，把 H.264 流推给页面，浏览器用 WebCodecs 解码，鼠标与键盘事件再作为触摸、按键回传。USB 真机和 adb 可见的模拟器都能用，不需要厂商驱动或插件。',
    'f2.title': '会读屏的 Agent',
    'f2.body':
      '动手之前，Agent 可以导出 Android 控件树、截一张屏、确认当前前台应用，依据屏幕真实状态而不是猜测来决定下一步。',
    'f3.title': '八个工具，操控一台手机',
    'f3.body':
      '按节点或坐标点击、长按、滑动，输入最多 500 字符文本，发送按键，启动或列出应用；都不合适时还可以回退到 adb shell。',
    'f4.title': '按风险分级的审批关卡',
    'f4.body':
      '每次工具调用都会被归为只读、交互或高风险。可以选择每次都确认、仅高风险确认（默认）或全部自动执行。拒绝一次请求，会话立即停止，不会碰设备。',
    'f4.meta': '只读 / 交互 / 高风险 · 单次运行审批',
    'f5.title': '带上你自己的模型',
    'f5.body':
      'Agent 由 Pi SDK 驱动并开启思考模式。凡是已配置密钥的服务商——OpenAI 兼容接口、DeepSeek、Anthropic——都能在可搜索的模型列表里选。思考过程与工具步骤折叠在每条回复的「思考与操作」里。',
    'f6.title': '无账号，无云端中转',
    'f6.body':
      'CLI 在 localhost 同时提供网页与 Agent API。设备流量只走 USB，密钥留在本机，每次会话持久化到 ~/.openmob/sessions，历史记录可随时重建。',
    'loop.eyebrow': '工作方式',
    'loop.title': '一个闭环，五个节拍。',
    'loop.lede':
      '每一轮都是一次可通过 SSE 观察的短运行。Agent 看了什么、想做什么、为什么，你始终看得见。',
    'loop.toolsKicker': '工具集',
    'loop.toolsCopy':
      'Shell 命令会经过安全分类器：只读探测放行，输入类命令算交互，带 shell 元字符的一律按高风险处理。',
    'beat1.title': '连接',
    'beat1.body':
      '插上开启 USB 调试的 Android 手机，或启动一台模拟器，在设备列表里选中它，H.264 画面就开始在浏览器里播放。',
    'beat2.title': '观察',
    'beat2.body': 'Agent 读取控件树、截图，或查询前台应用与设备状态。',
    'beat3.title': '思考',
    'beat3.body': 'Pi Agent 在开启推理的情况下决定下一步，并给出用日常语言写成的操作摘要。',
    'beat4.title': '审批',
    'beat4.body': '风险分类器结合审批策略，决定立即执行，还是停下来等你说行或不行。',
    'beat5.title': '执行与记录',
    'beat5.body': '工具经 adb 执行，结果回流进循环；整段会话保存在本地，形成可查的历史。',
    'why.eyebrow': '价值与意义',
    'why.title': '能触碰现实世界的自动化，需要刹车，也需要记录。',
    'why.statement':
      'OpenMob 把桌上的手机变成一块可观察、可自动化的操作面——而且始终由人来掌握方向盘。',
    'why1.title': '面向用户真正拿在手里的手机',
    'why1.body':
      '模拟器复现不了厂商定制系统、真实传感器和真实网络环境。通过 USB 镜像真机，测试、客服排障和无障碍审查都能在浏览器标签页里看到事实。如果目标是模拟器，同样可以直接连接。',
    'why2.title': '监督本身就是功能',
    'why2.body':
      '大模型驱动的自动化很强，也会犯错。风险分级、逐步审批和通俗摘要，把人的判断放在真正会产生后果的地方。',
    'why3.title': '过程天然透明',
    'why3.body':
      '思考增量、工具步骤和结果都附着在每条回复上，而不是藏在日志文件里。Agent 是怎么办出答案的，发生时就能复盘。',
    'why4.title': '开放、本地、可扩展',
    'why4.body':
      '没有账号，没有中转服务器，也不绑定厂商。CLI 直接调用 adb，Pi SDK 为自定义工具、提示词和模型留出了空间。',
    'install.eyebrow': '快速开始',
    'install.title': '一条命令，把工作台搭起来。',
    'install.lede':
      '需要 Node.js 20+、PATH 中的 adb、Chromium 内核浏览器，以及一台开启 USB 调试的 Android 手机；或者一台已出现在 adb devices 里的 Android 模拟器。',
    'install.copy': '复制',
    'install.copied': '已复制',
    'install.note':
      'WebCodecs 需要安全上下文：请使用 http://localhost 或 http://127.0.0.1，或在服务前加一层 HTTPS。',
    'install.doctor': '检查 Node、网页构建、Pi 模型、adb 设备、端口占用和更新状态。',
    'install.update': '从 git 或包管理器升级，落后上游时给出提醒。',
    'install.flags': '自定义端口和监听地址；启动后同时打印网页与 Agent API 的地址。',
    'install.model': '构建时设置默认模型；侧边栏选择器可按浏览器覆盖。',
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
  const title = t('meta.title');
  document.title = title;
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', t('meta.description'));

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml);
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
  if (running) return;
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

runButton.addEventListener('click', () => {
  runDemo();
});

modeSelect.addEventListener('change', () => {
  if (!running) resetDemo();
});

document.querySelectorAll('.copy-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const target = document.querySelector(btn.dataset.copy);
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
});

applyLang(detectLang(), { rerender: false });
updateThemeUi();
resetDemo();
