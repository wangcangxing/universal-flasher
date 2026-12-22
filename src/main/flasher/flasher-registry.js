import { StcFlasher, buildStcArgs, buildStcInfoArgs, buildStcEraseArgs } from './stc-flasher.js';
import { Stm32SwdFlasher, buildSwdArgs, buildSwdInfoArgs, buildSwdEraseArgs, buildSwdReadArgs } from './stm32-swd-flasher.js';
import { Stm32IspFlasher, buildIspArgs, buildIspInfoArgs, buildIspEraseArgs, buildIspReadArgs } from './stm32-isp-flasher.js';
import { EspFlasher, buildEspArgs, buildEspInfoArgs, buildEspEraseArgs, buildEspReadArgs } from './esp-flasher.js';
import { WchFlasher, buildWchArgs, buildWchInfoArgs, buildWchEraseArgs } from './wch-flasher.js';
import { AvrFlasher, buildAvrArgs, buildAvrInfoArgs, buildAvrEraseArgs, buildAvrReadArgs } from './avr-flasher.js';

export const FLASHER_MAP = {
  'c51': StcFlasher,
  'stm32-swd': Stm32SwdFlasher,
  'stm32-isp': Stm32IspFlasher,
  'esp': EspFlasher,
  'wch': WchFlasher,
  'avr': AvrFlasher,
};

export const MODES_META = [
  {
    mode: 'c51',
    name: 'STC 8051 (串口 ISP)',
    engine: 'stcgal (MIT)',
    requiredParams: ['port', 'filePath'],
    optionalParams: ['baud', 'protocol', 'handshake', 'trim', 'eepromFile'],
    capabilities: { flash: true, info: true, erase: true, read: false },
  },
  {
    mode: 'stm32-swd',
    name: 'STM32 (SWD 仿真器)',
    engine: 'pyocd (Apache-2.0)',
    requiredParams: ['filePath'],
    optionalParams: ['target', 'probeId', 'baseAddress'],
    capabilities: { flash: true, info: true, erase: true, read: true },
  },
  {
    mode: 'stm32-isp',
    name: 'STM32 (串口 ISP)',
    engine: '内置 AN3155 (PolyForm-Noncommercial)',
    requiredParams: ['port', 'filePath'],
    optionalParams: ['baud', 'family', 'swapRtsDtr', 'resetActiveHigh', 'boot0ActiveLow'],
    capabilities: { flash: true, info: true, erase: true, read: true },
  },
  {
    mode: 'esp',
    name: 'ESP32 / ESP8266',
    engine: 'esptool (外部 GPL-2.0-or-later)',
    requiredParams: ['port', 'filePath'],
    optionalParams: ['chip', 'baud', 'address', 'before', 'after'],
    capabilities: { flash: true, info: true, erase: true, read: true },
  },
  {
    mode: 'wch',
    name: '沁恒 CH32 / CH5xx',
    engine: '内置 WCH ISP (PolyForm-Noncommercial)',
    requiredParams: ['filePath'],
    optionalParams: ['transport', 'port', 'baud', 'noVerify', 'noReset'],
    capabilities: { flash: true, info: true, erase: true, read: false },
  },
  {
    mode: 'avr',
    name: 'AVR / Arduino',
    engine: '内置 STK500v1 (PolyForm-Noncommercial)',
    requiredParams: ['filePath'],
    optionalParams: ['part', 'programmer', 'port', 'baud'],
    capabilities: { flash: true, info: true, erase: true, read: true },
  },
];

export function createFlasher(mode) {
  const FlasherClass = FLASHER_MAP[mode];
  if (!FlasherClass) {
    throw new Error(`不支持的烧录模式: ${mode}。可用模式: ${Object.keys(FLASHER_MAP).join(', ')}`);
  }
  return new FlasherClass();
}

const BUILDERS_BY_MODE = {
  'c51': { flash: buildStcArgs, info: buildStcInfoArgs, erase: buildStcEraseArgs },
  'stm32-swd': { flash: buildSwdArgs, info: buildSwdInfoArgs, erase: buildSwdEraseArgs, read: buildSwdReadArgs },
  'stm32-isp': { flash: buildIspArgs, info: buildIspInfoArgs, erase: buildIspEraseArgs, read: buildIspReadArgs },
  'esp': { flash: buildEspArgs, info: buildEspInfoArgs, erase: buildEspEraseArgs, read: buildEspReadArgs },
  'wch': { flash: buildWchArgs, info: buildWchInfoArgs, erase: buildWchEraseArgs },
  'avr': { flash: buildAvrArgs, info: buildAvrInfoArgs, erase: buildAvrEraseArgs, read: buildAvrReadArgs },
};

const AUX_ACTIONS = new Set(['info', 'erase', 'read']);

function validateConnectionParams(mode, params) {
  if ((mode === 'c51' || mode === 'stm32-isp' || mode === 'esp') && !params.port) {
    throw new Error(`${mode} 模式需要提供 port (如 COM3)`);
  }
  if (mode === 'wch' && params.transport === 'serial' && !params.port) {
    throw new Error('wch 串口模式需要提供 port');
  }
  if (mode === 'avr') {
    const programmer = params.programmer || 'arduino';
    if (programmer !== 'usbasp' && !params.port) {
      throw new Error(`avr (${programmer}) 模式需要提供 port`);
    }
  }
}

function assertReadSupported(mode) {
  if (mode === 'c51' || mode === 'wch') {
    throw new Error('STC 8051 / 沁恒 WCH ISP 协议不支持读取/备份 Flash');
  }
}

function previewCommand(action, config = {}) {
  const { mode, ...params } = config;
  const flasher = createFlasher(mode);
  if (action === 'read') {
    assertReadSupported(mode);
  }
  const builder = BUILDERS_BY_MODE[mode]?.[action];
  if (!builder) throw new Error(`未知模式或操作: ${mode}/${action}`);

  validateConnectionParams(mode, params);
  if (action === 'flash' && !params.filePath) {
    throw new Error('需要提供固件路径 filePath');
  }
  if (action === 'read') {
    if (params.length !== undefined) {
      const len = Number(params.length);
      if (!Number.isFinite(len) || len <= 0) {
        throw new Error('读取长度 length 必须大于 0');
      }
    }
    const effectiveParams = {
      ...params,
      outFile: params.outFile || params.filePath || 'flash-backup.bin',
    };
    return { executable: flasher.pythonPath, args: builder(effectiveParams) };
  }
  return { executable: flasher.pythonPath, args: builder(params) };
}

/**
 * 预览将要执行的底层命令与参数（不启动子进程，不触碰任何硬件）。
 * @param {object} config
 * @returns {{ executable: string, args: string[] }}
 */
export function previewFlashCommand(config) {
  return previewCommand('flash', config);
}

export function previewInfoCommand(config) {
  return previewCommand('info', config);
}

export function previewEraseCommand(config) {
  return previewCommand('erase', config);
}

export function previewReadCommand(config) {
  return previewCommand('read', config);
}

export function previewAuxCommand(action, config = {}) {
  if (!AUX_ACTIONS.has(action)) {
    throw new Error(`不支持的辅助操作: ${action}（仅支持 info / erase / read）`);
  }
  const res = previewCommand(action, config);
  return { ...res, action, mode: config.mode };
}

export async function runAuxAction(action, config = {}) {
  if (!AUX_ACTIONS.has(action)) {
    throw new Error(`不支持的辅助操作: ${action}（仅支持 info / erase / read）`);
  }
  if (config.dryRun) {
    const preview = previewAuxCommand(action, config);
    return {
      ok: true,
      dryRun: true,
      action,
      mode: config.mode,
      executable: preview.executable,
      args: preview.args,
    };
  }

  const { mode, onLog, onProgress, onStatus, ...params } = config;
  const flasher = createFlasher(mode);
  if (action === 'read') {
    assertReadSupported(mode);
  }
  validateConnectionParams(mode, params);
  if (action === 'read') {
    if (!params.outFile && !params.filePath) {
      throw new Error('read 操作需要提供输出文件路径 outFile');
    }
    if (params.length !== undefined) {
      const len = Number(params.length);
      if (!Number.isFinite(len) || len <= 0) {
        throw new Error('读取长度 length 必须大于 0');
      }
    }
  }

  if (typeof onLog === 'function') flasher.on('log', onLog);
  if (typeof onProgress === 'function') flasher.on('progress', onProgress);
  if (typeof onStatus === 'function') flasher.on('status', onStatus);

  const res = action === 'info'
    ? await flasher.probeInfo(params)
    : action === 'erase'
      ? await flasher.erase(params)
      : await flasher.readFlash(params);

  return {
    ok: Boolean(res?.success),
    ...res,
    action,
    mode,
  };
}
