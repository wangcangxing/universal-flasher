import { spawn } from 'node:child_process';
import { BaseFlasher, getSpawnEnv } from './base-flasher.js';

/**
 * 构造 esptool v5.x 命令行参数（纯函数，便于单测）。
 * @param {object} opts
 * @returns {string[]}
 */
export function buildEspArgs({
  chip = 'auto',
  port,
  baud = 460800,
  address = '0x0',
  before = 'default-reset',
  after = 'hard-reset',
  filePath,
}) {
  const args = [
    '-m', 'esptool',
    '--chip', chip || 'auto',
    '--port', port,
    '--baud', String(baud || 460800),
  ];
  if (before) args.push('--before', before);
  if (after) args.push('--after', after);
  args.push('write-flash', address || '0x0', filePath);
  return args;
}

function buildEspCommonArgs({ chip = 'auto', port, baud = 460800, before = 'default-reset', after = 'hard-reset' }) {
  const args = ['-m', 'esptool', '--chip', chip || 'auto', '--port', port, '--baud', String(baud || 460800)];
  if (before) args.push('--before', before);
  if (after) args.push('--after', after);
  return args;
}

export function buildEspInfoArgs(opts) {
  return [...buildEspCommonArgs(opts), 'flash-id'];
}

export function buildEspEraseArgs(opts) {
  return [...buildEspCommonArgs(opts), 'erase-flash'];
}

export function buildEspReadArgs({
  chip = 'auto',
  port,
  baud = 460800,
  before = 'default-reset',
  after = 'hard-reset',
  address = '0x0',
  baseAddress,
  length = 65536,
  outFile,
  filePath,
} = {}) {
  const addr = address || baseAddress || '0x0';
  const len = Number(length ?? 65536);
  const out = outFile || filePath || 'flash-backup.bin';
  return [
    ...buildEspCommonArgs({ chip, port, baud, before, after }),
    'read-flash',
    String(addr),
    String(len),
    out,
  ];
}

/**
 * 解析 esptool 实时输出中的烧录进度百分比（纯函数，便于单测）。
 * 典型行：`Writing at 0x00010000... (25 %)` 或 `Writing at 0x00014000 [==>   ] 35.0%`
 * @param {string} line
 * @returns {{ rawPercent: number, mapped: number } | null}
 */
export function parseEspProgress(line) {
  const trimmed = String(line || '').trim();
  if (!/Writing at\b/i.test(trimmed)) return null;
  const match = trimmed.match(/\(?\s*(\d+(?:\.\d+)?)\s*%\s*\)?/);
  if (!match) return null;
  const rawPercent = Math.max(0, Math.min(100, Math.round(parseFloat(match[1]))));
  // 将 0-100 映射到 25% - 95%
  const mapped = 25 + Math.round(rawPercent * 0.70);
  return { rawPercent, mapped };
}

/**
 * Espressif ESP32 / ESP8266 烧录适配器（底层复用 esptool，GPL-2.0-or-later 子进程解耦调用）。
 */
export class EspFlasher extends BaseFlasher {
  constructor() {
    super();
  }

  async flash({
    chip = 'auto',
    port,
    baud = 460800,
    address = '0x0',
    before = 'default-reset',
    after = 'hard-reset',
    filePath,
  }) {
    this.validateFile(filePath);
    if (!port) {
      throw new Error('未选择串口（COM口）！');
    }

    this.isCancelled = false;
    this.status('正在启动 ESP 烧录引擎 (esptool)...');
    this.progress(0, '准备连接');
    this.log(`目标芯片: ${chip} | 串口: ${port} | 波特率: ${baud} | 基址: ${address}`);
    this.log(`固件文件: ${filePath}`);
    this.log('【提示】正在自动复位芯片进入下载模式；如长期卡在 Connecting...，请按住 BOOT(IO0) 键后按一下 EN(RST) 键。', 'warn');

    const args = buildEspArgs({ chip, port, baud, address, before, after, filePath });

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

          if (/Detecting chip type|Chip is\b/i.test(trimmed)) {
            this.status('已连接并识别 ESP 芯片');
            this.progress(10, '识别芯片');
            this.log(`✓ ${trimmed}`, 'success');
            continue;
          }

          if (/Uploading stub|Running stub/i.test(trimmed)) {
            this.progress(20, '加载 Stub');
          }

          if (/Erasing flash/i.test(trimmed)) {
            this.status('正在擦除 Flash 区域...');
            this.progress(24, '擦除区域');
          }

          const prog = parseEspProgress(trimmed);
          if (prog) {
            this.status('正在写入 ESP 固件...');
            this.progress(prog.mapped, `写入中: ${prog.rawPercent}%`);
            continue;
          }

          if (/Hash of data verified/i.test(trimmed)) {
            this.progress(98, '校验通过');
            this.log(`✓ ${trimmed}`, 'success');
            continue;
          }

          if (/Hard resetting/i.test(trimmed)) {
            this.log(`✓ ${trimmed}`, 'success');
            continue;
          }

          this.log(trimmed);
        }
      };

      this.childProcess.stdout.on('data', handleData);
      this.childProcess.stderr.on('data', handleData);

      this.childProcess.on('error', (err) => {
        if (this.isCancelled) return;
        this.log(`ESP 烧录进程错误: ${err.message}`, 'error');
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
          this.status('🎉 ESP 固件烧录成功！');
          this.log('🎉 烧录并校验通过，芯片已复位运行！', 'success');
          resolve({ success: true });
        } else {
          this.status('烧录失败');
          const errorMsg = `esptool 异常退出 (退出码 ${code})。请检查：① 串口选择是否正确；② 是否进入下载模式（按住 BOOT 再按 EN）；③ 串口未被其他串口助手占用。`;
          this.log(errorMsg, 'error');
          reject(new Error(errorMsg));
        }
      });
    });
  }

  async probeInfo({ chip = 'auto', port, baud = 460800, before = 'default-reset', after = 'hard-reset' } = {}) {
    if (!port) throw new Error('未选择串口（COM口）！');
    return this.runCommand(buildEspInfoArgs({ chip, port, baud, before, after }), {
      startStatus: '正在连接 ESP 芯片并读取 Flash ID...',
      startLog: `探测 ESP 芯片信息 | 芯片: ${chip} | 串口: ${port}`,
      successStatus: 'ESP 芯片信息读取完成',
      successLog: '✓ ESP 芯片及 Flash ID 读取成功',
      errorPrefix: 'esptool 探测失败',
    });
  }

  async erase({ chip = 'auto', port, baud = 460800, before = 'default-reset', after = 'hard-reset' } = {}) {
    if (!port) throw new Error('未选择串口（COM口）！');
    return this.runCommand(buildEspEraseArgs({ chip, port, baud, before, after }), {
      startStatus: '正在执行 ESP 整片 Flash 擦除...',
      startLog: `擦除 ESP Flash | 芯片: ${chip} | 串口: ${port}`,
      successStatus: 'ESP Flash 擦除完成',
      successLog: '✓ ESP 整片 Flash 擦除成功',
      errorPrefix: 'esptool 擦除失败',
    });
  }

  async readFlash({
    chip = 'auto',
    port,
    baud = 460800,
    before = 'default-reset',
    after = 'hard-reset',
    address = '0x0',
    baseAddress,
    length = 65536,
    outFile,
    filePath,
  } = {}) {
    if (!port) throw new Error('未选择串口（COM口）！');
    const out = outFile || filePath;
    if (!out) throw new Error('未指定备份输出文件路径 (outFile)！');
    const len = Number(length ?? 65536);
    if (!Number.isFinite(len) || len <= 0) throw new Error('读取长度 length 必须大于 0！');
    const addr = address || baseAddress || '0x0';
    return this.runCommand(
      buildEspReadArgs({ chip, port, baud, before, after, address: addr, baseAddress, length: len, outFile: out }),
      {
        startStatus: '正在通过 esptool 备份 ESP Flash...',
        startLog: `读取 ESP Flash | 芯片: ${chip} | 串口: ${port} | 地址: ${addr} | 长度: ${len} bytes | 输出: ${out}`,
        successStatus: 'ESP Flash 备份完成',
        successLog: `✓ ESP Flash 已备份至 ${out}`,
        errorPrefix: 'esptool 读取失败',
      }
    );
  }
}
