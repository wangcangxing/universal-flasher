import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('flasherApi', {
  scanPorts: () => ipcRenderer.invoke('scan-ports'),
  scanSwdProbes: () => ipcRenderer.invoke('scan-swd-probes'),
  selectFirmwareFile: () => ipcRenderer.invoke('select-firmware-file'),
  selectEepromFile: () => ipcRenderer.invoke('select-eeprom-file'),
  startFlash: (config) => ipcRenderer.invoke('start-flash', config),
  cancelFlash: () => ipcRenderer.invoke('cancel-flash'),

  // File.path 在 Electron 32 已移除；使用 webUtils.getPathForFile 安全取回拖放文件路径
  getPathForFile: (file) => webUtils.getPathForFile(file),

  onLog: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('flasher-log', handler);
    return () => ipcRenderer.removeListener('flasher-log', handler);
  },

  onStatus: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('flasher-status', handler);
    return () => ipcRenderer.removeListener('flasher-status', handler);
  },

  onProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('flasher-progress', handler);
    return () => ipcRenderer.removeListener('flasher-progress', handler);
  },
});
