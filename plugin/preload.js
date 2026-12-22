const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (arg) => ipcRenderer.invoke(`speedflow:${channel}`, arg);

contextBridge.exposeInMainWorld('speedflow', {
  getContext: call('getContext'),
  applyRamp: call('applyRamp'),
  clearRamp: call('clearRamp'),
  tidyNodes: call('tidyNodes'),
  setSpeed: call('setSpeed'),
  listClips: call('listClips'),
  exportPresets: call('exportPresets'),
  importPresets: call('importPresets'),
  getPrefs: call('getPrefs'),
  setPrefs: call('setPrefs'),
  setPinned: call('setPinned'),
  checkUpdate: call('checkUpdate'),
  installUpdate: call('installUpdate'),
  quit: call('quit'),
  onContext: (cb) => {
    ipcRenderer.on('speedflow:context', (_event, ctx) => cb(ctx));
  },
});
