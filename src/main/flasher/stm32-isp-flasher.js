import { spawn } from 'node:child_process';
import path from 'node:path';
import { BaseFlasher, ENGINES_DIR, getSpawnEnv } from './base-flasher.js';

export const STM32_ISP_SCRIPT = path.join(ENGINES_DIR, 'stm32_isp.py');

/**
 * 构造自研 STM32 AN3155 串口 ISP 命令行参数（纯函数，便于单测与 CLI/MCP 预演）。
 */
export function buildIspArgs({
  port,
  baud = 115200,
  family = 'F1',
  filePath,
  swapRtsDtr = false,
  resetActiveHigh = false,
  boot0ActiveLow = false,
  baseAddress = '',
}) {
  const args = [
    STM32_ISP_SCRIPT,
    '-p', port,
    '-b', String(baud),
    '-e',
    '-v',
  ];
  if (swapRtsDtr) args.push('-s');
  if (resetActiveHigh) args.push('-R');
  if (boot0ActiveLow) args.push('-B');
  const isHex = /\.hex$/i.test(filePath || '');
  if (baseAddress && !isHex) args.push('-a', baseAddress);
  args.push(filePath);
  return args;
}

function buildIspCommonArgs({ port, baud = 115200, swapRtsDtr = false, resetActiveHigh = false, boot0ActiveLow = false }) {
  const args = [STM32_ISP_SCRIPT, '-p', port, '-b', String(baud)];
  if (swapRtsDtr) args.push('-s');
  if (resetActiveHigh) args.push('-R');
  if (boot0ActiveLow) args.push('-B');
  return args;
}

export function buildIspInfoArgs(opts) {
  return [...buildIspCommonArgs(opts), '--info'];
}

export function buildIspEraseArgs(opts) {
  return [...buildIspCommonArgs(opts), '--erase-only'];
}

export function buildIspReadArgs({
  port,
  baud = 115200,
  swapRtsDtr = false,
  resetActiveHigh = false,
  boot0ActiveLow = false,
  baseAddress = '0x08000000',
  address,
  length = 65536,
  outFile,
  filePath,
} = {}) {
  const addr = address || baseAddress || '0x08000000';
  const len = Number(length ?? 65536);
  const out = outFile || filePath || 'flash-backup.bin';
  return [
    ...buildIspCommonArgs({ port, baud, swapRtsDtr, resetActiveHigh, boot0ActiveLow }),
    '-a', String(addr),
    '--read', out,
    '--length', String(len),
  ];
}

export class Stm32IspFlasher extends BaseFlasher {
  constructor() {
    super();
  }

  async flash({
    port,
    baud = 115200,
    family = 'F1',
    filePath,
    swapRtsDtr = false,
    resetActiveHigh = false,
    boot0ActiveLow = false,
    baseAddress = '',
  }) {
    this.validateFile(filePath);
    if (!port) {
      throw new Error('未选择串口（COM口）！');
    }

    this.isCancelled = false;
    this.status('正在启动 STM32 AN3155 串口 ISP 引擎...');
    this.progress(0, '准备就绪');
    this.log(`目标芯片: STM32 (串口 ISP) | 系列: ${family} | 串口: ${port} | 波特率: ${baud}`);
    this.log(`固件文件: ${filePath}`);
    this.log('【安全提醒】请确认：① 串口模块电平跳线帽已调至 3.3V；② BOOT0 接高电平(1)，BOOT1 接低电平(0) 并按过复位键。', 'warn');

    const args = buildIspArgs({
      port,
      baud,
      family,
      filePath,
      swapRtsDtr,
      resetActiveHigh,
      boot0ActiveLow,
      baseAddress,
    });

    return new Promise((resolve, reject) => {
      this.childProcess = spawn(this.pythonPath, args, {
        windowsHide: true,
        env: getSpawnEnv(),
      });

      this.status('正在连接 STM32 系统 Bootloader...');

      const handleData = (chunk) => {
        // 显式按 UTF-8 解码，避免子进程默认 gbk 造成中文乱码
        const text = chunk.toString('utf8');
        const lines = text.split(/\r?\n/);

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          // 芯片识别
          if (trimmed.includes('Chip id:') || trimmed.includes('Bootloader version')) {
            this.status('已识别到 STM32 芯片，正在擦除 Flash...');
            this.progress(15, '识别芯片');
            this.log(`✓ ${trimmed}`, 'success');
          }

          if (trimmed.includes('Erasing')) {
            this.status('正在擦除 Flash 扇区...');
            this.progress(25, '擦除扇区');
            this.log('正在执行整片 Flash 擦除...');
          }

          if (trimmed.includes('Writing')) {
            this.status('正在写入固件数据...');
          }

          if (trimmed.includes('Verifying')) {
            this.status('正在校验 Flash 写入内容...');
            this.progress(85, '校验中');
          }

          if (trimmed.includes('Verification OK')) {
            this.progress(98, '校验通过');
            this.log('✓ 数据校验完全一致 (Verification OK)', 'success');
          }

          // 进度百分比抓取。必须先判 Verifying 再判 Writing：
          // stm32loader 的进度行形如 "Writing [####  ] 45%" / "Verifying [####] 45%"。
          // 原逻辑把任何非 Verifying 行都当写入，导致无关行被误判为写入进度。
          const percentMatch = trimmed.match(/(\d+)%/);
          if (percentMatch) {
            const rawPercent = parseInt(percentMatch[1], 10);
            if (trimmed.includes('Verifying')) {
              const mapped = 80 + Math.round(rawPercent * 0.18);
              this.progress(mapped, `校验中: ${rawPercent}%`);
            } else if (trimmed.includes('Writing')) {
              const mapped = 30 + Math.round(rawPercent * 0.50);
              this.progress(mapped, `写入中: ${rawPercent}%`);
            }
            // 既不含 Verifying 也不含 Writing 的行一律忽略，绝不作为进度上报
          }

          if (!trimmed.includes('#') && !trimmed.includes('%')) {
            this.log(trimmed);
          }
        }
      };

      this.childProcess.stdout.on('data', handleData);
      this.childProcess.stderr.on('data', handleData);

      this.childProcess.on('error', (err) => {
        if (this.isCancelled) return;
        this.log(`串口 ISP 进程错误: ${err.message}`, 'error');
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
          this.status('🎉 STM32 (串口 ISP) 固件烧录成功！');
          this.log('🎉 烧录并校验完成！记得将 BOOT0 拨回 0 并复位，即可正常运行程序。', 'success');
          resolve({ success: true });
        } else {
          this.status('烧录失败');
          const errorMsg = `stm32loader 异常退出 (退出码 ${code})。请确认：① BOOT0 是否为 1 且按了复位键；② 串口 TX/RX 是否交叉反接；③ 串口模块电平是否为 3.3V。`;
          this.log(errorMsg, 'error');
          reject(new Error(errorMsg));
        }
      });
    });
  }

  async probeInfo({ port, baud = 115200, swapRtsDtr = false, resetActiveHigh = false, boot0ActiveLow = false } = {}) {
    if (!port) throw new Error('未选择串口（COM口）！');
    return this.runCommand(buildIspInfoArgs({ port, baud, swapRtsDtr, resetActiveHigh, boot0ActiveLow }), {
      startStatus: '正在通过串口 ISP 读取 STM32 芯片信息...',
      startLog: `探测 STM32 ISP 芯片信息 | 串口: ${port} | 波特率: ${baud}`,
      successStatus: 'STM32 ISP 芯片信息读取完成',
      successLog: '✓ STM32 ISP 芯片信息读取成功',
      errorPrefix: 'STM32 ISP 探测失败',
    });
  }

  async erase({ port, baud = 115200, swapRtsDtr = false, resetActiveHigh = false, boot0ActiveLow = false } = {}) {
    if (!port) throw new Error('未选择串口（COM口）！');
    return this.runCommand(buildIspEraseArgs({ port, baud, swapRtsDtr, resetActiveHigh, boot0ActiveLow }), {
      startStatus: '正在通过串口 ISP 执行整片擦除...',
      startLog: `擦除 STM32 ISP Flash | 串口: ${port} | 波特率: ${baud}`,
      successStatus: 'STM32 ISP Flash 擦除完成',
      successLog: '✓ STM32 ISP 整片擦除成功',
      errorPrefix: 'STM32 ISP 擦除失败',
    });
  }

  async readFlash({
    port,
    baud = 115200,
    swapRtsDtr = false,
    resetActiveHigh = false,
    boot0ActiveLow = false,
    baseAddress = '0x08000000',
    address,
    length = 65536,
    outFile,
    filePath,
  } = {}) {
    if (!port) throw new Error('未选择串口（COM口）！');
    const out = outFile || filePath;
    if (!out) throw new Error('未指定备份输出文件路径 (outFile)！');
    const len = Number(length ?? 65536);
    if (!Number.isFinite(len) || len <= 0) throw new Error('读取长度 length 必须大于 0！');
    const addr = address || baseAddress || '0x08000000';
    return this.runCommand(
      buildIspReadArgs({ port, baud, swapRtsDtr, resetActiveHigh, boot0ActiveLow, baseAddress, address: addr, length: len, outFile: out }),
      {
        startStatus: '正在通过串口 ISP 备份 STM32 Flash...',
        startLog: `读取 STM32 ISP Flash | 串口: ${port} | 地址: ${addr} | 长度: ${len} bytes | 输出: ${out}`,
        successStatus: 'STM32 ISP Flash 备份完成',
        successLog: `✓ STM32 ISP Flash 已备份至 ${out}`,
        errorPrefix: 'STM32 ISP 读取失败',
      }
    );
  }
}
