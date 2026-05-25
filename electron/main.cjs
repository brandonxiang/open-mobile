const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const { execFile } = require('node:child_process');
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
  const observation = request.observation
    ? JSON.stringify(
        {
          connected: request.observation.connected,
          deviceLabel: request.observation.deviceLabel,
          videoSize: request.observation.videoSize,
          recentLogs: request.observation.recentLogs,
          capturedAt: request.observation.capturedAt,
          hasScreenshot: Boolean(request.observation.screenshotDataUrl),
        },
        null,
        2,
      )
    : 'No observation is available.';

  return [
    'You are OpenMobile, a mobile app review agent.',
    'Convert the user request into a concise assistant message and zero or more safe phone tool calls.',
    'Return ONLY JSON with this shape: {"events":[{"type":"text","content":"..."},{"type":"tool-call","toolCall":{"id":"tool-1","name":"tap","arguments":{"x":0.5,"y":0.5}}}]}',
    'Available tools:',
    '- tap: {x,y} normalized 0..1',
    '- longPress: {x,y,durationMs}',
    '- swipe: {fromX,fromY,toX,toY,durationMs}',
    '- typeText: {text}',
    '- pressBack: {}',
    '- pressHome: {}',
    '- keyPress: {key:"back"|"home"|"enter"}',
    '- wait: {durationMs}',
    '- screenshot: {}',
    '- launchApp: {packageName?:"com.example.app",appName?:"App display name",activityName?:"optional.Activity"}',
    '- focusApp: {packageName?:"com.example.app",appName?:"App display name"}',
    '- listApps: {includeSystemApps?:boolean,serial?:string} lists installed Android packages through local adb. Default excludes system apps.',
    'Do not call destructive tools. Ask for confirmation in text if the request is risky.',
    `Observation: ${observation}`,
    `User request: ${request.userMessage}`,
  ].join('\n');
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
    return {
      ok: true,
      events: normalizeProviderEvents(parsed.events),
    };
  } catch {
    return {
      ok: true,
      events: [{ type: 'text', content }],
    };
  }
}

function registerAgentIpc() {
  ipcMain.handle('agent:run', async (_event, request = {}) => {
    const supportedProviderKinds = new Set(['openai', 'deepseek']);
    if (!supportedProviderKinds.has(request.provider?.kind)) {
      return {
        ok: false,
        error:
          '当前 Electron provider 只支持 OpenAI 和 DeepSeek。请选择 AI provider 或切回本地命令 provider。',
      };
    }

    try {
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
