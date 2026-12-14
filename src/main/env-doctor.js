import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import { findPython, findBinary } from './flasher/base-flasher.js';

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
  const wchispPath = findBinary('FLASHER_WCHISP', 'tools/bin/wchisp/wchisp.exe', 'wchisp');
  const avrdudePath = findBinary('FLASHER_AVRDUDE', 'tools/bin/avrdude/avrdude.exe', 'avrdude');

  const [pyVer, stcgalRes, pyocdRes, stm32Res, espRes, wchRes, avrRes] = await Promise.all([
    probeCommand(pythonPath, ['--version']),
    probeCommand(pythonPath, ['-m', 'stcgal', '-V']),
    probeCommand(pythonPath, ['-m', 'pyocd', '--version']),
    probeCommand(pythonPath, ['-m', 'stm32loader', '--version']),
    probeCommand(pythonPath, ['-m', 'esptool', 'version']),
    probeCommand(wchispPath, ['--version']),
    probeCommand(avrdudePath, ['--version']),
  ]);

  const tools = [
    { id: 'python', name: 'Python 运行时', path: pythonPath, ...pyVer },
    { id: 'stcgal', name: 'STC 8051 (stcgal)', path: `${pythonPath} -m stcgal`, ...stcgalRes },
    { id: 'pyocd', name: 'STM32 SWD (pyocd)', path: `${pythonPath} -m pyocd`, ...pyocdRes },
    { id: 'stm32loader', name: 'STM32 ISP (stm32loader)', path: `${pythonPath} -m stm32loader`, ...stm32Res },
    { id: 'esptool', name: 'ESP32 / ESP8266 (esptool)', path: `${pythonPath} -m esptool`, ...espRes },
    { id: 'wchisp', name: '沁恒 CH32 / CH5xx (wchisp)', path: wchispPath, exists: fs.existsSync(wchispPath), ...wchRes },
    { id: 'avrdude', name: 'AVR / Arduino (avrdude)', path: avrdudePath, exists: fs.existsSync(avrdudePath), ...avrRes },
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
