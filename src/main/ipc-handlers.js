import { ipcMain, dialog, app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { getSerialPorts, getSwdProbes } from './serial-scanner.js';
import { createFlasher } from './flasher/flasher-registry.js';
import { checkEnvironment } from './env-doctor.js';
import { ConfigStore } from './config-store.js';
import { runBatchRecipe } from './flasher/batch-flasher.js';
import { inspectFirmwareFile } from './flasher/firmware-parser.js';

let activeFlasher = null;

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

  function safeSend(channel, payload) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  }

  mainWindow.on('closed', () => {
    if (activeFlasher) {
      activeFlasher.cancel();
      activeFlasher = null;
    }
  });

  // 4. 烧录 / 芯片探测 / 擦除共用任务调度
  async function runFlasherTask(action, config) {
    if (activeFlasher) {
      throw new Error('当前已有烧录或设备操作任务正在执行中，请勿重复操作！');
    }

    const { mode, ...params } = config;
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

    try {
      if (action === 'info') return await activeFlasher.probeInfo(params);
      if (action === 'erase') return await activeFlasher.erase(params);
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
    }
  }

  ipcMain.handle('start-flash', async (_event, config) => runFlasherTask('flash', config));
  ipcMain.handle('probe-chip-info', async (_event, config) => runFlasherTask('info', config));
  ipcMain.handle('erase-flash', async (_event, config) => runFlasherTask('erase', config));

  // 4b. 批量烧录（按 JSON 配方逐条执行，可预演；日志/进度复用同一通道）
  ipcMain.handle('start-batch-flash', async (_event, payload = {}) => {
    if (activeFlasher) {
      throw new Error('当前已有烧录或设备操作任务正在执行中，请勿重复操作！');
    }
    try {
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
    }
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
