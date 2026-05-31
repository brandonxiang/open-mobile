const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { app, BrowserWindow, ipcMain, net, protocol, shell, session } = require('electron');

let piAuthStorage;
let piModelRegistry;
let piInitPromise;
let piPrompts = [];

loadDotEnvFile(path.resolve(__dirname, '../.env'));

// 将 OpenMobile 自定义环境变量映射到 pi SDK 能识别的标准变量名
mapOpenMobileEnvToStandard();

const appName = 'OpenMobile';
const appScheme = 'openmobile';
const appHost = 'app';
const appUrl = `${appScheme}://${appHost}/`;
const distRoot = path.resolve(__dirname, '../dist');
const devServerUrl = process.env.ELECTRON_RENDERER_URL;
const execFileAsync = promisify(execFile);
const agentLogsEnabled = process.env.OPENMOBILE_AGENT_LOGS !== '0';
const agentDebugLogsEnabled = process.env.OPENMOBILE_AGENT_DEBUG === '1';

protocol.registerSchemesAsPrivileged([
  {
    scheme: appScheme,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

const androidVendorIds = new Set([
  0x04e8, // Samsung
  0x054c, // Sony
  0x0b05, // Asus
  0x0bb4, // HTC
  0x1004, // LG
  0x12d1, // Huawei
  0x18d1, // Google
  0x19d2, // ZTE
  0x22b8, // Motorola
  0x22d9, // Oppo
  0x2717, // Xiaomi
  0x2a70, // OnePlus
  0x2d95, // Vivo
]);
const grantedUsbDevices = [];

function loadDotEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const rawValue = trimmed.slice(separatorIndex + 1).trim();
    if (!key || process.env[key] !== undefined) {
      continue;
    }

    process.env[key] = rawValue.replace(/^(['"])(.*)\1$/, '$2');
  }
}

/**
 * 将 OpenMobile 自定义前缀的环境变量映射到 pi SDK 识别的标准变量名。
 * pi SDK 的 AuthStorage 按优先级查找：
 *   1. setRuntimeApiKey 显式设置
 *   2. ~/.pi/agent/auth.json 凭据文件
 *   3. 标准环境变量 (DEEPSEEK_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY ...)
 *   4. models.json 自定义 provider
 * 这里把 OPENMOBILE_* 自定义键映射为标准键，使其能被 pi 的 env 回退机制识别。
 */
function mapOpenMobileEnvToStandard() {
  const envMappings = [
    ['OPENMOBILE_DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY'],
    ['OPENMOBILE_AI_API_KEY', 'OPENAI_API_KEY'],
  ];

  for (const [customKey, standardKey] of envMappings) {
    if (process.env[customKey] && !process.env[standardKey]) {
      process.env[standardKey] = process.env[customKey];
    }
  }

  // 通用回退：如果只设了 OPENMOBILE_AI_API_KEY，也复制到 OPENAI_API_KEY
  if (process.env.OPENMOBILE_AI_API_KEY && !process.env.OPENAI_API_KEY) {
    process.env.OPENAI_API_KEY = process.env.OPENMOBILE_AI_API_KEY;
  }
}

function isTrustedOrigin(origin) {
  if (!origin) {
    return false;
  }

  if (origin.startsWith('file://')) {
    return true;
  }

  try {
    const url = new URL(origin);
    const devUrl = devServerUrl ? new URL(devServerUrl) : undefined;

    if (url.protocol === `${appScheme}:` && url.hostname === appHost) {
      return true;
    }

    if (devUrl && url.origin === devUrl.origin) {
      return true;
    }

    const localHostnames = new Set(['127.0.0.1', 'localhost', '::1']);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      localHostnames.has(url.hostname) &&
      url.port === '5175'
    );
  } catch {
    return false;
  }
}

function resolveDistFile(requestUrl) {
  const url = new URL(requestUrl);
  if (url.protocol !== `${appScheme}:` || url.hostname !== appHost) {
    return undefined;
  }

  const pathname = decodeURIComponent(url.pathname);
  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.resolve(distRoot, relativePath);
  const distRootPrefix = `${distRoot}${path.sep}`;

  if (filePath !== distRoot && !filePath.startsWith(distRootPrefix)) {
    return undefined;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    return filePath;
  }

  return path.join(distRoot, 'index.html');
}

function registerAppProtocol() {
  protocol.handle(appScheme, (request) => {
    const filePath = resolveDistFile(request.url);
    if (!filePath) {
      return new Response('Not found', { status: 404 });
    }

    return net.fetch(pathToFileURL(filePath).toString());
  });
}

function normalizeProviderEvents(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((event) => {
      if (event?.type === 'text' && typeof event.content === 'string') {
        return { type: 'text', content: event.content };
      }

      if (
        event?.type === 'tool-call' &&
        typeof event.toolCall?.id === 'string' &&
        typeof event.toolCall?.name === 'string' &&
        event.toolCall.arguments &&
        typeof event.toolCall.arguments === 'object'
      ) {
        return {
          type: 'tool-call',
          toolCall: event.toolCall,
        };
      }

      return undefined;
    })
    .filter(Boolean);
}

function buildAgentPrompt(request) {
  return [
    'You are OpenMobile. Output ONLY compact JSON: {"events":[{"type":"text","content":"..."},{"type":"tool-call","toolCall":{"id":"tool-1","name":"tap","arguments":{"x":0.5,"y":0.5}}}]}',
    'Never edit files or run shell commands. Use only these phone tools:',
    'tap{x,y}; longPress{x,y,durationMs}; swipe{fromX,fromY,toX,toY,durationMs}; typeText{text}; pressBack{}; pressHome{}; keyPress{key:"back"|"home"|"enter"}; wait{durationMs}; screenshot{}; launchApp{packageName?,appName?,activityName?}; focusApp{packageName?,appName?}; listApps{includeSystemApps?,showLabels?,serial?}.',
    'When user asks to open an app by Chinese name: (1) listApps{showLabels:true}. If labels show like "pkg (名称)", identify the match and call launchApp{packageName}. If no labels, call launchApp{appName} — per-package lookup will handle it.',
    'Coordinates are normalized 0..1. Avoid destructive actions; ask for confirmation in text if risky.',
    `OBS ${JSON.stringify(compactObservation(request.observation))}`,
    `USER ${request.userMessage}`,
  ].join('\n');
}

function compactObservation(observation) {
  if (!observation) {
    return { available: false };
  }

  return {
    connected: Boolean(observation.connected),
    device: observation.deviceLabel,
    video: observation.videoSize,
    logs: Array.isArray(observation.recentLogs) ? observation.recentLogs.slice(-2) : [],
    at: observation.capturedAt,
    screenshot: Boolean(observation.screenshotDataUrl),
  };
}

function logAgent(message, data) {
  if (!agentLogsEnabled) {
    return;
  }

  if (data === undefined) {
    console.info(`[openmobile:agent] ${message}`);
    return;
  }

  console.info(`[openmobile:agent] ${message}`, data);
}

function logAgentDebug(message, data) {
  if (!agentDebugLogsEnabled) {
    return;
  }

  logAgent(message, data);
}

function summarizeAgentRequest(request) {
  return {
    provider: request.provider?.kind,
    model: request.provider?.model,
    userMessage: request.userMessage,
    observation: {
      connected: Boolean(request.observation?.connected),
      deviceLabel: request.observation?.deviceLabel,
      videoSize: request.observation?.videoSize,
      recentLogCount: request.observation?.recentLogs?.length ?? 0,
      capturedAt: request.observation?.capturedAt,
      hasScreenshot: Boolean(request.observation?.screenshotDataUrl),
    },
  };
}

function summarizeProviderEvents(events = []) {
  return events.map((event) => {
    if (event.type === 'tool-call') {
      return {
        type: event.type,
        id: event.toolCall.id,
        name: event.toolCall.name,
        arguments: event.toolCall.arguments,
      };
    }

    return {
      type: event.type,
      content: event.content,
    };
  });
}

function previewText(value, maxLength = 1200) {
  if (typeof value !== 'string') {
    return '';
  }

  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
}

function createTimer() {
  const startedAt = performance.now();
  let lastMarkAt = startedAt;
  const marks = [];

  return {
    mark(label) {
      const now = performance.now();
      marks.push({
        label,
        deltaMs: Math.round(now - lastMarkAt),
        totalMs: Math.round(now - startedAt),
      });
      lastMarkAt = now;
    },
    summary() {
      return {
        totalMs: Math.round(performance.now() - startedAt),
        marks,
      };
    },
  };
}

function parseProviderEventsFromContent(content) {
  if (typeof content !== 'string') {
    return undefined;
  }

  const trimmed = content.trim();
  const fencedJson = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidates = [
    trimmed,
    fencedJson?.[1],
    ...extractJsonObjects(trimmed),
    extractJsonObject(trimmed),
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      const events = normalizeProviderEvents(parsed.events);
      if (events.length > 0) {
        return events;
      }
    } catch {
      // Try the next candidate.
    }
  }

  return undefined;
}



function extractJsonObject(content) {
  const firstBrace = content.indexOf('{');
  const lastBrace = content.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) {
    return undefined;
  }

  return content.slice(firstBrace, lastBrace + 1);
}

function extractJsonObjects(content) {
  const objects = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === '{') {
      if (depth === 0) {
        start = index;
      }
      depth += 1;
      continue;
    }

    if (char === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        objects.push(content.slice(start, index + 1));
        start = -1;
      }
    }
  }

  return objects;
}



async function initPiSdk() {
  if (piInitPromise) {
    return piInitPromise;
  }

  piInitPromise = (async () => {
    try {
      const piModule = await Function('return import("@earendil-works/pi-coding-agent")')();
      piAuthStorage = piModule.AuthStorage.create();

      // 将 OpenMobile 环境变量显式注册到 pi 凭据存储（最高优先级，不依赖 env 回退）
      if (process.env.OPENMOBILE_DEEPSEEK_API_KEY) {
        piAuthStorage.setRuntimeApiKey('deepseek', process.env.OPENMOBILE_DEEPSEEK_API_KEY);
      }
      if (process.env.OPENMOBILE_AI_API_KEY) {
        piAuthStorage.setRuntimeApiKey('openai', process.env.OPENMOBILE_AI_API_KEY);
      }
      if (process.env.ANTHROPIC_API_KEY) {
        piAuthStorage.setRuntimeApiKey('anthropic', process.env.ANTHROPIC_API_KEY);
      }

      piModelRegistry = piModule.ModelRegistry.create(piAuthStorage);
      logAgent('pi SDK initialized');

      // 加载用户自定义的 prompt templates (slash commands)
      try {
        const agentDir = piModule.getAgentDir();
        const cwd = path.resolve(__dirname, '..');
        const resourceLoader = new piModule.DefaultResourceLoader({
          cwd,
          agentDir,
          noExtensions: true,
          noSkills: true,
          noThemes: true,
          noContextFiles: true,
        });
        await resourceLoader.reload();
        const { prompts } = resourceLoader.getPrompts();
        piPrompts = prompts.map((p) => ({
          name: p.name,
          description: p.description || '',
          argumentHint: p.argumentHint,
          filePath: p.filePath,
        }));
        logAgent(`loaded ${piPrompts.length} pi prompt templates`);
      } catch (promptError) {
        logAgent('pi prompt loading failed', {
          message: promptError instanceof Error ? promptError.message : String(promptError),
        });
        piPrompts = [];
      }
    } catch (error) {
      logAgent('pi SDK init failed', { message: error instanceof Error ? error.message : String(error) });
      piAuthStorage = undefined;
      piModelRegistry = undefined;
    }
  })();

  return piInitPromise;
}

async function getPiCredential(providerId) {
  if (!piAuthStorage) {
    logAgent('getPiCredential: piAuthStorage not initialized');
    return fallbackEnvCredential(providerId);
  }

  try {
    const credential = await piAuthStorage.getCredential(providerId);
    logAgent(`getPiCredential: pi returned ${credential ? 'credential' : 'undefined'} for ${providerId}`);
    if (credential) return credential;
  } catch (error) {
    logAgent(`getPiCredential: pi error for ${providerId}`, { message: error instanceof Error ? error.message : String(error) });
  }

  // pi SDK 没找到 → 回退到直接读环境变量
  return fallbackEnvCredential(providerId);
}

/**
 * 直接读取环境变量作为凭据回退。
 * pi SDK 内部有 env 回退机制，但 Electron 进程可能路径不同，这里做最后兜底。
 */
function fallbackEnvCredential(providerId) {
  const envKeys = {
    deepseek: ['OPENMOBILE_DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY'],
    openai: ['OPENMOBILE_AI_API_KEY', 'OPENAI_API_KEY'],
    anthropic: ['ANTHROPIC_API_KEY'],
  };

  const keys = envKeys[providerId] ?? [];
  for (const key of keys) {
    if (process.env[key]) {
      logAgent(`fallbackEnvCredential: found ${key} for ${providerId}`);
      return process.env[key];
    }
  }

  logAgent(`fallbackEnvCredential: no env var found for ${providerId}, checked ${keys.join(', ')}`);
  return undefined;
}

async function resolvePiModel(modelName) {
  if (!piModelRegistry) {
    logAgent('resolvePiModel: piModelRegistry not initialized');
    return undefined;
  }

  const trimmed = (modelName || '').trim();
  if (!trimmed) {
    return undefined;
  }

  try {
    const available = await piModelRegistry.getAvailable();
    logAgent(`resolvePiModel: ${available.length} available models, looking for "${trimmed}"`);
    if (available.length === 0) {
      return undefined;
    }

    const found = available.find(
      (m) => m.id === trimmed || `${m.provider}/${m.id}` === trimmed,
    );
    if (found) {
      logAgent(`resolvePiModel: found ${found.provider}/${found.id}`);
    } else {
      logAgent(`resolvePiModel: not found, available: ${available.map(m => `${m.provider}/${m.id}`).join(', ')}`);
    }
    return found;
  } catch (error) {
    logAgent('resolvePiModel: error', { message: error instanceof Error ? error.message : String(error) });
    return undefined;
  }
}

// ============================================================================
// Pi AgentSession — multi-turn agent loop with custom phone tools
// ============================================================================

let piAgentSessions = new Map();
let screenSizeCache = {};
let piTypeBoxRef = undefined;

async function getAdbSerial() {
  return resolveAdbSerial(undefined);
}

async function getScreenSize(serial) {
  if (!screenSizeCache[serial]) {
    const output = await runAdb(['-s', serial, 'shell', 'wm', 'size']);
    var match = output.match(/(\d+)x(\d+)/);
    screenSizeCache[serial] = match
      ? { width: parseInt(match[1], 10), height: parseInt(match[2], 10) }
      : { width: 1080, height: 1920 };
  }
  return screenSizeCache[serial];
}

async function runAdbQuiet(args) {
  var output = await runAdb(args);
  return output;
}

async function ensurePiTypeBox() {
  if (!piTypeBoxRef) {
    var tb = await Function('return import("@sinclair/typebox")')();
    piTypeBoxRef = tb.Type;
  }
  return piTypeBoxRef;
}

async function buildPhoneToolDefinitions() {
  var Type = await ensurePiTypeBox();

  function def(name, label, desc, params, execute) {
    // Init Pi SDK to get defineTool
    return { _name: name, _label: label, _desc: desc, _params: params, _execute: execute };
  }

  // Will resolve once we have the piModule loaded
  return [
    def('tap', 'Tap', 'Tap at normalized coordinates (0..1) on the device screen.', {
      x: Type.Number({ description: 'Normalized x (0..1)' }),
      y: Type.Number({ description: 'Normalized y (0..1)' }),
    }, async function (_id, _ctx, params) {
      var serial = await getAdbSerial();
      var size = await getScreenSize(serial);
      var px = Math.round(params.x * size.width);
      var py = Math.round(params.y * size.height);
      await runAdbQuiet(['-s', serial, 'shell', 'input', 'tap', String(px), String(py)]);
      return {
        content: [{ type: 'text', text: 'Tapped at ' + Math.round(params.x * 100) + '%, ' + Math.round(params.y * 100) + '%' }],
        details: {},
      };
    }),

    def('longPress', 'Long Press', 'Long-press at normalized coordinates.', {
      x: Type.Number({ description: 'Normalized x (0..1)' }),
      y: Type.Number({ description: 'Normalized y (0..1)' }),
      durationMs: Type.Number({ description: 'Press duration in milliseconds' }),
    }, async function (_id, _ctx, params) {
      var serial = await getAdbSerial();
      var size = await getScreenSize(serial);
      var px = Math.round(params.x * size.width);
      var py = Math.round(params.y * size.height);
      await runAdbQuiet(['-s', serial, 'shell', 'input', 'swipe', String(px), String(py), String(px), String(py), String(params.durationMs)]);
      return {
        content: [{ type: 'text', text: 'Long-pressed at ' + Math.round(params.x * 100) + '%, ' + Math.round(params.y * 100) + '% for ' + params.durationMs + 'ms' }],
        details: {},
      };
    }),

    def('swipe', 'Swipe', 'Swipe from one point to another.', {
      fromX: Type.Number({ description: 'Start x (0..1)' }),
      fromY: Type.Number({ description: 'Start y (0..1)' }),
      toX: Type.Number({ description: 'End x (0..1)' }),
      toY: Type.Number({ description: 'End y (0..1)' }),
      durationMs: Type.Number({ description: 'Swipe duration in ms' }),
    }, async function (_id, _ctx, params) {
      var serial = await getAdbSerial();
      var size = await getScreenSize(serial);
      var fromPx = Math.round(params.fromX * size.width);
      var fromPy = Math.round(params.fromY * size.height);
      var toPx = Math.round(params.toX * size.width);
      var toPy = Math.round(params.toY * size.height);
      await runAdbQuiet(['-s', serial, 'shell', 'input', 'swipe', String(fromPx), String(fromPy), String(toPx), String(toPy), String(params.durationMs)]);
      return {
        content: [{ type: 'text', text: 'Swiped from (' + Math.round(params.fromX * 100) + '%,' + Math.round(params.fromY * 100) + '%) to (' + Math.round(params.toX * 100) + '%,' + Math.round(params.toY * 100) + '%)' }],
        details: {},
      };
    }),

    def('typeText', 'Type Text', 'Type text into the device.', {
      text: Type.String({ description: 'Text to type' }),
    }, async function (_id, _ctx, params) {
      var serial = await getAdbSerial();
      var text = params.text.replace(/["'\`\n\t]/g, ' ').replace(/[&<>|;]/g, '');
      if (text.trim().length > 0) {
        await runAdbQuiet(['-s', serial, 'shell', 'input', 'text', text.trim()]);
      }
      return { content: [{ type: 'text', text: 'Typed ' + params.text.length + ' characters' }], details: {} };
    }),

    def('pressBack', 'Press Back', 'Press the Android back button.', {}, async function () {
      var serial = await getAdbSerial();
      await runAdbQuiet(['-s', serial, 'shell', 'input', 'keyevent', '4']);
      return { content: [{ type: 'text', text: 'Pressed back' }], details: {} };
    }),

    def('pressHome', 'Press Home', 'Press the Android home button.', {}, async function () {
      var serial = await getAdbSerial();
      await runAdbQuiet(['-s', serial, 'shell', 'input', 'keyevent', '3']);
      return { content: [{ type: 'text', text: 'Pressed home' }], details: {} };
    }),

    def('keyPress', 'Key Press', 'Press a key by name.', {
      key: Type.Union([
        Type.Literal('back'),
        Type.Literal('home'),
        Type.Literal('enter'),
      ], { description: 'Key name: back, home, or enter' }),
    }, async function (_id, _ctx, params) {
      var serial = await getAdbSerial();
      var keycode = params.key === 'back' ? '4' : params.key === 'home' ? '3' : '66';
      await runAdbQuiet(['-s', serial, 'shell', 'input', 'keyevent', keycode]);
      return { content: [{ type: 'text', text: 'Pressed ' + params.key }], details: {} };
    }),

    def('wait', 'Wait', 'Wait for a specified duration.', {
      durationMs: Type.Number({ description: 'Wait duration in milliseconds' }),
    }, async function (_id, _ctx, params) {
      var ms = Math.min(params.durationMs || 0, 30000);
      if (ms > 0) {
        await new Promise(function (resolve) { setTimeout(resolve, ms); });
      }
      return { content: [{ type: 'text', text: 'Waited ' + ms + 'ms' }], details: {} };
    }),

    def('screenshot', 'Screenshot', 'Capture a screenshot of the device.', {}, async function () {
      var serial = await getAdbSerial();
      var data = await new Promise(function (resolve) {
        execFile('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
          encoding: null,
          maxBuffer: 1024 * 1024 * 10,
          windowsHide: true,
        }, function (err, stdout) {
          resolve(err ? undefined : stdout);
        });
      });
      var base64 = data ? data.toString('base64') : undefined;
      var blocks = [{ type: 'text', text: 'Screenshot captured' }];
      if (base64) {
        blocks.push({ type: 'image', source: { type: 'base64', mediaType: 'image/png', data: base64 } });
      }
      return { content: blocks, details: {} };
    }),

    def('launchApp', 'Launch App', 'Launch an Android app by package name or display name.', {
      packageName: Type.Optional(Type.String({ description: 'Android package name (e.g. com.example.app)' })),
      appName: Type.Optional(Type.String({ description: 'Display name for fuzzy matching' })),
      activityName: Type.Optional(Type.String({ description: 'Full activity name override' })),
    }, async function (_id, _ctx, params) {
      var serial = await getAdbSerial();
      var pkg = params.packageName;
      if (!pkg && params.appName) {
        pkg = await resolveLaunchablePackageForAdb(serial, params.appName);
      }
      if (!pkg) {
        throw new Error('No package name provided. Use packageName or appName for fuzzy matching.');
      }
      if (params.activityName) {
        await runAdbQuiet(['-s', serial, 'shell', 'am', 'start', '-n', pkg + '/' + params.activityName]);
      } else {
        await runAdbQuiet(['-s', serial, 'shell', 'monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1']);
      }
      return { content: [{ type: 'text', text: 'Launched ' + pkg }], details: {} };
    }),

    def('focusApp', 'Focus App', 'Bring an already-running app to the foreground.', {
      packageName: Type.Optional(Type.String({ description: 'Android package name' })),
      appName: Type.Optional(Type.String({ description: 'Display name for fuzzy matching' })),
    }, async function (_id, _ctx, params) {
      var serial = await getAdbSerial();
      var pkg = params.packageName;
      if (!pkg && params.appName) {
        pkg = await resolveLaunchablePackageForAdb(serial, params.appName);
      }
      if (!pkg) throw new Error('No package name provided.');
      await runAdbQuiet(['-s', serial, 'shell', 'monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1']);
      return { content: [{ type: 'text', text: 'Focused ' + pkg }], details: {} };
    }),

    def('listApps', 'List Apps', 'List installed packages on the device.', {
      includeSystemApps: Type.Optional(Type.Boolean({ description: 'Include system apps' })),
      showLabels: Type.Optional(Type.Boolean({ description: 'Try to show app display labels' })),
      serial: Type.Optional(Type.String({ description: 'ADB device serial' })),
    }, async function (_id, _ctx, params) {
      var result = await listAdbApps(params);
      if (!result.ok) throw new Error(result.error || 'listApps failed');
      var visible = (result.packages || []).slice(0, 80);
      var summary = 'Found ' + result.packages.length + ' apps' + (result.deviceSerial ? ' (' + result.deviceSerial + ')' : '') + ':\n' + visible.join('\n');
      if (result.packages.length > 80) summary += '\n... and ' + (result.packages.length - 80) + ' more apps';
      return { content: [{ type: 'text', text: summary }], details: {} };
    }),
  ];
}

// --- App resolution (CJS copy of resolveLaunchablePackage logic) ---

var appSearchTokensCache = {};

function createAppSearchTokensCjs(appName) {
  if (appSearchTokensCache[appName]) return appSearchTokensCache[appName];
  var normalized = appName
    .replace(/[【】\[\]（）()（）\s_-]+/g, ' ')
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9 ]/g, '')
    .trim()
    .toLowerCase();
  var words = normalized.split(/\s+/).filter(Boolean);
  var tokens = [normalized.replace(/\s+/g, ''), ...words];
  if (normalized.length > 3) tokens.unshift(normalized);
  appSearchTokensCache[appName] = tokens.filter(function (t, i, a) { return a.indexOf(t) === i; });
  return appSearchTokensCache[appName];
}

function normalizeSearchTextCjs(text) {
  return text
    .replace(/[【】\[\]（）()\s_-]+/g, '')
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '')
    .toLowerCase()
    .trim();
}

async function resolveLaunchablePackageForAdb(serial, appName) {
  // Step 1: launcher activities matching
  var launcherOutput = await runAdb(['-s', serial, 'shell', 'cmd', 'package', 'query-activities', '--brief', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER']);
  var activities = launcherOutput.split(/\r?\n/)
    .map(function (line) { return line.trim(); })
    .map(function (line) { var m = line.match(/^([a-zA-Z][\w]*(?:\.[\w]+)+)\/(.+)$/); return m ? { packageName: m[1], activityName: m[2] } : null; })
    .filter(Boolean);

  var candidates = createAppSearchTokensCjs(appName);
  for (var i = 0; i < activities.length; i++) {
    var normalized = normalizeSearchTextCjs(activities[i].packageName + ' ' + activities[i].activityName);
    for (var j = 0; j < candidates.length; j++) {
      if (normalized.includes(candidates[j])) return activities[i].packageName;
    }
  }

  // Step 2: package name matching
  var pkgsOutput = await runAdb(['-s', serial, 'shell', 'pm', 'list', 'packages', '-3']);
  var packages = pkgsOutput.split(/\r?\n/)
    .map(function (line) { return line.trim(); })
    .filter(function (line) { return line.startsWith('package:'); })
    .map(function (line) { return line.replace(/^package:/, '').trim(); });

  for (var k = 0; k < packages.length; k++) {
    var pkgNormalized = normalizeSearchTextCjs(packages[k]);
    for (var l = 0; l < candidates.length; l++) {
      if (pkgNormalized.includes(candidates[l])) return packages[k];
    }
  }

  // Step 3: per-package label matching (slow, called rarely)
  for (var m = 0; m < packages.length; m++) {
    var label = await getPackageLabelForAdb(serial, packages[m]);
    if (!label) continue;
    var labelNormalized = normalizeSearchTextCjs(label);
    for (var n = 0; n < candidates.length; n++) {
      if (labelNormalized.includes(candidates[n])) return packages[m];
    }
  }

  throw new Error('No package found matching \'' + appName + '\'. Try providing the exact package name.');
}

async function getPackageLabelForAdb(serial, pkg) {
  try {
    var output = await runAdb(['-s', serial, 'shell', 'dumpsys', 'package', pkg]);
    var lines = output.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var match = lines[i].trim().match(/^label=([^\s]+)/);
      if (match) return match[1];
    }
  } catch (_) {}
  return undefined;
}

// --- Agent session run ---

function convertPiEventToProvider(event) {
  if (event.type === 'message_update') {
    var msg = event.assistantMessageEvent;
    if (msg && msg.type === 'text_delta') {
      return { type: 'text', content: msg.delta };
    }
    return null;
  }

  if (event.type === 'tool_execution_start') {
    return {
      type: 'tool-call',
      toolCall: {
        id: event.toolCallId || 'tool-' + Date.now(),
        name: event.toolName,
        arguments: event.toolInput || {},
      },
    };
  }

  if (event.type === 'tool_execution_end') {
    var resultText = '';
    var contentList = event.toolResult ? event.toolResult.content : [];
    if (Array.isArray(contentList) && contentList.length > 0) {
      resultText = contentList.filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join('\n');
    }
    return {
      type: 'tool-result',
      toolCallId: event.toolCallId || '',
      result: {
        ok: !event.isError,
        summary: resultText,
        error: event.isError ? resultText : undefined,
      },
    };
  }

  return null;
}

async function runPiAgentSession(webContents, request) {
  var timer = createTimer();
  timer.mark('init-pi');

  await initPiSdk();
  if (!piAuthStorage || !piModelRegistry) {
    webContents.send('agent:error', { error: 'Pi SDK 初始化失败。' });
    return;
  }

  var modelName = typeof request.provider?.model === 'string' ? request.provider.model.trim() : '';
  var piModel = await resolvePiModel(modelName);
  if (!piModel) {
    webContents.send('agent:error', {
      error: modelName
        ? 'Pi Agent 未找到可用模型：' + modelName
        : 'Pi Agent 没有可用的模型。',
    });
    return;
  }
  timer.mark('resolve-model');

  var credential = await getPiCredential(piModel.provider);
  if (!credential) {
    webContents.send('agent:error', {
      error: 'Pi Agent 没有找到 ' + piModel.provider + ' 的 API key。',
    });
    return;
  }
  timer.mark('resolve-credential');

  // Resolve phone tool definitions (with TypeBox + piModule.defineTool)
  var piModule = await Function('return import("@earendil-works/pi-coding-agent")')();
  var Type = await ensurePiTypeBox();

  // Build the real tool definitions from our lazy descriptors
  var descriptors = await buildPhoneToolDefinitions();

  function makeRealTool(desc) {
    var paramsSchema = Type.Object(desc._params);
    var execute = desc._execute;
    return piModule.defineTool({
      name: desc._name,
      label: desc._label,
      description: desc._desc,
      parameters: paramsSchema,
      execute: execute,
    });
  }

  var phoneTools = descriptors.map(makeRealTool);
  var toolNames = phoneTools.map(function (t) { return t.name; });

  logAgent('pi agent session start', {
    provider: piModel.provider,
    model: piModel.id,
    tools: toolNames,
    request: summarizeAgentRequest(request),
  });

  var sessionId = 'session-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);

  try {
    var { session } = await piModule.createAgentSession({
      model: piModel,
      thinkingLevel: 'off',
      authStorage: piAuthStorage,
      modelRegistry: piModelRegistry,
      sessionManager: piModule.SessionManager.inMemory(),
      settingsManager: piModule.SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } }),
      tools: toolNames,
      customTools: phoneTools,
    });

    piAgentSessions.set(sessionId, session);
    timer.mark('create-session');

    // Forward events to renderer
    var unsubscribe = session.subscribe(function (event) {
      var converted = convertPiEventToProvider(event);
      if (converted) {
        webContents.send('agent:event', converted);
      }
    });

    // Build prompt
    var prompt = buildAgentPrompt(request);
    timer.mark('build-prompt');

    logAgentDebug('pi session prompt', previewText(prompt, 4000));

    // Run (blocks until complete)
    await session.prompt(prompt);
    timer.mark('session-done');

    logAgent('pi session completed', { timing: timer.summary() });
    webContents.send('agent:done', {});

    unsubscribe();
    session.dispose();
    piAgentSessions.delete(sessionId);
  } catch (error) {
    logAgent('pi session failed', {
      timing: timer.summary(),
      message: error instanceof Error ? error.message : String(error),
    });

    var errorMessage = error instanceof Error ? error.message : 'Pi Agent API 调用失败。';
    webContents.send('agent:error', { error: errorMessage });

    var session = piAgentSessions.get(sessionId);
    if (session) {
      try { session.dispose(); } catch (_) {}
      piAgentSessions.delete(sessionId);
    }
  }
}

function registerAgentIpc() {
  ipcMain.on('agent:start-run', async function (event, request) {
    if (!request || request.provider?.kind !== 'pi') {
      event.sender.send('agent:error', { error: '当前仅支持 Pi Agent。' });
      return;
    }

    try {
      await runPiAgentSession(event.sender, request);
    } catch (error) {
      event.sender.send('agent:error', {
        error: error instanceof Error ? error.message : 'AI provider 调用失败。',
      });
    }
  });

  ipcMain.on('agent:cancel', function (event, _payload) {
    // Find and abort the session for this webContents
    piAgentSessions.forEach(function (session, id) {
      try { session.abort(); } catch (_) {}
    });
  });
}

function registerPromptsIpc() {
  ipcMain.handle('prompts:list', async () => {
    await initPiSdk();

    // pi 原生内置命令 (完整列表)
    const builtinCommands = [
      { name: '/login', description: 'OAuth 认证登录', argumentHint: undefined },
      { name: '/logout', description: '退出登录', argumentHint: undefined },
      { name: '/model', description: '切换 AI 模型', argumentHint: '[model]' },
      { name: '/scoped-models', description: '启用/禁用 Ctrl+P 轮换的模型', argumentHint: undefined },
      { name: '/settings', description: '设置思考级别、主题、消息投递等', argumentHint: undefined },
      { name: '/resume', description: '从历史会话中选择继续', argumentHint: undefined },
      { name: '/new', description: '新建会话', argumentHint: undefined },
      { name: '/name', description: '设置会话名称', argumentHint: '<name>' },
      { name: '/session', description: '显示当前会话信息', argumentHint: undefined },
      { name: '/tree', description: '查看会话树并跳转到任意节点', argumentHint: undefined },
      { name: '/fork', description: '从历史消息分叉创建新会话', argumentHint: undefined },
      { name: '/clone', description: '复制当前分支到新会话', argumentHint: undefined },
      { name: '/compact', description: '手动压缩上下文', argumentHint: '[prompt]' },
      { name: '/copy', description: '复制最后一条助手消息', argumentHint: undefined },
      { name: '/export', description: '导出会话为 HTML', argumentHint: '[file]' },
      { name: '/share', description: '上传为 GitHub Gist 并分享', argumentHint: undefined },
      { name: '/reload', description: '重载扩展、技能、提示模板和上下文文件', argumentHint: undefined },
      { name: '/hotkeys', description: '显示所有键盘快捷键', argumentHint: undefined },
      { name: '/changelog', description: '显示版本更新历史', argumentHint: undefined },
      { name: '/quit', description: '退出 pi', argumentHint: undefined },
      { name: '/clear', description: '清空当前会话消息', argumentHint: undefined },
    ];

    return {
      ok: true,
      prompts: [...builtinCommands, ...piPrompts],
    };
  });
}

function parseAdbDevices(output) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('List of devices'))
    .map((line) => {
      const [serial, state] = line.split(/\s+/);
      return { serial, state };
    })
    .filter((device) => device.serial && device.state === 'device');
}

function parseAdbPackageList(output, showLabels) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('package:'))
    .map((line) => {
      var withoutPrefix = line.replace(/^package:/, '').trim();
      if (!showLabels) return withoutPrefix;
      var spaceIndex = withoutPrefix.indexOf(' ');
      if (spaceIndex > 0) {
        var packageName = withoutPrefix.slice(0, spaceIndex);
        var label = withoutPrefix.slice(spaceIndex + 1).trim();
        if (label) return packageName + ' (' + label + ')';
      }
      return withoutPrefix;
    })
    .filter(Boolean)
    .sort();
}

async function runAdb(args) {
  const adbPath = process.env.OPENMOBILE_ADB_PATH || 'adb';
  const { stdout } = await execFileAsync(adbPath, args, {
    timeout: 15000,
    maxBuffer: 1024 * 1024 * 4,
    windowsHide: true,
  });
  return stdout;
}

async function resolveAdbSerial(requestedSerial) {
  if (requestedSerial) {
    return requestedSerial;
  }

  if (process.env.OPENMOBILE_ADB_SERIAL) {
    return process.env.OPENMOBILE_ADB_SERIAL;
  }

  const devices = parseAdbDevices(await runAdb(['devices']));
  if (devices.length === 0) {
    throw new Error('adb 没有发现已连接且已授权的 Android 设备。请先连接设备并开启 USB 调试。');
  }

  if (devices.length > 1) {
    throw new Error(
      `adb 发现多个设备：${devices.map((device) => device.serial).join(', ')}。请设置 OPENMOBILE_ADB_SERIAL 或在工具参数里指定 serial。`,
    );
  }

  return devices[0].serial;
}

async function listAdbApps(request = {}) {
  const serial =
    typeof request.serial === 'string' && request.serial.trim() ? request.serial.trim() : undefined;
  const includeSystemApps = request.includeSystemApps === true;
  var showLabels = request.showLabels === true;
  const resolvedSerial = await resolveAdbSerial(serial);
  const args = ['-s', resolvedSerial, 'shell', 'pm', 'list', 'packages'];
  if (!includeSystemApps) {
    args.push('-3');
  }
  if (showLabels) {
    args.push('--show-labels');
  }

  var output = await runAdb(args);

  // --show-labels not supported, retry without it
  if (showLabels && !output.includes('package:')) {
    showLabels = false;
    args.pop();
    output = await runAdb(args);
  }

  const packages = parseAdbPackageList(output, showLabels);
  return {
    ok: true,
    packages,
    deviceSerial: resolvedSerial,
  };
}

function registerAdbIpc() {
  ipcMain.handle('adb:listApps', async (_event, request = {}) => {
    try {
      return await listAdbApps(request);
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : '无法通过 adb 读取应用列表。请确认 adb 在 PATH 中可用。',
      };
    }
  });
}

function getDeviceLabel(device) {
  return [device.manufacturerName, device.productName, device.serialNumber]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function isAndroidDevice(device) {
  if (!device) {
    return false;
  }

  return (
    androidVendorIds.has(Number(device.vendorId)) ||
    /android|adb|google|samsung|xiaomi|huawei|oneplus|oppo|vivo/.test(getDeviceLabel(device))
  );
}

function isSameUsbDevice(left, right) {
  if (!left || !right) {
    return false;
  }

  return (
    Number(left.vendorId) === Number(right.vendorId) &&
    Number(left.productId) === Number(right.productId) &&
    (!left.serialNumber || !right.serialNumber || left.serialNumber === right.serialNumber)
  );
}

function rememberUsbDevice(device) {
  if (!grantedUsbDevices.some((grantedDevice) => isSameUsbDevice(grantedDevice, device))) {
    grantedUsbDevices.push(device);
  }
}

function isTrustedUsbPermission(details) {
  return (
    details.deviceType === 'usb' &&
    isTrustedOrigin(details.origin) &&
    (isAndroidDevice(details.device) ||
      grantedUsbDevices.some((device) => isSameUsbDevice(device, details.device)))
  );
}

function selectAndroidDevice(devices) {
  return devices.find((device) => isAndroidDevice(device)) ?? devices[0];
}

function configureDevicePermissions() {
  const defaultSession = session.defaultSession;

  defaultSession.setPermissionCheckHandler(
    (_webContents, permission, requestingOrigin, details = {}) => {
      if (permission !== 'usb') {
        return false;
      }

      return isTrustedOrigin(
        details.requestingOrigin ?? details.embeddingOrigin ?? requestingOrigin,
      );
    },
  );

  defaultSession.setPermissionRequestHandler((webContents, permission, callback, details = {}) => {
    if (permission !== 'usb') {
      callback(false);
      return;
    }

    callback(
      isTrustedOrigin(details.requestingUrl ?? details.requestingOrigin ?? webContents?.getURL()),
    );
  });

  defaultSession.setDevicePermissionHandler((details) => isTrustedUsbPermission(details));

  defaultSession.on('select-usb-device', (event, details, callback) => {
    event.preventDefault();

    const selectedDevice = selectAndroidDevice(details.deviceList);
    if (selectedDevice) {
      rememberUsbDevice(selectedDevice);
    }

    callback(selectedDevice?.deviceId);
  });
}

function createWindow() {
  const mainWindow = new BrowserWindow({
    title: appName,
    icon: path.resolve(__dirname, '../public/icon.icns'),
    width: 1440,
    height: 960,
    minWidth: 1024,
    minHeight: 720,
    autoHideMenuBar: true,
    backgroundColor: '#f5f8fb',
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    trafficLightPosition: { x: 18, y: 18 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isTrustedOrigin(url)) {
      return { action: 'allow' };
    }

    void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isTrustedOrigin(url)) {
      return;
    }

    event.preventDefault();
    void shell.openExternal(url);
  });

  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadURL(appUrl);
  }
}

void app.whenReady().then(() => {
  app.name = appName;
  registerAppProtocol();
  registerAgentIpc();
  registerPromptsIpc();
  registerAdbIpc();
  configureDevicePermissions();
  void initPiSdk();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
