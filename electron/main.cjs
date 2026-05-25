const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const os = require('node:os');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { app, BrowserWindow, ipcMain, net, protocol, shell, session } = require('electron');

loadDotEnvFile(path.resolve(__dirname, '../.env'));

const appName = 'OpenMobile';
const appScheme = 'openmobile';
const appHost = 'app';
const appUrl = `${appScheme}://${appHost}/`;
const distRoot = path.resolve(__dirname, '../dist');
const devServerUrl = process.env.ELECTRON_RENDERER_URL;
const execFileAsync = promisify(execFile);
const providerDefaults = {
  codex: {
    label: 'Codex',
    model: 'gpt-5.4-mini',
  },
  openai: {
    label: 'OpenAI',
    model: 'gpt-4.1-mini',
    baseUrl: 'https://api.openai.com/v1',
  },
  deepseek: {
    label: 'DeepSeek',
    model: 'deepseek-v4-flash',
    baseUrl: 'https://api.deepseek.com',
  },
};
const agentLogsEnabled = process.env.OPENMOBILE_AGENT_LOGS !== '0';
const agentDebugLogsEnabled = process.env.OPENMOBILE_AGENT_DEBUG === '1';
const codexWarmRuntimeEnabled = process.env.OPENMOBILE_CODEX_WARM_RUNTIME !== '0';
let codexWarmRuntimePromise;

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

function parseCodexAssistantEventsFromStdout(stdoutText) {
  if (typeof stdoutText !== 'string') {
    return undefined;
  }

  const marker = '\ncodex\n';
  const markerIndex = stdoutText.lastIndexOf(marker);
  const assistantText =
    markerIndex >= 0
      ? stdoutText.slice(markerIndex + marker.length)
      : stdoutText.startsWith('codex\n')
        ? stdoutText.slice('codex\n'.length)
        : '';

  return assistantText ? parseProviderEventsFromContent(assistantText) : undefined;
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

function runProcessWithInput(command, args, input, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const stdoutChunks = [];
    const stderrChunks = [];
    let settled = false;
    let didTimeout = false;
    let stdoutText = '';
    let stderrText = '';
    const timeout =
      options.timeout && Number.isFinite(options.timeout)
        ? setTimeout(() => {
            didTimeout = true;
            child.kill('SIGTERM');
          }, options.timeout)
        : undefined;

    child.stdout.on('data', (chunk) => {
      stdoutChunks.push(chunk);
      stdoutText += chunk.toString('utf-8');
      options.onStdout?.(stdoutText);

      if (options.resolveOnStdout) {
        const value = options.resolveOnStdout(stdoutText);
        if (value !== undefined && !settled) {
          settled = true;
          if (timeout) clearTimeout(timeout);
          child.kill('SIGTERM');
          resolve({ stdout: stdoutText, stderr: stderrText, earlyValue: value, early: true });
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      stderrChunks.push(chunk);
      stderrText += chunk.toString('utf-8');
      options.onStderr?.(stderrText);
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      reject(error);
    });
    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);

      const stdout = Buffer.concat(stdoutChunks).toString('utf-8') || stdoutText;
      const stderr = Buffer.concat(stderrChunks).toString('utf-8') || stderrText;
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }

      const reason = didTimeout
        ? `timed out after ${options.timeout}ms`
        : `exited with code ${code ?? 'unknown'}${signal ? ` and signal ${signal}` : ''}`;
      const error = new Error(`${command} ${reason}: ${stderr.trim() || stdout.trim()}`);
      error.code = code;
      error.signal = signal;
      error.stdout = stdout;
      error.stderr = stderr;
      reject(error);
    });

    child.stdin.end(input);
  });
}

function warmCodexRuntime() {
  if (!codexWarmRuntimeEnabled) {
    return Promise.resolve({ ok: false, skipped: true });
  }

  if (codexWarmRuntimePromise) {
    return codexWarmRuntimePromise;
  }

  const codexPath = process.env.OPENMOBILE_CODEX_PATH || 'codex';
  const timer = createTimer();
  codexWarmRuntimePromise = execFileAsync(codexPath, ['remote-control', 'start', '--json'], {
    timeout: 15000,
    windowsHide: true,
  })
    .then(({ stdout }) => {
      timer.mark('remote-control-started');
      logAgent('codex warm runtime ready', {
        timing: timer.summary(),
        stdout: previewText(stdout, 1200),
      });
      return { ok: true };
    })
    .catch((error) => {
      timer.mark('remote-control-unavailable');
      logAgent('codex warm runtime unavailable', {
        timing: timer.summary(),
        message: error instanceof Error ? error.message : String(error),
      });
      return { ok: false, error };
    });

  return codexWarmRuntimePromise;
}

function getChatCompletionsProviderConfig(provider = {}) {
  const defaults = providerDefaults[provider.kind] ?? providerDefaults.openai;

  if (provider.kind === 'deepseek') {
    return {
      label: defaults.label,
      apiKey:
        process.env.OPENMOBILE_DEEPSEEK_API_KEY ||
        process.env.DEEPSEEK_API_KEY ||
        process.env.OPENMOBILE_AI_API_KEY,
      model:
        provider.model ||
        process.env.OPENMOBILE_DEEPSEEK_MODEL ||
        process.env.OPENMOBILE_AI_MODEL ||
        defaults.model,
      baseUrl:
        process.env.OPENMOBILE_DEEPSEEK_BASE_URL ||
        process.env.OPENMOBILE_AI_BASE_URL ||
        defaults.baseUrl,
      missingCredentialMessage:
        '缺少 OPENMOBILE_DEEPSEEK_API_KEY、DEEPSEEK_API_KEY 或 OPENMOBILE_AI_API_KEY。请在 Electron/Node 环境变量里配置。',
    };
  }

  return {
    label: defaults.label,
    apiKey: process.env.OPENMOBILE_AI_API_KEY || process.env.OPENAI_API_KEY,
    model: provider.model || process.env.OPENMOBILE_AI_MODEL || defaults.model,
    baseUrl: process.env.OPENMOBILE_AI_BASE_URL || defaults.baseUrl,
    missingCredentialMessage:
      '缺少 OPENMOBILE_AI_API_KEY 或 OPENAI_API_KEY。请在 Electron/Node 环境变量里配置。',
  };
}

async function runChatCompletionsProvider(request) {
  const providerConfig = getChatCompletionsProviderConfig(request.provider);
  const apiKey = providerConfig.apiKey;
  if (!apiKey) {
    return {
      ok: false,
      error: providerConfig.missingCredentialMessage,
    };
  }

  const response = await fetch(`${providerConfig.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: providerConfig.model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'You return strict JSON only.',
        },
        {
          role: 'user',
          content: buildAgentPrompt(request),
        },
      ],
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    return {
      ok: false,
      error: `${providerConfig.label} provider 请求失败：${response.status} ${text.slice(0, 240)}`,
    };
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    return { ok: false, error: `${providerConfig.label} provider 没有返回可解析的文本。` };
  }

  try {
    const parsed = JSON.parse(content);
    const events = normalizeProviderEvents(parsed.events);
    logAgent('chat provider events', summarizeProviderEvents(events));
    return {
      ok: true,
      events,
    };
  } catch {
    const events = parseProviderEventsFromContent(content);
    if (events) {
      logAgent('chat provider events', summarizeProviderEvents(events));
      return {
        ok: true,
        events,
      };
    }

    logAgent('chat provider returned text fallback', { content: previewText(content) });
    return {
      ok: true,
      events: [{ type: 'text', content }],
    };
  }
}

async function runCodexProvider(request) {
  const timer = createTimer();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openmobile-codex-'));
  const outputFile = path.join(tempDir, 'last-message.txt');
  const codexPath = process.env.OPENMOBILE_CODEX_PATH || 'codex';
  const timeout = Number(process.env.OPENMOBILE_CODEX_TIMEOUT_MS) || 240000;
  const model = typeof request.provider?.model === 'string' ? request.provider.model.trim() : '';
  const args = [
    '-a',
    'never',
    'exec',
    '--ephemeral',
    '--skip-git-repo-check',
    '--ignore-rules',
    '--sandbox',
    'read-only',
    '--color',
    'never',
    '-C',
    path.resolve(__dirname, '..'),
    '-o',
    outputFile,
  ];

  if (model) {
    args.push('-m', model);
  }
  args.push('-');

  try {
    void warmCodexRuntime();
    timer.mark('warm-runtime-triggered');

    const prompt = buildAgentPrompt(request);
    timer.mark('build-prompt');
    logAgent('codex start', {
      command: codexPath,
      args,
      timeout,
      promptBytes: Buffer.byteLength(prompt, 'utf-8'),
      request: summarizeAgentRequest(request),
    });
    logAgentDebug('codex prompt', previewText(prompt, 4000));

    let firstStdoutLogged = false;
    let firstStderrLogged = false;
    const { stdout, stderr, earlyValue, early } = await runProcessWithInput(
      codexPath,
      args,
      prompt,
      {
        cwd: path.resolve(__dirname, '..'),
        timeout,
        onStdout() {
          if (!firstStdoutLogged) {
            firstStdoutLogged = true;
            timer.mark('first-stdout');
          }
        },
        onStderr() {
          if (!firstStderrLogged) {
            firstStderrLogged = true;
            timer.mark('first-stderr');
          }
        },
        resolveOnStdout(stdoutText) {
          const events = parseCodexAssistantEventsFromStdout(stdoutText);
          if (!events) {
            return undefined;
          }

          timer.mark('early-events');
          return events;
        },
      },
    );
    timer.mark(early ? 'codex-early-return' : 'codex-exit');
    logAgentDebug('codex stdout', previewText(stdout, 4000));
    logAgentDebug('codex stderr', previewText(stderr, 4000));

    const hasOutputFile = fs.existsSync(outputFile);
    const content = hasOutputFile ? fs.readFileSync(outputFile, 'utf-8') : stdout;
    timer.mark('read-output');
    const events =
      earlyValue ??
      (hasOutputFile
        ? parseProviderEventsFromContent(content)
        : parseCodexAssistantEventsFromStdout(content));
    timer.mark('parse-output');

    if (events) {
      logAgent('codex events', {
        early: Boolean(early),
        timing: timer.summary(),
        events: summarizeProviderEvents(events),
      });
      return {
        ok: true,
        events,
      };
    }

    logAgent('codex returned text fallback', {
      timing: timer.summary(),
      content: previewText(content),
    });
    return {
      ok: true,
      events: [{ type: 'text', content: content.trim() || 'Codex runtime 没有返回内容。' }],
    };
  } catch (error) {
    logAgent('codex failed', {
      timing: timer.summary(),
      message: error instanceof Error ? error.message : String(error),
      stdout: previewText(error?.stdout, 1200),
      stderr: previewText(error?.stderr, 1200),
    });
    throw error;
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function registerAgentIpc() {
  ipcMain.handle('agent:run', async (_event, request = {}) => {
    const supportedProviderKinds = new Set(['codex', 'openai', 'deepseek']);
    if (!supportedProviderKinds.has(request.provider?.kind)) {
      return {
        ok: false,
        error: '当前 Electron provider 只支持本地 Codex、OpenAI 和 DeepSeek。请选择可用 provider。',
      };
    }

    try {
      if (request.provider?.kind === 'codex') {
        return await runCodexProvider(request);
      }

      return await runChatCompletionsProvider(request);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'AI provider 调用失败。',
      };
    }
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
  registerAdbIpc();
  configureDevicePermissions();
  void warmCodexRuntime();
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
