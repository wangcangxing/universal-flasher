import { spawn } from 'node:child_process';
import { BaseFlasher } from './base-flasher.js';

export class Stm32IspFlasher extends BaseFlasher {
  constructor() {
    super();
  }

  async flash({ port, baud = 115200, family = 'F1', filePath }) {
    this.validateFile(filePath);
    if (!port) {
      throw new Error('未选择串口（COM口）！');
    }

    this.isCancelled = false;
    this.status('正在启动 STM32 串口 ISP 引擎 (stm32loader)...');
    this.progress(0, '准备就绪');
    this.log(`目标芯片: STM32 (串口 ISP) | 系列: ${family} | 串口: ${port} | 波特率: ${baud}`);
    this.log(`固件文件: ${filePath}`);
    this.log('【安全提醒】请确认：① 串口模块电平跳线帽已调至 3.3V；② BOOT0 接高电平(1)，BOOT1 接低电平(0) 并按过复位键。', 'warn');

    const args = [
      '-m', 'stm32loader',
      '-p', port,
      '-b', String(baud),
      '-e', // 擦除
      '-w', // 写入
      '-v', // 校验
      '-f', family || 'F1',
      filePath
    ];

    return new Promise((resolve, reject) => {
      this.childProcess = spawn(this.pythonPath, args, {
        windowsHide: true,
      });

      this.status('正在连接 STM32 系统 Bootloader...');

      const handleData = (chunk) => {
        const text = chunk.toString();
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

          // 进度百分比抓取 (如: Writing [######     ]  45%)
          const percentMatch = trimmed.match(/(\d+)%/);
          if (percentMatch) {
            const rawPercent = parseInt(percentMatch[1], 10);
            if (trimmed.includes('Writing') || !trimmed.includes('Verifying')) {
              const mapped = 30 + Math.round(rawPercent * 0.50);
              this.progress(mapped, `写入中: ${rawPercent}%`);
            } else if (trimmed.includes('Verifying')) {
              const mapped = 80 + Math.round(rawPercent * 0.18);
              this.progress(mapped, `校验中: ${rawPercent}%`);
            }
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
}
