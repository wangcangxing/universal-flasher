import { EventEmitter } from 'node:events';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
export const ENGINES_DIR = path.join(__dirname, '..', 'engines');
export const BUNDLED_PYTHON_PATH = path.join(PROJECT_ROOT, 'runtime', 'python', 'python.exe');

// 旧版硬编码路径：仅作为所有自动探测均失败后的最后兜底候选
const LEGACY_PYTHON_PATH = 'D:\\Python312\\python.exe';
// 核心运行依赖：stcgal(MIT), pyocd(Apache-2.0), pyserial/intelhex(BSD), esptool(外部可选)
const REQUIRED_MODULES = 'import stcgal, pyocd, serial, intelhex, esptool';
const CORE_MODULES = 'import stcgal, pyocd, serial, intelhex';

function canRun(cmd) {
  try {
    execFileSync(cmd, ['-c', 'pass'], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 5000,
    });
    return true;
  } catch {
    return false;
  }
}

function hasFlashModules(cmd, modules = REQUIRED_MODULES) {
  try {
    execFileSync(cmd, ['-c', modules], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 10000,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * 解析随工程附带或系统 PATH 上的独立二进制工具（如 wchisp / avrdude）。
 * 顺序：环境变量覆盖 -> 项目 tools/bin/<relPath> -> 系统 PATH 命令名。
 * @param {string} envVar 覆盖环境变量名
 * @param {string} bundledRelPath 相对于工程根目录的路径
 * @param {string} fallbackCmd PATH 上的命令名
 * @returns {string}
 */
export function findBinary(envVar, bundledRelPath, fallbackCmd) {
  const override = envVar && process.env[envVar];
  if (override && fs.existsSync(override)) {
    return override;
  }
  const bundled = path.join(PROJECT_ROOT, bundledRelPath);
  if (fs.existsSync(bundled)) {
    return bundled;
  }
  return fallbackCmd;
}

/**
 * 运行时解析一个「装好烧录依赖」的 Python 解释器。
 * 顺序：FLASHER_PYTHON 显式覆盖 -> 随包便携 Python (runtime/python/python.exe) -> Windows `py -3` -> PATH 上 python/python3 -> 旧硬编码路径。
 * 每个候选先验证能运行，再验证同时装有 stcgal/pyocd/pyserial/intelhex/esptool；优先返回第一个全齐的。
 * 若随包便携 Python 存在且可执行，优先锁定返回（缺模块仅告警，不静默越过回退系统 Python）。
 * @param {{ bundledPaths?: string[] }} [options]
 * @returns {string} 可直接传给 spawn() 的解释器路径或命令名
 */
export function findPython(options = {}) {
  // 1. 显式覆盖：用户明确指定，优先级最高（缺依赖时仅告警，不擅自否决）
  const override = process.env.FLASHER_PYTHON;
  if (override) {
    if (canRun(override)) {
      if (!hasFlashModules(override)) {
        console.warn(`[base-flasher] FLASHER_PYTHON 缺少烧录依赖模块 (${REQUIRED_MODULES}): ${override}`);
      }
      return override;
    }
    console.warn(`[base-flasher] FLASHER_PYTHON 不可用，已忽略: ${override}`);
  }

  // 2. 随包便携 Python (runtime/python/python.exe 与打包 EXE 同级 runtime/python/python.exe)
  const bundledCandidates = Array.from(
    new Set(
      Array.isArray(options?.bundledPaths)
        ? options.bundledPaths
        : [
            BUNDLED_PYTHON_PATH,
            path.join(path.dirname(process.execPath), 'runtime', 'python', 'python.exe'),
          ]
    )
  );
  for (const bundled of bundledCandidates) {
    if (!bundled || !fs.existsSync(bundled) || !canRun(bundled)) continue;
    if (!hasFlashModules(bundled, REQUIRED_MODULES)) {
      if (hasFlashModules(bundled, CORE_MODULES)) {
        console.warn(`[base-flasher] 便携 Python (${bundled}) 缺少 esptool，ESP32 烧录前请安装 esptool。`);
      } else {
        console.warn(`[base-flasher] 便携 Python (${bundled}) 缺少烧录依赖模块 (${REQUIRED_MODULES})。`);
      }
    }
    return bundled;
  }

  // 3. 组装系统候选列表（按优先级）
  const candidates = [];
  if (process.platform === 'win32') {
    try {
      const resolved = execFileSync(
        'py',
        ['-3', '-c', 'import sys; sys.stdout.write(sys.executable)'],
        {
          encoding: 'utf8',
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: 5000,
        }
      ).trim();
      if (resolved && fs.existsSync(resolved)) candidates.push(resolved);
    } catch {
      // 未安装 py 启动器，继续尝试 PATH
    }
  }
  candidates.push('python', 'python3', LEGACY_PYTHON_PATH);

  // 3. 先找装齐全部依赖的；其次找装齐核心三件套的；同时记下第一个「能跑」的作为兜底
  let firstRunnable = null;
  let coreRunnable = null;
  for (const cmd of candidates) {
    if (!canRun(cmd)) continue;
    if (!firstRunnable) firstRunnable = cmd;
    if (hasFlashModules(cmd, REQUIRED_MODULES)) return cmd;
    if (!coreRunnable && hasFlashModules(cmd, CORE_MODULES)) coreRunnable = cmd;
  }
  if (coreRunnable) {
    console.warn(`[base-flasher] Python (${coreRunnable}) 缺少 esptool，ESP32 烧录前请 pip install esptool。`);
    return coreRunnable;
  }

  if (firstRunnable) {
    console.warn(
      `[base-flasher] Python (${firstRunnable}) 缺少烧录依赖 ${REQUIRED_MODULES}，请先 pip install stcgal pyocd stm32loader 或设置 FLASHER_PYTHON。`
    );
    return firstRunnable;
  }

  // 4. 全都没有：回退旧路径并告警
  console.warn(`[base-flasher] 未找到任何可用 Python，回退到旧硬编码路径: ${LEGACY_PYTHON_PATH}`);
  return LEGACY_PYTHON_PATH;
}

/**
 * 生成烧录子进程共用的环境变量：强制 Python 以 UTF-8 输出且不缓冲，
 * 避免子进程默认 gbk 编码造成的中文乱码，并保证进度条实时到达。
 */
export function getSpawnEnv(overrides = {}) {
  return {
    ...process.env,
    PYTHONIOENCODING: 'utf-8',
    PYTHONUNBUFFERED: '1',
    ...overrides,
  };
}

/**
 * 终止子进程及其整棵进程树。Windows 下 python 可能派生子进程，
 * 单纯 child.kill() 只会杀掉外壳，故用 taskkill /T /F。
 */
export function killProcessTree(child) {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      return;
    } catch (err) {
      console.warn(`[base-flasher] taskkill 失败，尝试直接 kill: ${err.message}`);
    }
  }
  try {
    child.kill();
  } catch (err) {
    console.error('[base-flasher] Error killing flasher process:', err);
  }
}

export class BaseFlasher extends EventEmitter {
  constructor() {
    super();
    this.childProcess = null;
    // 运行时解析；仍可在实例上覆盖，例如 flasher.pythonPath = '...'
    this.pythonPath = findPython();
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
      // 终止整棵进程树（Windows 下用 taskkill /T /F）
      killProcessTree(this.childProcess);
      this.childProcess = null;
    }
    this.status('已中止');
    this.emit('cancelled');
  }

  /**
   * 共用子进程执行器（用于 probeInfo / erase 等非烧录命令，避免各适配器重复 spawn 逻辑）。
   * @param {string[]} args
   * @param {object} opts
   * @returns {Promise<{ success: boolean, cancelled?: boolean, output: string }>}
   */
  runCommand(args, {
    startStatus = '正在执行操作...',
    startLog = '',
    successStatus = '操作完成',
    successLog = '操作成功完成',
    errorPrefix = '命令执行失败',
    onLine = null,
  } = {}) {
    this.isCancelled = false;
    this.status(startStatus);
    this.progress(10, startStatus);
    if (startLog) this.log(startLog);

    return new Promise((resolve, reject) => {
      this.childProcess = spawn(this.pythonPath, args, {
        windowsHide: true,
        env: getSpawnEnv(),
      });

      let output = '';
      const handleData = (chunk) => {
        const text = chunk.toString('utf8');
        output += text;
        for (const rawLine of text.split(/\r?\n/)) {
          const trimmed = rawLine.trim();
          if (!trimmed) continue;
          if (onLine) onLine(trimmed);
          this.log(trimmed);
        }
      };

      this.childProcess.stdout.on('data', handleData);
      this.childProcess.stderr.on('data', handleData);

      this.childProcess.on('error', (err) => {
        if (this.isCancelled) return;
        this.log(`${errorPrefix}: ${err.message}`, 'error');
        this.status('操作出错');
        reject(err);
      });

      this.childProcess.on('close', (code) => {
        this.childProcess = null;
        if (this.isCancelled) {
          resolve({ success: false, cancelled: true, output });
          return;
        }
        if (code === 0) {
          this.progress(100, successStatus);
          this.status(successStatus);
          this.log(successLog, 'success');
          resolve({ success: true, output });
        } else {
          this.status('操作失败');
          const msg = `${errorPrefix} (退出码 ${code})`;
          this.log(msg, 'error');
          reject(new Error(msg));
        }
      });
    });
  }

  /**
   * 子类必须实现
   */
  async flash(params) {
    throw new Error('flash() 方法必须在具体适配器中实现');
  }

  async probeInfo(params) {
    throw new Error('probeInfo() 方法必须在具体适配器中实现');
  }

  async erase(params) {
    throw new Error('erase() 方法必须在具体适配器中实现');
  }
}
