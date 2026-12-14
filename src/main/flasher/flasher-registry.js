import { StcFlasher, buildStcArgs } from './stc-flasher.js';
import { Stm32SwdFlasher, buildSwdArgs } from './stm32-swd-flasher.js';
import { Stm32IspFlasher, buildIspArgs } from './stm32-isp-flasher.js';
import { EspFlasher, buildEspArgs } from './esp-flasher.js';
import { WchFlasher, buildWchArgs } from './wch-flasher.js';
import { AvrFlasher, buildAvrArgs } from './avr-flasher.js';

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
  },
  {
    mode: 'stm32-swd',
    name: 'STM32 (SWD 仿真器)',
    engine: 'pyocd (Apache-2.0)',
    requiredParams: ['filePath'],
    optionalParams: ['target', 'probeId', 'baseAddress'],
  },
  {
    mode: 'stm32-isp',
    name: 'STM32 (串口 ISP)',
    engine: '内置 AN3155 (PolyForm-Noncommercial)',
    requiredParams: ['port', 'filePath'],
    optionalParams: ['baud', 'family', 'swapRtsDtr', 'resetActiveHigh', 'boot0ActiveLow'],
  },
  {
    mode: 'esp',
    name: 'ESP32 / ESP8266',
    engine: 'esptool (外部 GPL-2.0-or-later)',
    requiredParams: ['port', 'filePath'],
    optionalParams: ['chip', 'baud', 'address', 'before', 'after'],
  },
  {
    mode: 'wch',
    name: '沁恒 CH32 / CH5xx',
    engine: '内置 WCH ISP (PolyForm-Noncommercial)',
    requiredParams: ['filePath'],
    optionalParams: ['transport', 'port', 'baud', 'noVerify', 'noReset'],
  },
  {
    mode: 'avr',
    name: 'AVR / Arduino',
    engine: '内置 STK500v1 (PolyForm-Noncommercial)',
    requiredParams: ['filePath'],
    optionalParams: ['part', 'programmer', 'port', 'baud'],
  },
];

export function createFlasher(mode) {
  const FlasherClass = FLASHER_MAP[mode];
  if (!FlasherClass) {
    throw new Error(`不支持的烧录模式: ${mode}。可用模式: ${Object.keys(FLASHER_MAP).join(', ')}`);
  }
  return new FlasherClass();
}

/**
 * 预览将要执行的底层命令与参数（不启动子进程，不触碰任何硬件）。
 * @param {object} config
 * @returns {{ executable: string, args: string[] }}
 */
export function previewFlashCommand(config) {
  const { mode, ...params } = config;
  const flasher = createFlasher(mode);

  if (mode === 'c51') {
    if (!params.port) throw new Error('c51 模式需要提供 port (如 COM3)');
    if (!params.filePath) throw new Error('需要提供固件路径 filePath');
    return { executable: flasher.pythonPath, args: buildStcArgs(params) };
  }
  if (mode === 'stm32-swd') {
    if (!params.filePath) throw new Error('需要提供固件路径 filePath');
    return { executable: flasher.pythonPath, args: buildSwdArgs(params) };
  }
  if (mode === 'stm32-isp') {
    if (!params.port) throw new Error('stm32-isp 模式需要提供 port (如 COM3)');
    if (!params.filePath) throw new Error('需要提供固件路径 filePath');
    return { executable: flasher.pythonPath, args: buildIspArgs(params) };
  }
  if (mode === 'esp') {
    if (!params.port) throw new Error('esp 模式需要提供 port (如 COM3)');
    if (!params.filePath) throw new Error('需要提供固件路径 filePath');
    return { executable: flasher.pythonPath, args: buildEspArgs(params) };
  }
  if (mode === 'wch') {
    if ((params.transport === 'serial') && !params.port) {
      throw new Error('wch 串口模式需要提供 port');
    }
    if (!params.filePath) throw new Error('需要提供固件路径 filePath');
    return { executable: flasher.pythonPath, args: buildWchArgs(params) };
  }
  if (mode === 'avr') {
    const programmer = params.programmer || 'arduino';
    if (programmer !== 'usbasp' && !params.port) {
      throw new Error(`avr (${programmer}) 模式需要提供 port`);
    }
    if (!params.filePath) throw new Error('需要提供固件路径 filePath');
    return { executable: flasher.pythonPath, args: buildAvrArgs(params) };
  }
  throw new Error(`未知模式: ${mode}`);
}
