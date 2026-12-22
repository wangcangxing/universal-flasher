import { spawn } from 'node:child_process';
import path from 'node:path';
import { BaseFlasher, ENGINES_DIR, getSpawnEnv } from './base-flasher.js';

export const WCH_ISP_SCRIPT = path.join(ENGINES_DIR, 'wch_isp.py');

const WCH_BAUD_MAP = {
  '115200': 'Baud115200',
  '1000000': 'Baud1m',
  '2000000': 'Baud2m',
  'Baud115200': 'Baud115200',
  'Baud1m': 'Baud1m',
  'Baud2m': 'Baud2m',
};

/**
 * 构造 wchisp 命令行参数（纯函数，便于单测）。
 * @param {object} opts
 * @returns {string[]}
 */
export function buildWchArgs({
  transport = 'usb',
  port,
  baud = 'Baud115200',
  noVerify = false,
  noReset = false,
  filePath,
}) {
  const args = [WCH_ISP_SCRIPT];
  if (transport === 'serial') {
    args.push('-s', '-p', port, '-b', WCH_BAUD_MAP[String(baud)] || 'Baud115200');
  } else {
    args.push('-u');
  }
  args.push('flash');
  if (noVerify) args.push('--no-verify');
  if (noReset) args.push('--no-reset');
  args.push(filePath);
  return args;
}

function buildWchTransportArgs({ transport = 'usb', port, baud = 'Baud115200' }) {
  const args = [WCH_ISP_SCRIPT];
  if (transport === 'serial') {
    args.push('-s', '-p', port, '-b', WCH_BAUD_MAP[String(baud)] || 'Baud115200');
  } else {
    args.push('-u');
  }
  return args;
}

export function buildWchInfoArgs(opts = {}) {
  return [...buildWchTransportArgs(opts), 'info'];
}

export function buildWchEraseArgs({ transport = 'usb', port, baud = 'Baud115200', noReset = false } = {}) {
  const args = [...buildWchTransportArgs({ transport, port, baud }), 'erase'];
  if (noReset) args.push('--no-reset');
  return args;
}

/**
 * 解析 wchisp 输出阶段与进度（纯函数，便于单测）。
 * @param {string} line
 * @returns {{ percent: number, detail: string } | null}
 */
export function parseWchProgress(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return null;

  const pct = trimmed.match(/(\d+)\s*%/);
  if (/Erasing/i.test(trimmed)) {
    return { percent: 25, detail: '擦除 Flash' };
  }
  if (/Writing|Flashing/i.test(trimmed)) {
    const raw = pct ? Math.min(100, parseInt(pct[1], 10)) : 50;
    return { percent: 30 + Math.round(raw * 0.45), detail: `写入中: ${raw}%` };
  }
  if (/Verifying/i.test(trimmed)) {
    const raw = pct ? Math.min(100, parseInt(pct[1], 10)) : 50;
    return { percent: 75 + Math.round(raw * 0.20), detail: `校验中: ${raw}%` };
  }
  if (/Resetting|Flash done/i.test(trimmed)) {
    return { percent: 98, detail: '校验通过，正在复位' };
  }
  return null;
}

/**
 * 沁恒 CH32 / CH5xx 烧录适配器（默认使用内置清洁室自研 WCH ISP 引擎）。
 */
export class WchFlasher extends BaseFlasher {
  constructor() {
    super();
  }

  async flash({
    transport = 'usb',
    port,
    baud = 'Baud115200',
    noVerify = false,
    noReset = false,
    filePath,
  }) {
    this.validateFile(filePath);
    if (transport === 'serial' && !port) {
      throw new Error('WCH 串口 ISP 模式需要选择串口（COM口）！');
    }

    this.isCancelled = false;
    this.status('正在启动 WCH 烧录引擎 (wchisp)...');
    this.progress(0, '连接设备中');
    this.log(`目标家族: 沁恒 CH32 / CH5xx | 传输层: ${transport === 'serial' ? `串口 (${port})` : 'USB ISP'}`);
    this.log(`固件文件: ${filePath}`);
    if (transport === 'usb') {
      this.log('【提示】USB ISP 模式请先按住开发板 BOOT 键再插入 USB 线进入下载模式（需安装 WinUSB / CH375 驱动）。', 'warn');
    }

    const args = buildWchArgs({ transport, port, baud, noVerify, noReset, filePath });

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

          if (/Chip:|Found chip|BTVER/i.test(trimmed)) {
            this.progress(15, '识别芯片');
            this.log(`✓ ${trimmed}`, 'success');
            continue;
          }

          const prog = parseWchProgress(trimmed);
          if (prog) {
            this.status(prog.detail);
            this.progress(prog.percent, prog.detail);
          }

          this.log(trimmed);
        }
      };

      this.childProcess.stdout.on('data', handleData);
      this.childProcess.stderr.on('data', handleData);

      this.childProcess.on('error', (err) => {
        if (this.isCancelled) return;
        this.log(`wchisp 启动失败 (${this.pythonPath}): ${err.message}`, 'error');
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
          this.status('🎉 WCH 芯片固件烧录成功！');
          this.log('🎉 沁恒芯片烧录完成！', 'success');
          resolve({ success: true });
        } else {
          this.status('烧录失败');
          const errorMsg = `wchisp 异常退出 (退出码 ${code})。请检查：① 芯片是否已按住 BOOT 进入 ISP 模式；② USB 模式需 Zadig 安装 WinUSB 或官方 CH375 驱动。`;
          this.log(errorMsg, 'error');
          reject(new Error(errorMsg));
        }
      });
    });
  }

  async probeInfo({ transport = 'usb', port, baud = 'Baud115200' } = {}) {
    if (transport === 'serial' && !port) throw new Error('WCH 串口 ISP 模式需要选择串口（COM口）！');
    return this.runCommand(buildWchInfoArgs({ transport, port, baud }), {
      startStatus: '正在读取 WCH 芯片信息...',
      startLog: `探测 WCH 芯片信息 | 传输层: ${transport === 'serial' ? `串口 (${port})` : 'USB ISP'}`,
      successStatus: 'WCH 芯片信息读取完成',
      successLog: '✓ WCH 芯片信息读取成功',
      errorPrefix: 'wchisp 探测失败',
    });
  }

  async erase({ transport = 'usb', port, baud = 'Baud115200', noReset = false } = {}) {
    if (transport === 'serial' && !port) throw new Error('WCH 串口 ISP 模式需要选择串口（COM口）！');
    return this.runCommand(buildWchEraseArgs({ transport, port, baud, noReset }), {
      startStatus: '正在擦除 WCH 代码 Flash...',
      startLog: `擦除 WCH Flash | 传输层: ${transport === 'serial' ? `串口 (${port})` : 'USB ISP'}`,
      successStatus: 'WCH Flash 擦除完成',
      successLog: '✓ WCH Flash 擦除成功',
      errorPrefix: 'wchisp 擦除失败',
    });
  }

  async readFlash() {
    throw new Error('STC 8051 / 沁恒 WCH ISP 协议不支持读取/备份 Flash（硬件 ISP 仅支持擦除、编程与校验）。');
  }
}
