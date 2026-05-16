const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const { app, BrowserWindow, net, protocol, shell, session } = require('electron');

const appName = 'OpenMobile';
const appScheme = 'openmobile';
const appHost = 'app';
const appUrl = `${appScheme}://${appHost}/`;
const distRoot = path.resolve(__dirname, '../dist');
const devServerUrl = process.env.ELECTRON_RENDERER_URL;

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
    backgroundColor: '#08090a',
    show: false,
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
