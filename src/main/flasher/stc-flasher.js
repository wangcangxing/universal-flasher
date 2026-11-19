import { spawn } from 'node:child_process';
import { BaseFlasher } from './base-flasher.js';

export class StcFlasher extends BaseFlasher {
  constructor() {
    super();
  }

  async flash({ port, baud = 115200, protocol = 'auto', filePath }) {
    this.validateFile(filePath);
    if (!port) {
      throw new Error('未选择串口（COM口）！');
    }

    this.isCancelled = false;
    this.status('正在启动 STC 烧录引擎 (stcgal)...');
    this.progress(0, '准备就绪');
    this.log(`目标芯片: STC 8051 | 协议: ${protocol} | 串口: ${port} | 波特率: ${baud}`);
    this.log(`固件文件: ${filePath}`);

    const args = [
      '-m', 'stcgal',
      '-P', protocol || 'auto',
      '-p', port,
      '-b', String(baud),
      filePath
    ];

    return new Promise((resolve, reject) => {
      this.childProcess = spawn(this.pythonPath, args, {
        windowsHide: true,
      });

      this.status('⏳ 等待单片机冷启动（请给单片机断电后重新上电）...');
      this.log('【提示】stcgal 正在监听串口。请将单片机电源关闭，然后重新打开...', 'warn');

      let stderrBuf = '';

      const handleData = (chunk) => {
        const text = chunk.toString();
        stderrBuf += text;

        const lines = text.split(/\r?\n/);
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          // 握手捕获
          if (trimmed.includes('Waiting for MCU, please cycle power: done')) {
            this.status('已成功与单片机握手！正在读取芯片信息...');
            this.progress(10, '握手成功');
            this.log('✓ 成功握手，单片机已响应冷启动', 'success');
          } else if (trimmed.includes('Waiting for MCU, please cycle power:')) {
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

          // 写入进度百分比抓取 (如: Writing 8192 bytes:  50% [======   ])
          const progressMatch = trimmed.match(/Writing\s+\d+\s+bytes:\s+(\d+)%/i);
          if (progressMatch) {
            const rawPercent = parseInt(progressMatch[1], 10);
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

          // 常规日志输出
          if (!trimmed.includes('Writing') || trimmed.includes('done')) {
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
}
