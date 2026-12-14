import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { findPython, ENGINES_DIR } from './flasher/base-flasher.js';

const execFileAsync = promisify(execFile);

async function probeCommand(cmd, args) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 6000,
    });
    const text = `${stdout || ''}\n${stderr || ''}`.trim();
    const firstLine = text.split(/\r?\n/).find((l) => l.trim()) || 'OK';
    return { ok: true, detail: firstLine.trim() };
  } catch (err) {
    return { ok: false, detail: err.message || '未安装或不可执行' };
  }
}

/**
 * 全面检查本机 Python 解释器及 6 大单片机烧录引擎的可用状态与版本。
 */
export async function checkEnvironment() {
  const pythonPath = findPython();
  const stm32Script = path.join(ENGINES_DIR, 'stm32_isp.py');
  const wchScript = path.join(ENGINES_DIR, 'wch_isp.py');
  const avrScript = path.join(ENGINES_DIR, 'avr_stk500.py');

  const [pyVer, stcgalRes, pyocdRes, stm32Res, espRes, wchRes, avrRes] = await Promise.all([
    probeCommand(pythonPath, ['--version']),
    probeCommand(pythonPath, ['-m', 'stcgal', '-V']),
    probeCommand(pythonPath, ['-m', 'pyocd', '--version']),
    probeCommand(pythonPath, [stm32Script, '--version']),
    probeCommand(pythonPath, ['-m', 'esptool', 'version']),
    probeCommand(pythonPath, [wchScript, '--version']),
    probeCommand(pythonPath, [avrScript, '--version']),
  ]);

  const tools = [
    { id: 'python', name: 'Python 运行时 (含 pyserial/intelhex/pyusb)', path: pythonPath, ...pyVer },
    { id: 'stcgal', name: 'STC 8051 (stcgal MIT)', path: `${pythonPath} -m stcgal`, ...stcgalRes },
    { id: 'pyocd', name: 'STM32 SWD (pyocd Apache-2.0)', path: `${pythonPath} -m pyocd`, ...pyocdRes },
    { id: 'stm32_isp', name: 'STM32 串口 ISP (内置 AN3155)', path: stm32Script, ...stm32Res },
    { id: 'wch_isp', name: '沁恒 CH32/CH5xx (内置 WCH ISP)', path: wchScript, ...wchRes },
    { id: 'avr_stk500', name: 'AVR/Arduino (内置 STK500v1)', path: avrScript, ...avrRes },
    { id: 'esptool', name: 'ESP32/ESP8266 (外部 esptool 可选)', path: `${pythonPath} -m esptool`, ...espRes },
  ];

  const readyCount = tools.filter((t) => t.ok).length;
  return {
    ready: readyCount === tools.length,
    readyCount,
    totalCount: tools.length,
    pythonPath,
    tools,
  };
}
