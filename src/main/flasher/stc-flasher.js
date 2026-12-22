import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { BaseFlasher, getSpawnEnv } from './base-flasher.js';

/**
 * 构造 stcgal 命令行参数（纯函数，便于单测、不触碰硬件）。
 *
 * 参照 PZ-ISP / STC-ISP 官方工具的核心流程：两阶段波特率握手（低波特率握手 ->
 * 测晶振频率 -> 切高速传输）由 stcgal 内部自动完成，这里只需把参数透传：
 *  - handshake  对应 -l（握手波特率，默认 2400）
 *  - trim       对应 -t（IRC 频率）。注意 stcgal 源码 frontend.py 是 round(opts.trim*1000)，
 *               help 里写 kHz 是错的，实际输入单位是 MHz（如 11.0592），仅 STC15+ 有效。
 *  - eepromFile 作为第二个位置参数，stcgal 支持同时烧录 code + eeprom。
 */
export function buildStcArgs({
  port,
  baud = 115200,
  protocol = 'auto',
  filePath,
  handshake,
  trim,
  eepromFile,
}) {
  const args = [
    '-m', 'stcgal',
    '-P', protocol || 'auto',
    '-p', port,
    '-b', String(baud),
  ];
  if (handshake) args.push('-l', String(handshake));
  if (trim) args.push('-t', String(trim));
  args.push(filePath);
  if (eepromFile) args.push(eepromFile);
  return args;
}

export function buildStcInfoArgs({ port, baud = 115200, protocol = 'auto', handshake }) {
  const args = ['-m', 'stcgal', '-P', protocol || 'auto', '-p', port, '-b', String(baud)];
  if (handshake) args.push('-l', String(handshake));
  return args;
}

export function buildStcEraseArgs({ port, baud = 115200, protocol = 'auto', handshake }) {
  const args = ['-m', 'stcgal', '-e', '-P', protocol || 'auto', '-p', port, '-b', String(baud)];
  if (handshake) args.push('-l', String(handshake));
  return args;
}

export class StcFlasher extends BaseFlasher {
  constructor() {
    super();
  }

  async flash({ port, baud = 115200, protocol = 'auto', filePath, handshake, trim, eepromFile }) {
    this.validateFile(filePath);
    if (!port) {
      throw new Error('未选择串口（COM口）！');
    }
    if (eepromFile && !fs.existsSync(eepromFile)) {
      throw new Error(`EEPROM 文件不存在: ${eepromFile}`);
    }

    this.isCancelled = false;
    this.status('正在启动 STC 烧录引擎 (stcgal)...');
    this.progress(0, '准备就绪');
    this.log(`目标芯片: STC 8051 | 协议: ${protocol} | 串口: ${port} | 传输波特率: ${baud}`);
    if (handshake) this.log(`握手波特率: ${handshake}（stcgal 将自动测频并切换到 ${baud}）`);
    if (trim) this.log(`IRC 目标频率: ${trim} MHz（STC15+ 生效）`);
    this.log(`固件文件: ${filePath}`);
    if (eepromFile) this.log(`EEPROM 文件: ${eepromFile}`);

    const args = buildStcArgs({ port, baud, protocol, filePath, handshake, trim, eepromFile });

    return new Promise((resolve, reject) => {
      this.childProcess = spawn(this.pythonPath, args, {
        windowsHide: true,
        env: getSpawnEnv(),
      });

      this.status('⏳ 等待单片机冷启动（请给单片机断电后重新上电）...');
      this.log('【提示】stcgal 正在监听串口。请将单片机电源关闭，然后重新打开...', 'warn');

      let stderrBuf = '';
      let writingPhase = false; // tqdm 写入阶段标志，用于处理分块输出的裸百分比行

      const handleData = (chunk) => {
        // 显式按 UTF-8 解码，避免子进程默认 gbk 造成中文乱码
        const text = chunk.toString('utf8');
        stderrBuf += text;

        const lines = text.split(/\r?\n/);
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          // 握手捕获：stcgal 的 "Waiting for MCU, please cycle power: " 可能换行输出，
          // "done" 未必与提示在同一行，因此分别识别两种状态。
          if (/Waiting for MCU, please cycle power:\s*done/i.test(trimmed)) {
            this.status('已成功与单片机握手！正在读取芯片信息...');
            this.progress(10, '握手成功');
            this.log('✓ 成功握手，单片机已响应冷启动', 'success');
          } else if (trimmed.includes('Waiting for MCU, please cycle power')) {
            // 尚未完成的握手：提示用户冷启动，不要误报为失败
            this.status('⏳ 等待单片机冷启动（请断开电源后重新上电）...');
          }

          // 芯片型号识别
          if (trimmed.startsWith('Target model:')) {
            this.log(`✓ ${trimmed}`, 'success');
          }
          if (trimmed.startsWith('Target frequency:')) {
            this.log(`  ${trimmed}`);
          }

          // 擦除阶段
          if (trimmed.includes('Erasing flash: done')) {
            this.status('Flash 擦除成功，准备写入代码...');
            this.progress(25, '擦除完成');
            this.log('✓ Flash 扇区擦除完成');
          }

          // 写入进度百分比抓取。
          // stcgal 1.10 使用 tqdm，形如 "Writing flash:  50%|#####     | 8192/16384"；
          // tqdm 会分块刷新，同一行可能只有裸百分比，因此用 writingPhase 追踪写入阶段。
          if (/Writing flash/i.test(trimmed)) {
            this.status('正在写入固件数据...');
          }
          const isWritingLine = /Writing flash/i.test(trimmed) || writingPhase;
          const progressMatch = trimmed.match(/(\d+)%/);
          if (isWritingLine && progressMatch) {
            const rawPercent = parseInt(progressMatch[1], 10);
            writingPhase = rawPercent < 100;
            // 将 0-100 映射到 25% - 90%
            const mapped = 25 + Math.round(rawPercent * 0.65);
            this.progress(mapped, `正在写入: ${rawPercent}%`);
          }

          // 校验与配置
          if (trimmed.includes('Setting options: done')) {
            this.progress(95, '配置选项');
            this.log('✓ 硬件选项与熔丝位设置完成');
          }

          if (trimmed.includes('Disconnected!')) {
            this.log('串口已断开连接');
          }

          // 常规日志输出：屏蔽 tqdm 进度条行（含进度条竖线或裸百分比），保留阶段完成提示
          const isTqdmLine = isWritingLine && (trimmed.includes('|') || /(\d+)%/.test(trimmed));
          if (!isTqdmLine && (!trimmed.includes('Writing') || trimmed.includes('done'))) {
            this.log(trimmed);
          }
        }
      };

      this.childProcess.stdout.on('data', handleData);
      this.childProcess.stderr.on('data', handleData);

      this.childProcess.on('error', (err) => {
        if (this.isCancelled) return;
        this.log(`进程错误: ${err.message}`, 'error');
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
          this.status('🎉 STC 8051 固件烧录成功！');
          this.log('🎉 烧录全部完成，单片机已启动运行！', 'success');
          resolve({ success: true });
        } else {
          this.status('烧录失败');
          const errorMsg = `stcgal 退出码: ${code}。可能原因：未及时冷启动断电上电、COM口选择错误或波特率不匹配。`;
          this.log(errorMsg, 'error');
          reject(new Error(errorMsg));
        }
      });
    });
  }

  async probeInfo({ port, baud = 115200, protocol = 'auto', handshake } = {}) {
    if (!port) throw new Error('未选择串口（COM口）！');
    return this.runCommand(buildStcInfoArgs({ port, baud, protocol, handshake }), {
      startStatus: '⏳ 等待 STC 单片机冷启动以读取芯片信息...',
      startLog: `正在探测 STC 芯片信息 | 串口: ${port} | 协议: ${protocol}`,
      successStatus: 'STC 芯片信息读取完成',
      successLog: '✓ STC 芯片信息读取成功',
      errorPrefix: 'STC 芯片信息读取失败',
    });
  }

  async erase({ port, baud = 115200, protocol = 'auto', handshake } = {}) {
    if (!port) throw new Error('未选择串口（COM口）！');
    return this.runCommand(buildStcEraseArgs({ port, baud, protocol, handshake }), {
      startStatus: '⏳ 等待 STC 单片机冷启动以擦除 Flash...',
      startLog: `正在擦除 STC Flash | 串口: ${port} | 协议: ${protocol}`,
      successStatus: 'STC Flash 擦除完成',
      successLog: '✓ STC Flash 擦除成功',
      errorPrefix: 'STC Flash 擦除失败',
    });
  }

  async readFlash() {
    throw new Error('STC 8051 / 沁恒 WCH ISP 协议不支持读取/备份 Flash（硬件 Bootloader 未提供读出指令）。');
  }
}
