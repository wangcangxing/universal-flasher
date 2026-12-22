import { spawn } from 'node:child_process';
import path from 'node:path';
import { BaseFlasher, ENGINES_DIR, getSpawnEnv } from './base-flasher.js';

export const AVR_STK500_SCRIPT = path.join(ENGINES_DIR, 'avr_stk500.py');

const SERIAL_PROGRAMMERS = new Set(['arduino', 'wiring', 'urclock', 'stk500v1', 'stk500v2', 'avr109', 'jtag2updi', 'serialupdi']);

/**
 * 构造 avrdude v8.x 命令行参数（纯函数，便于单测）。
 * @param {object} opts
 * @returns {string[]}
 */
export function buildAvrArgs({
  part = 'm328p',
  programmer = 'arduino',
  port,
  baud = 115200,
  filePath,
}) {
  const args = [
    AVR_STK500_SCRIPT,
    '-p', part || 'm328p',
    '-c', programmer || 'arduino',
  ];
  if (SERIAL_PROGRAMMERS.has(programmer) && port) {
    args.push('-P', port);
    if (baud) args.push('-b', String(baud));
  }
  args.push(filePath);
  return args;
}

function buildAvrCommonArgs({ part = 'm328p', programmer = 'arduino', port, baud = 115200 }) {
  const args = [AVR_STK500_SCRIPT, '-p', part || 'm328p', '-c', programmer || 'arduino'];
  if (SERIAL_PROGRAMMERS.has(programmer) && port) {
    args.push('-P', port);
    if (baud) args.push('-b', String(baud));
  }
  return args;
}

export function buildAvrInfoArgs(opts = {}) {
  return [...buildAvrCommonArgs(opts), '--info'];
}

export function buildAvrEraseArgs(opts = {}) {
  return [...buildAvrCommonArgs(opts), '--erase'];
}

export function buildAvrReadArgs({
  part = 'm328p',
  programmer = 'arduino',
  port,
  baud = 115200,
  length = 32768,
  outFile,
  filePath,
} = {}) {
  const len = Number(length ?? 32768);
  const out = outFile || filePath || 'flash-backup.bin';
  return [
    ...buildAvrCommonArgs({ part, programmer, port, baud }),
    '--read', out,
    '--length', String(len),
  ];
}

/**
 * 解析 avrdude 进度条输出（纯函数，便于单测）。
 * 典型行：`Writing | ################################################## | 100% 0.85s`
 * @param {string} line
 * @returns {{ phase: 'write'|'verify', rawPercent: number, mapped: number } | null}
 */
export function parseAvrProgress(line) {
  const trimmed = String(line || '').trim();
  const isWriting = /^Writing\s*\|/i.test(trimmed);
  const isReading = /^Reading\s*\|/i.test(trimmed);
  if (!isWriting && !isReading) return null;

  const match = trimmed.match(/(\d+)\s*%/);
  if (!match) return null;
  const rawPercent = Math.max(0, Math.min(100, parseInt(match[1], 10)));
  if (isWriting) {
    return { phase: 'write', rawPercent, mapped: 20 + Math.round(rawPercent * 0.55) };
  }
  return { phase: 'verify', rawPercent, mapped: 75 + Math.round(rawPercent * 0.23) };
}

/**
 * AVR / Arduino 烧录适配器（默认使用内置清洁室自研 STK500v1 引擎）。
 */
export class AvrFlasher extends BaseFlasher {
  constructor() {
    super();
  }

  async flash({
    part = 'm328p',
    programmer = 'arduino',
    port,
    baud = 115200,
    filePath,
  }) {
    this.validateFile(filePath);
    if (SERIAL_PROGRAMMERS.has(programmer) && !port) {
      throw new Error(`编程器 ${programmer} 需要选择串口（COM口）！`);
    }

    this.isCancelled = false;
    this.status('正在启动 AVR 烧录引擎 (avrdude)...');
    this.progress(0, '准备连接');
    this.log(`目标芯片: ${part} | 编程器: ${programmer}${port ? ` | 串口: ${port}` : ''} | 波特率: ${baud}`);
    this.log(`固件文件: ${filePath}`);

    const args = buildAvrArgs({ part, programmer, port, baud, filePath });

    return new Promise((resolve, reject) => {
      this.childProcess = spawn(this.pythonPath, args, {
        windowsHide: true,
        env: getSpawnEnv(),
      });

      const handleData = (chunk) => {
        const text = chunk.toString('utf8');
        const lines = text.split(/\r?\n/);

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          if (/Device signature =/i.test(trimmed)) {
            this.progress(15, '识别设备签名');
            this.log(`✓ ${trimmed}`, 'success');
            continue;
          }

          const prog = parseAvrProgress(trimmed);
          if (prog) {
            const label = prog.phase === 'write' ? `写入中: ${prog.rawPercent}%` : `校验中: ${prog.rawPercent}%`;
            this.status(label);
            this.progress(prog.mapped, label);
            continue;
          }

          if (/bytes of flash verified/i.test(trimmed)) {
            this.progress(98, '校验通过');
            this.log(`✓ ${trimmed}`, 'success');
            continue;
          }

          if (!trimmed.includes('###')) {
            this.log(trimmed);
          }
        }
      };

      this.childProcess.stdout.on('data', handleData);
      this.childProcess.stderr.on('data', handleData);

      this.childProcess.on('error', (err) => {
        if (this.isCancelled) return;
        this.log(`avrdude 启动失败 (${this.pythonPath}): ${err.message}`, 'error');
        this.status('烧录出错');
        reject(err);
      });

      this.childProcess.on('close', (code) => {
        this.childProcess = null;
        if (this.isCancelled) {
          resolve({ success: false, cancelled: true });
          return;
        }
        if (code === 0) {
          this.progress(100, '烧录成功');
          this.status('🎉 AVR 固件烧录成功！');
          this.log('🎉 AVR Flash 写入及校验已全部通过！', 'success');
          resolve({ success: true });
        } else {
          this.status('烧录失败');
          const errorMsg = `avrdude 异常退出 (退出码 ${code})。请检查：① 芯片型号与编程器协议是否匹配（Nano 老款 Bootloader 请选 57600）；② 串口或 USBasp 连接是否正常。`;
          this.log(errorMsg, 'error');
          reject(new Error(errorMsg));
        }
      });
    });
  }

  async probeInfo({ part = 'm328p', programmer = 'arduino', port, baud = 115200 } = {}) {
    if (SERIAL_PROGRAMMERS.has(programmer) && !port) {
      throw new Error(`编程器 ${programmer} 需要选择串口（COM口）！`);
    }
    return this.runCommand(buildAvrInfoArgs({ part, programmer, port, baud }), {
      startStatus: '正在读取 AVR 设备签名...',
      startLog: `探测 AVR 芯片签名 | 型号: ${part} | 编程器: ${programmer}`,
      successStatus: 'AVR 芯片信息读取完成',
      successLog: '✓ AVR 设备签名读取成功',
      errorPrefix: 'AVR 探测失败',
    });
  }

  async erase({ part = 'm328p', programmer = 'arduino', port, baud = 115200 } = {}) {
    if (SERIAL_PROGRAMMERS.has(programmer) && !port) {
      throw new Error(`编程器 ${programmer} 需要选择串口（COM口）！`);
    }
    return this.runCommand(buildAvrEraseArgs({ part, programmer, port, baud }), {
      startStatus: '正在擦除 AVR Flash...',
      startLog: `擦除 AVR Flash | 型号: ${part} | 编程器: ${programmer}`,
      successStatus: 'AVR Flash 擦除完成',
      successLog: '✓ AVR Flash 擦除成功',
      errorPrefix: 'AVR 擦除失败',
    });
  }

  async readFlash({
    part = 'm328p',
    programmer = 'arduino',
    port,
    baud = 115200,
    length = 32768,
    outFile,
    filePath,
  } = {}) {
    if (SERIAL_PROGRAMMERS.has(programmer) && !port) {
      throw new Error(`编程器 ${programmer} 需要选择串口（COM口）！`);
    }
    const out = outFile || filePath;
    if (!out) throw new Error('未指定备份输出文件路径 (outFile)！');
    const len = Number(length ?? 32768);
    if (!Number.isFinite(len) || len <= 0) throw new Error('读取长度 length 必须大于 0！');
    return this.runCommand(
      buildAvrReadArgs({ part, programmer, port, baud, length: len, outFile: out }),
      {
        startStatus: '正在备份 AVR Flash...',
        startLog: `读取 AVR Flash | 型号: ${part} | 编程器: ${programmer} | 长度: ${len} bytes | 输出: ${out}`,
        successStatus: 'AVR Flash 备份完成',
        successLog: `✓ AVR Flash 已备份至 ${out}`,
        errorPrefix: 'AVR 读取失败',
      }
    );
  }
}
