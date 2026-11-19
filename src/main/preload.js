import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('flasherApi', {
  scanPorts: () => ipcRenderer.invoke('scan-ports'),
  scanSwdProbes: () => ipcRenderer.invoke('scan-swd-probes'),
  selectFirmwareFile: () => ipcRenderer.invoke('select-firmware-file'),
  startFlash: (config) => ipcRenderer.invoke('start-flash', config),
  cancelFlash: () => ipcRenderer.invoke('cancel-flash'),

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
