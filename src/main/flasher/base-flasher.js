import { EventEmitter } from 'node:events';
import fs from 'node:fs';

export class BaseFlasher extends EventEmitter {
  constructor() {
    super();
    this.childProcess = null;
    this.pythonPath = 'D:\\Python312\\python.exe';
    this.isCancelled = false;
  }

  log(text, level = 'info') {
    this.emit('log', { text, level, timestamp: Date.now() });
  }

  status(statusText) {
    this.emit('status', statusText);
  }

  progress(percent, detail = '') {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    this.emit('progress', { percent: clamped, detail });
  }

  validateFile(filePath) {
    if (!filePath) {
      throw new Error('未选择固件文件 (.hex 或 .bin)！');
    }
    if (!fs.existsSync(filePath)) {
      throw new Error(`固件文件不存在: ${filePath}`);
    }
  }

  cancel() {
    this.isCancelled = true;
    if (this.childProcess) {
      this.log('用户请求中止烧录操作...', 'warn');
      try {
        // 在 Windows 上彻底终止进程树
        this.childProcess.kill();
      } catch (err) {
        console.error('Error killing flasher process:', err);
      }
      this.childProcess = null;
    }
    this.status('已中止');
    this.emit('cancelled');
  }

  /**
   * 子类必须实现
   */
  async flash(params) {
    throw new Error('flash() 方法必须在具体适配器中实现');
  }
}
