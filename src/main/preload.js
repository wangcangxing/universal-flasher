import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('flasherApi', {
  scanPorts: () => ipcRenderer.invoke('scan-ports'),
  scanSwdProbes: () => ipcRenderer.invoke('scan-swd-probes'),
  checkEnvironment: () => ipcRenderer.invoke('check-environment'),
  loadConfig: () => ipcRenderer.invoke('load-config'),
  saveConfig: (patch) => ipcRenderer.invoke('save-config', patch),
  selectFirmwareFile: () => ipcRenderer.invoke('select-firmware-file'),
  selectEepromFile: () => ipcRenderer.invoke('select-eeprom-file'),
  selectBatchRecipeFile: () => ipcRenderer.invoke('select-batch-recipe-file'),
  selectBackupFile: () => ipcRenderer.invoke('select-backup-save-file'),
  startFlash: (config) => ipcRenderer.invoke('start-flash', config),
  probeChipInfo: (config) => ipcRenderer.invoke('probe-chip-info', config),
  eraseFlash: (config) => ipcRenderer.invoke('erase-flash', config),
  readChipFlash: (config) => ipcRenderer.invoke('read-chip-flash', config),
  runAuxAction: (action, config) => ipcRenderer.invoke('run-aux-action', { action, config }),
  cancelFlash: () => ipcRenderer.invoke('cancel-flash'),
  startBatchFlash: (payload) => ipcRenderer.invoke('start-batch-flash', payload),
  inspectFirmwareFile: (filePath) => ipcRenderer.invoke('inspect-firmware-file', filePath),

  // 串口监视器
  startSerialMonitor: (config) => ipcRenderer.invoke('serial-monitor-start', config),
  stopSerialMonitor: () => ipcRenderer.invoke('serial-monitor-stop'),
  sendSerialData: (text, options = {}) => ipcRenderer.invoke('serial-monitor-send', { text, ...options }),
  getSerialMonitorStatus: () => ipcRenderer.invoke('serial-monitor-status'),
  onSerialData: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('serial-monitor-data', handler);
    return () => ipcRenderer.removeListener('serial-monitor-data', handler);
  },
  onSerialStatus: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('serial-monitor-status', handler);
    return () => ipcRenderer.removeListener('serial-monitor-status', handler);
  },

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

  windowMinimize: () => ipcRenderer.invoke('window-minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('window-toggle-maximize'),
  windowClose: () => ipcRenderer.invoke('window-close'),
  onWindowMaximized: (callback) => {
    const handler = (_event, isMaximized) => callback(isMaximized);
    ipcRenderer.on('window-maximized', handler);
    return () => ipcRenderer.removeListener('window-maximized', handler);
  },
});
