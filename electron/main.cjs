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
    'tap{x,y}; longPress{x,y,durationMs}; swipe{fromX,fromY,toX,toY,durationMs}; typeText{text}; pressBack{}; pressHome{}; keyPress{key:"back"|"home"|"enter"}; wait{durationMs}; screenshot{}; launchApp{packageName?,appName?,activityName?}; focusApp{packageName?,appName?}; listApps{includeSystemApps?,serial?}.',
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

async function runPiProvider(request) {
  const timer = createTimer();
  const modelName = typeof request.provider?.model === 'string' ? request.provider.model.trim() : '';

  timer.mark('init-pi');

  // 确保 pi SDK 已初始化
  await initPiSdk();

  const piModel = await resolvePiModel(modelName);
  if (!piModel) {
    return {
      ok: false,
      error: modelName
        ? `Pi Agent 未找到可用模型：${modelName}。请确认已在 pi 中配置凭据（/login 或环境变量）。`
        : 'Pi Agent 没有可用的模型。请先在终端运行 `pi` 配置凭据（/login 或环境变量）。',
    };
  }

  timer.mark('resolve-model');

  const credential = await getPiCredential(piModel.provider);
  if (!credential) {
    return {
      ok: false,
      error: `Pi Agent 没有找到 ${piModel.provider} 的 API key。请先在终端运行 \`pi\` 并 /login 或设置环境变量。`,
    };
  }

  timer.mark('resolve-credential');

  const prompt = buildAgentPrompt(request);
  timer.mark('build-prompt');

  logAgent('pi provider start', {
    provider: piModel.provider,
    model: piModel.id,
    request: summarizeAgentRequest(request),
  });
  logAgentDebug('pi prompt', previewText(prompt, 4000));

  try {
    const events = await callPiProviderApi(piModel, credential, prompt, timer);
    if (!events) {
      return {
        ok: false,
        error: 'Pi Agent API 返回空响应。',
      };
    }

    logAgent('pi provider events', {
      timing: timer.summary(),
      events: summarizeProviderEvents(events),
    });
    return { ok: true, events };
  } catch (error) {
    logAgent('pi provider failed', {
      timing: timer.summary(),
      message: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Pi Agent API 调用失败。',
    };
  }
}

async function callPiProviderApi(piModel, credential, prompt, timer) {
  const provider = piModel.provider;
  const model = piModel.id;

  if (provider === 'anthropic') {
    return callAnthropicApi(credential, model, prompt, timer);
  }

  return callOpenAiCompatibleApi(credential, provider, model, prompt, timer);
}

async function callAnthropicApi(credential, model, prompt, timer) {
  const apiKey = typeof credential === 'string' ? credential : credential?.apiKey;
  const baseUrl =
    process.env.OPENMOBILE_ANTHROPIC_BASE_URL || 'https://api.anthropic.com/v1';

  const systemPrompt = [
    'You are OpenMobile. You control an Android phone. Output ONLY valid JSON with an "events" array.',
    'Each event is either {"type":"text","content":"..."} or {"type":"tool-call","toolCall":{"id":"tool-1","name":"tap","arguments":{"x":0.5,"y":0.5}}}.',
    'Never edit files or run shell commands. Use only these phone tools:',
    'tap{x,y}; longPress{x,y,durationMs}; swipe{fromX,fromY,toX,toY,durationMs}; typeText{text}; pressBack{}; pressHome{}; keyPress{key:"back"|"home"|"enter"}; wait{durationMs}; screenshot{}; launchApp{packageName?,appName?,activityName?}; focusApp{packageName?,appName?}; listApps{includeSystemApps?,serial?}.',
    'Coordinates are normalized 0..1. Avoid destructive actions; ask for confirmation in text if risky.',
  ].join('\n');

  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      temperature: 0.2,
      system: systemPrompt,
      messages: [
        {
          role: 'user',
          content: prompt,
        },
      ],
    }),
  });
  timer.mark('api-call');

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Anthropic API 请求失败：${response.status} ${text.slice(0, 240)}`);
  }

  const payload = await response.json();
  const content = payload?.content?.[0]?.text;
  if (typeof content !== 'string') {
    return undefined;
  }

  const events = parseProviderEventsFromContent(content);
  if (events) {
    return events;
  }

  return [{ type: 'text', content: content.trim() || 'Anthropic API 没有返回内容。' }];
}

async function callOpenAiCompatibleApi(credential, provider, model, prompt, timer) {
  const apiKey = typeof credential === 'string' ? credential : credential?.apiKey;
  const baseUrlEnvMap = {
    openai: 'OPENMOBILE_OPENAI_BASE_URL',
    deepseek: 'OPENMOBILE_DEEPSEEK_BASE_URL',
  };
  const envKey = baseUrlEnvMap[provider];
  const defaultBaseUrls = {
    openai: 'https://api.openai.com/v1',
    deepseek: 'https://api.deepseek.com',
    github: 'https://api.githubcopilot.com',
  };
  const baseUrl =
    (envKey && process.env[envKey]) ||
    process.env.OPENMOBILE_AI_BASE_URL ||
    defaultBaseUrls[provider] ||
    `https://api.${provider}.com`;

  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...(provider === 'github' ? { 'Copilot-Integration-Id': 'vscode-chat' } : {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: provider === 'github' ? undefined : { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'You return strict JSON only.',
        },
        {
          role: 'user',
          content: prompt,
        },
      ],
    }),
  });
  timer.mark('api-call');

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`${provider} API 请求失败：${response.status} ${text.slice(0, 240)}`);
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    return undefined;
  }

  try {
    const parsed = JSON.parse(content);
    const events = normalizeProviderEvents(parsed.events);
    if (events.length > 0) {
      return events;
    }
  } catch {
    // Not JSON, try to extract
  }

  const events = parseProviderEventsFromContent(content);
  if (events) {
    return events;
  }

  return [{ type: 'text', content }];
}

function registerAgentIpc() {
  ipcMain.handle('agent:run', async (_event, request = {}) => {
    if (request.provider?.kind !== 'pi') {
      return {
        ok: false,
        error: '当前仅支持 Pi Agent。请使用 Pi Agent provider。',
      };
    }

    try {
      return await runPiProvider(request);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'AI provider 调用失败。',
      };
    }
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

function parseAdbPackageList(output) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^package:/, '').trim())
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right));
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
  const resolvedSerial = await resolveAdbSerial(serial);
  const args = ['-s', resolvedSerial, 'shell', 'pm', 'list', 'packages'];
  if (!includeSystemApps) {
    args.push('-3');
  }

  const packages = parseAdbPackageList(await runAdb(args));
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
    icon: path.resolve(__dirname, '../public/icons/icon.icns'),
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
