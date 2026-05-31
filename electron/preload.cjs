const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('openMobile', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
  },
  agent: {
    startRun(request) {
      ipcRenderer.send('agent:start-run', request);
    },
    cancel() {
      ipcRenderer.send('agent:cancel');
    },
    onEvent(callback) {
      const handler = (_event, data) => callback(data);
      ipcRenderer.on('agent:event', handler);
      return () => ipcRenderer.removeListener('agent:event', handler);
    },
    onDone(callback) {
      const handler = (_event, data) => callback(data);
      ipcRenderer.on('agent:done', handler);
      return () => ipcRenderer.removeListener('agent:done', handler);
    },
    onError(callback) {
      const handler = (_event, data) => callback(data);
      ipcRenderer.on('agent:error', handler);
      return () => ipcRenderer.removeListener('agent:error', handler);
    },
  },
  adb: {
    listApps(request) {
      return ipcRenderer.invoke('adb:listApps', request);
    },
  },
  prompts: {
    list() {
      return ipcRenderer.invoke('prompts:list');
    },
  },
});
