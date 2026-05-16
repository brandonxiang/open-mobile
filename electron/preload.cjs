const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('openMobile', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
  },
});
