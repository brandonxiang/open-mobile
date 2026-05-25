const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('openMobile', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
  },
  agent: {
    run(request) {
      return ipcRenderer.invoke('agent:run', request);
    },
  },
  adb: {
    listApps(request) {
      return ipcRenderer.invoke('adb:listApps', request);
    },
  },
});
