import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import path from 'node:path';
import {
  ENGINES_DIR,
  findPython,
  getSpawnEnv,
  killProcessTree,
} from './flasher/base-flasher.js';
import {
  createLineStreamParser,
  parseTelemetryLine,
} from './serial-monitor-parser.js';

export const SERIAL_MONITOR_SCRIPT = path.join(ENGINES_DIR, 'serial_monitor.py');

export class SerialMonitorManager extends EventEmitter {
  constructor({
    spawnImpl = spawn,
    pythonPath = null,
    scriptPath = SERIAL_MONITOR_SCRIPT,
    killImpl = killProcessTree,
    stopGraceMs = 600,
    stopHardTimeoutMs = 2500,
  } = {}) {
    super();
    this.spawnImpl = spawnImpl;
    this.pythonPath = pythonPath || null;
    this.scriptPath = scriptPath;
    this.killImpl = killImpl;
    this.stopGraceMs = stopGraceMs;
    this.stopHardTimeoutMs = stopHardTimeoutMs;

    this.childProcess = null;
    this._running = false;
    this._port = '';
    this._baud = 115200;
    this._stopReason = null;
    this._stoppingPromise = null;
    this._parser = null;
  }

  isRunning() {
    return Boolean(this._running && this.childProcess);
  }

  getStatus() {
    return {
      running: this.isRunning(),
      port: this._port,
      baud: this._baud,
    };
  }

  async start({ port, baud = 115200 } = {}) {
    const normalizedPort = typeof port === 'string' ? port.trim() : '';
    if (!normalizedPort) {
      throw new Error('请先选择有效的串口号 (port)');
    }
    const normalizedBaud = Number(baud);
    if (!Number.isInteger(normalizedBaud) || normalizedBaud <= 0) {
      throw new Error(`无效的波特率: ${baud}`);
    }

    if (this._stoppingPromise) {
      await this._stoppingPromise;
    }
    if (this.isRunning()) {
      await this.stop('restarting');
    }

    const pythonExec = this.pythonPath || (this.pythonPath = findPython());
    const args = [
      this.scriptPath,
      '--port',
      normalizedPort,
      '--baud',
      String(normalizedBaud),
    ];

    const child = this.spawnImpl(pythonExec, args, {
      windowsHide: true,
      env: getSpawnEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.childProcess = child;
    this._running = true;
    this._port = normalizedPort;
    this._baud = normalizedBaud;
    this._stopReason = null;

    this._parser = createLineStreamParser({
      onLine: (line) => {
        const parsed = parseTelemetryLine(line);
        this.emit('data', {
          text: line,
          line,
          kind: parsed.kind,
          channels: parsed.channels,
          timestamp: Date.now(),
        });
      },
    });

    if (child.stdout) {
      child.stdout.on('data', (chunk) => {
        if (this.childProcess !== child) return;
        this._parser.push(chunk);
      });
    }

    if (child.stderr) {
      child.stderr.on('data', (chunk) => {
        if (this.childProcess !== child) return;
        const msg = Buffer.isBuffer(chunk) ? chunk.toString('utf8').trim() : String(chunk).trim();
        if (msg) {
          this.emit('error', new Error(msg));
        }
      });
    }

    child.on('error', (err) => {
      if (this.childProcess !== child) return;
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
    });

    child.on('close', (code) => {
      if (this.childProcess !== child) return;
      this._parser?.flush();
      const lastBaud = this._baud;
      const reason = this._stopReason || (code && code !== 0 ? 'error-exit' : 'closed');
      this.childProcess = null;
      this._running = false;
      this._port = '';
      this._stopReason = null;
      this.emit('status', {
        running: false,
        port: '',
        baud: lastBaud,
        reason,
      });
    });

    this.emit('status', {
      running: true,
      port: normalizedPort,
      baud: normalizedBaud,
    });

    return this.getStatus();
  }

  send(text, { lineEnding = '\r\n' } = {}) {
    if (!this.isRunning() || !this.childProcess?.stdin) {
      throw new Error('串口监视器未运行，无法发送数据');
    }
    if (this.childProcess.stdin.writableEnded || this.childProcess.stdin.destroyed) {
      throw new Error('串口监视器输入流已关闭');
    }
    const payload = `${String(text ?? '')}${String(lineEnding ?? '')}`;
    this.childProcess.stdin.write(payload, 'utf8');
    return true;
  }

  async stop(reason = 'stopped') {
    if (this._stoppingPromise) {
      return this._stoppingPromise;
    }
    if (!this.childProcess) {
      this._running = false;
      this._port = '';
      return this.getStatus();
    }

    const child = this.childProcess;
    this._stopReason = reason;

    this._stoppingPromise = new Promise((resolve) => {
      let settled = false;
      let graceTimer = null;
      let hardTimer = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (graceTimer) clearTimeout(graceTimer);
        if (hardTimer) clearTimeout(hardTimer);
        child.removeListener('close', onClose);
        this._stoppingPromise = null;
        resolve(this.getStatus());
      };

      const onClose = () => {
        finish();
      };

      child.once('close', onClose);

      try {
        if (child.stdin && !child.stdin.writableEnded && !child.stdin.destroyed) {
          child.stdin.end();
        }
      } catch {
        // ignore already closed stdin
      }

      graceTimer = setTimeout(() => {
        if (settled) return;
        try {
          if (typeof child.kill === 'function') {
            child.kill('SIGTERM');
          }
        } catch {
          // ignore
        }
        try {
          this.killImpl(child);
        } catch {
          // ignore
        }
      }, this.stopGraceMs);

      hardTimer = setTimeout(() => {
        if (settled) return;
        if (this.childProcess === child) {
          this.childProcess = null;
          this._running = false;
          this._port = '';
          this._stopReason = null;
          this.emit('status', {
            running: false,
            port: '',
            baud: this._baud,
            reason: `${reason}-timeout`,
          });
        }
        finish();
      }, this.stopHardTimeoutMs);
    });

    return this._stoppingPromise;
  }
}
