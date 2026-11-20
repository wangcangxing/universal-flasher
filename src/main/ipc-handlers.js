import { ipcMain, dialog } from 'electron';
import { getSerialPorts, getSwdProbes } from './serial-scanner.js';
import { StcFlasher } from './flasher/stc-flasher.js';
import { Stm32SwdFlasher } from './flasher/stm32-swd-flasher.js';
import { Stm32IspFlasher } from './flasher/stm32-isp-flasher.js';

let activeFlasher = null;

export function registerIpcHandlers(mainWindow) {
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

  // 4. 开始烧录
  ipcMain.handle('start-flash', async (_event, config) => {
    if (activeFlasher) {
      throw new Error('当前已有烧录任务正在执行中，请勿重复操作！');
    }

    const { mode, ...params } = config;

    if (mode === 'c51') {
      activeFlasher = new StcFlasher();
    } else if (mode === 'stm32-swd') {
      activeFlasher = new Stm32SwdFlasher();
    } else if (mode === 'stm32-isp') {
      activeFlasher = new Stm32IspFlasher();
    } else {
      throw new Error(`不支持的烧录模式: ${mode}`);
    }

    // 绑定事件推送回渲染进程
    activeFlasher.on('log', (payload) => {
      mainWindow.webContents.send('flasher-log', payload);
    });

    activeFlasher.on('status', (statusText) => {
      mainWindow.webContents.send('flasher-status', statusText);
    });

    activeFlasher.on('progress', (payload) => {
      mainWindow.webContents.send('flasher-progress', payload);
    });

    try {
      const result = await activeFlasher.flash(params);
      return result;
    } catch (err) {
      mainWindow.webContents.send('flasher-log', {
        text: `执行失败: ${err.message}`,
        level: 'error',
        timestamp: Date.now()
      });
      throw err;
    } finally {
      activeFlasher = null;
    }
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
}
