import { ipcMain, dialog, app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { getSerialPorts, getSwdProbes } from './serial-scanner.js';
import { createFlasher } from './flasher/flasher-registry.js';
import { checkEnvironment } from './env-doctor.js';
import { ConfigStore } from './config-store.js';
import { runBatchRecipe } from './flasher/batch-flasher.js';
import { inspectFirmwareFile } from './flasher/firmware-parser.js';
import { SerialMonitorManager } from './serial-monitor.js';

let activeFlasher = null;
let isTaskBusy = false;
const activeMonitor = new SerialMonitorManager();
const ALLOWED_TASK_ACTIONS = new Set(['flash', 'info', 'erase', 'read']);

export function registerIpcHandlers(mainWindow) {
  const configStore = new ConfigStore(path.join(app.getPath('userData'), 'flasher-config.json'));

  // 0. 环境体检与配置持久化
  ipcMain.handle('check-environment', async () => {
    return await checkEnvironment();
  });

  ipcMain.handle('load-config', () => {
    return configStore.load();
  });

  ipcMain.handle('save-config', (_event, patch) => {
    return configStore.save(patch);
  });
  // 1. 扫描串口
  ipcMain.handle('scan-ports', async () => {
    return await getSerialPorts();
  });

  // 2. 扫描 SWD 探针
  ipcMain.handle('scan-swd-probes', async () => {
    return await getSwdProbes();
  });

  // 3. 文件选择弹窗
  ipcMain.handle('select-firmware-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择待烧录固件文件',
      filters: [
        { name: '单片机固件 (*.hex; *.bin)', extensions: ['hex', 'bin'] },
        { name: 'Intel HEX 文件 (*.hex)', extensions: ['hex'] },
        { name: 'Binary 文件 (*.bin)', extensions: ['bin'] },
        { name: '所有文件 (*.*)', extensions: ['*'] },
      ],
      properties: ['openFile'],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  // 3b. EEPROM 文件选择弹窗（STC 可与固件同时烧录）
  ipcMain.handle('select-eeprom-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择 EEPROM 数据文件（可选，留空则不烧录 EEPROM）',
      filters: [
        { name: 'EEPROM 数据 (*.bin; *.hex)', extensions: ['bin', 'hex'] },
        { name: '所有文件 (*.*)', extensions: ['*'] },
      ],
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  // 3c. 批量烧录配方（JSON）选择：返回路径与文本，渲染层无需 fs 权限
  ipcMain.handle('select-batch-recipe-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择批量烧录配方文件 (JSON)',
      filters: [
        { name: 'JSON 配方 (*.json)', extensions: ['json'] },
        { name: '所有文件 (*.*)', extensions: ['*'] },
      ],
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const filePath = result.filePaths[0];
    try {
      return { path: filePath, text: fs.readFileSync(filePath, 'utf8') };
    } catch (err) {
      throw new Error(`读取配方文件失败: ${err.message}`);
    }
  });

  // 3d. Flash 备份保存路径选择
  ipcMain.handle('select-backup-save-file', async () => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '选择 Flash 备份保存路径',
      defaultPath: 'flash-backup.bin',
      filters: [
        { name: 'Binary 文件 (*.bin)', extensions: ['bin'] },
        { name: '所有文件 (*.*)', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePath) return null;
    return result.filePath;
  });

  function safeSend(channel, payload) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  }

  activeMonitor.removeAllListeners();
  activeMonitor.on('data', (payload) => {
    safeSend('serial-monitor-data', payload);
  });
  activeMonitor.on('status', (payload) => {
    safeSend('serial-monitor-status', payload);
  });
  activeMonitor.on('error', (err) => {
    const msg = err?.message || String(err);
    safeSend('serial-monitor-data', {
      text: `[串口监视器错误] ${msg}`,
      line: `[串口监视器错误] ${msg}`,
      kind: 'error',
      channels: null,
      timestamp: Date.now(),
    });
  });

  mainWindow.on('closed', () => {
    if (activeFlasher) {
      activeFlasher.cancel();
      activeFlasher = null;
    }
    isTaskBusy = false;
    if (activeMonitor.isRunning()) {
      activeMonitor.stop('window-closed').catch(() => {});
    }
  });

  async function releaseMonitorForFlash() {
    if (activeMonitor.isRunning()) {
      await activeMonitor.stop('released-for-flash');
      safeSend('serial-monitor-status', {
        running: false,
        port: '',
        reason: 'released-for-flash',
      });
      safeSend('flasher-log', {
        text: '[串口监视器] 烧录/设备操作前已自动释放串口',
        level: 'info',
        timestamp: Date.now(),
      });
    }
  }

  // 4. 烧录 / 芯片探测 / 擦除 / 读取共用任务调度
  async function runFlasherTask(action, config = {}) {
    if (!ALLOWED_TASK_ACTIONS.has(action)) {
      throw new Error(`不支持的设备操作类型: ${action}`);
    }
    if (isTaskBusy || activeFlasher) {
      throw new Error('当前已有烧录或设备操作任务正在执行中，请勿重复操作！');
    }
    isTaskBusy = true;

    try {
      await releaseMonitorForFlash();

      const { mode, ...params } = config || {};
      activeFlasher = createFlasher(mode);

      activeFlasher.on('log', (payload) => {
        safeSend('flasher-log', payload);
      });

      activeFlasher.on('status', (statusText) => {
        safeSend('flasher-status', statusText);
      });

      activeFlasher.on('progress', (payload) => {
        safeSend('flasher-progress', payload);
      });

      if (action === 'info') return await activeFlasher.probeInfo(params);
      if (action === 'erase') return await activeFlasher.erase(params);
      if (action === 'read') return await activeFlasher.readFlash(params);
      return await activeFlasher.flash(params);
    } catch (err) {
      safeSend('flasher-log', {
        text: `执行失败: ${err.message}`,
        level: 'error',
        timestamp: Date.now()
      });
      throw err;
    } finally {
      activeFlasher = null;
      isTaskBusy = false;
    }
  }

  ipcMain.handle('start-flash', async (_event, config) => runFlasherTask('flash', config));
  ipcMain.handle('probe-chip-info', async (_event, config) => runFlasherTask('info', config));
  ipcMain.handle('erase-flash', async (_event, config) => runFlasherTask('erase', config));
  ipcMain.handle('read-chip-flash', async (_event, config) => runFlasherTask('read', config));
  ipcMain.handle('run-aux-action', async (_event, { action, config } = {}) => runFlasherTask(action, config));

  // 4b. 批量烧录（按 JSON 配方逐条执行，可预演；日志/进度复用同一通道）
  ipcMain.handle('start-batch-flash', async (_event, payload = {}) => {
    if (isTaskBusy || activeFlasher) {
      throw new Error('当前已有烧录或设备操作任务正在执行中，请勿重复操作！');
    }
    isTaskBusy = true;
    try {
      await releaseMonitorForFlash();
      return await runBatchRecipe(payload.recipe, {
        dryRun: Boolean(payload.dryRun),
        onLog: (entry) => safeSend('flasher-log', {
          text: entry?.text || '',
          level: entry?.level || 'info',
          timestamp: Date.now(),
        }),
        onProgress: (p) => safeSend('flasher-progress', {
          percent: p?.percent ?? 0,
          detail: p?.label || '',
        }),
      });
    } catch (err) {
      safeSend('flasher-log', { text: `批量烧录失败: ${err.message}`, level: 'error', timestamp: Date.now() });
      throw err;
    } finally {
      activeFlasher = null;
      isTaskBusy = false;
    }
  });

  // 4d. 轻量串口监视器控制
  ipcMain.handle('serial-monitor-start', async (_event, config = {}) => {
    if (isTaskBusy || activeFlasher) {
      return {
        success: false,
        error: '正在烧录或执行芯片操作，请稍候再连接串口监视器',
      };
    }
    try {
      const status = await activeMonitor.start(config);
      return { success: true, ...status };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('serial-monitor-stop', async () => {
    try {
      const status = await activeMonitor.stop('user-stopped');
      return { success: true, ...status };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('serial-monitor-send', async (_event, payload = {}) => {
    try {
      const text = typeof payload === 'string' ? payload : (payload?.text ?? '');
      const lineEnding = typeof payload === 'object' && payload !== null && 'lineEnding' in payload
        ? payload.lineEnding
        : '\r\n';
      activeMonitor.send(text, { lineEnding });
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('serial-monitor-status', () => {
    return activeMonitor.getStatus();
  });

  // 4c. 固件文件解析（Intel HEX / BIN 地址范围 + SHA-256）
  ipcMain.handle('inspect-firmware-file', async (_event, filePath) => {
    return inspectFirmwareFile(filePath);
  });

  // 5. 中止烧录
  ipcMain.handle('cancel-flash', async () => {
    if (activeFlasher) {
      activeFlasher.cancel();
      activeFlasher = null;
      return true;
    }
    return false;
  });

  // 6. 自定义标题栏窗口控制
  ipcMain.handle('window-minimize', () => {
    mainWindow.minimize();
  });

  ipcMain.handle('window-toggle-maximize', () => {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    return mainWindow.isMaximized();
  });

  ipcMain.handle('window-close', () => {
    mainWindow.close();
  });
}
