import { spawn } from 'node:child_process';
import { BaseFlasher, getSpawnEnv } from './base-flasher.js';

/**
 * 构造 pyOCD 命令行参数（纯函数，便于单测与 CLI/MCP 预演）。
 */
export function buildSwdArgs({ target = 'cortex_m', probeId = '', baseAddress = '', filePath }) {
  const args = ['-m', 'pyocd', 'flash', '-t', target || 'cortex_m'];
  if (probeId) args.push('-u', probeId);
  if (baseAddress) args.push('-a', baseAddress);
  args.push(filePath);
  return args;
}

export function buildSwdInfoArgs({ target = 'cortex_m', probeId = '' } = {}) {
  const args = ['-m', 'pyocd', 'cmd', '-t', target || 'cortex_m'];
  if (probeId) args.push('-u', probeId);
  args.push('-c', 'status');
  return args;
}

export function buildSwdEraseArgs({ target = 'cortex_m', probeId = '' } = {}) {
  const args = ['-m', 'pyocd', 'erase', '--mass', '-t', target || 'cortex_m'];
  if (probeId) args.push('-u', probeId);
  return args;
}

export function buildSwdReadArgs({
  target = 'cortex_m',
  probeId = '',
  baseAddress = '0x08000000',
  address,
  length = 65536,
  outFile,
  filePath,
} = {}) {
  const addr = address || baseAddress || '0x08000000';
  const len = Number(length ?? 65536);
  const out = outFile || filePath || 'flash-backup.bin';
  const normalizedOut = String(out).replace(/\\/g, '/');
  const args = ['-m', 'pyocd', 'cmd', '-t', target || 'cortex_m'];
  if (probeId) args.push('-u', probeId);
  args.push('-c', `savemem ${addr} ${len} "${normalizedOut}"`);
  return args;
}

export class Stm32SwdFlasher extends BaseFlasher {
  constructor() {
    super();
  }

  // 默认用 pyOCD 内置的通用 Cortex-M 目标；stm32f103c8/f401cc/f411ce 并非 pyOCD 0.46.1 内置目标名，勿作默认值
  async flash({ target = 'cortex_m', probeId = '', baseAddress = '', filePath }) {
    this.validateFile(filePath);

    this.isCancelled = false;
    this.status('正在连接 SWD 探针 (pyOCD)...');
    this.progress(0, '连接探针中');
    this.log(`目标架构: ARM Cortex-M | 芯片: ${target}`);
    this.log(`SWD 探针: ${probeId || '自动检测默认探针'}`);
    this.log(`固件文件: ${filePath}`);

    const args = buildSwdArgs({ target, probeId, baseAddress, filePath });

    return new Promise((resolve, reject) => {
      this.childProcess = spawn(this.pythonPath, args, {
        windowsHide: true,
        env: getSpawnEnv(),
      });

      this.log('【提示】正在通过 SWD 协议建立连接，请确保仿真器与目标板接线牢固（SWDIO, SWCLK, GND, 3.3V）...', 'info');

      const handleData = (chunk) => {
        // 显式按 UTF-8 解码，避免子进程默认 gbk 造成中文乱码
        const text = chunk.toString('utf8');
        const lines = text.split(/\r?\n/);

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          // 识别探针连接
          if (trimmed.includes('Connected to') || trimmed.includes('Target:')) {
            this.status('探针连接成功，正在识别目标核心...');
            this.progress(15, '识别核心');
            this.log(`✓ ${trimmed}`, 'success');
          }

          // 擦除
          if (trimmed.includes('Erasing') || trimmed.includes('erased')) {
            this.status('正在擦除 Flash 扇区...');
            this.progress(35, '擦除扇区');
            this.log('正在执行扇区擦除...');
          }

          // 进度条百分比抓取 (如: [============        ]  60% 或 60%)
          const percentMatch = trimmed.match(/(\d+)%/);
          if (percentMatch) {
            const rawPercent = parseInt(percentMatch[1], 10);
            // 映射到 35% - 90%
            const mapped = 35 + Math.round(rawPercent * 0.55);
            this.progress(mapped, `正在烧录: ${rawPercent}%`);
          }

          // 烧录完成标志
          if (trimmed.includes('Programmed') || trimmed.includes('Verified')) {
            this.progress(95, '校验成功');
            this.log(`✓ ${trimmed}`, 'success');
          }

          // 常规日志
          if (!trimmed.includes('[=') && !trimmed.includes('[ -')) {
            this.log(trimmed);
          }
        }
      };

      this.childProcess.stdout.on('data', handleData);
      this.childProcess.stderr.on('data', handleData);

      this.childProcess.on('error', (err) => {
        if (this.isCancelled) return;
        this.log(`SWD 进程错误: ${err.message}`, 'error');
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
          this.status('🎉 STM32 (SWD) 固件烧录成功！');
          this.log('🎉 芯片写入及校验已全部通过！', 'success');
          resolve({ success: true });
        } else {
          this.status('烧录失败');
          const errorMsg = `pyOCD 异常退出 (退出码 ${code})。请检查：① 目标板是否供电；② SWD 连线 (DIO/CLK/GND) 是否松动；③ 芯片型号是否匹配。`;
          this.log(errorMsg, 'error');
          reject(new Error(errorMsg));
        }
      });
    });
  }

  async probeInfo({ target = 'cortex_m', probeId = '' } = {}) {
    return this.runCommand(buildSwdInfoArgs({ target, probeId }), {
      startStatus: '正在通过 SWD 探针读取目标芯片信息...',
      startLog: `探测 SWD 目标芯片 | 目标: ${target} | 探针: ${probeId || '自动检测'}`,
      successStatus: 'SWD 芯片信息读取完成',
      successLog: '✓ SWD 目标信息探测完成',
      errorPrefix: 'pyOCD 探针连接失败',
    });
  }

  async erase({ target = 'cortex_m', probeId = '' } = {}) {
    return this.runCommand(buildSwdEraseArgs({ target, probeId }), {
      startStatus: '正在通过 SWD 执行整片 Flash 擦除...',
      startLog: `擦除 SWD 目标 Flash | 目标: ${target} | 探针: ${probeId || '自动检测'}`,
      successStatus: 'SWD Flash 擦除完成',
      successLog: '✓ STM32 (SWD) 整片 Flash 擦除成功',
      errorPrefix: 'pyOCD 擦除失败',
    });
  }

  async readFlash({
    target = 'cortex_m',
    probeId = '',
    baseAddress = '0x08000000',
    address,
    length = 65536,
    outFile,
    filePath,
  } = {}) {
    const out = outFile || filePath;
    if (!out) throw new Error('未指定备份输出文件路径 (outFile)！');
    const len = Number(length ?? 65536);
    if (!Number.isFinite(len) || len <= 0) throw new Error('读取长度 length 必须大于 0！');
    const addr = address || baseAddress || '0x08000000';
    return this.runCommand(
      buildSwdReadArgs({ target, probeId, baseAddress, address: addr, length: len, outFile: out }),
      {
        startStatus: '正在通过 SWD 备份目标芯片 Flash...',
        startLog: `读取 SWD Flash | 目标: ${target} | 地址: ${addr} | 长度: ${len} bytes | 输出: ${out}`,
        successStatus: 'SWD Flash 备份完成',
        successLog: `✓ STM32 (SWD) Flash 已备份至 ${out}`,
        errorPrefix: 'pyOCD 读取失败',
      }
    );
  }
}
