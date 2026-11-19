import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

// 旧版硬编码路径：仅作为所有自动探测均失败后的最后兜底候选
const LEGACY_PYTHON_PATH = 'D:\\Python312\\python.exe';
// 真正能烧录的解释器必须同时具备这三个模块；只「能跑」的解释器（如 PATH 上的 msys python）不够
const REQUIRED_MODULES = 'import stcgal, pyocd, stm32loader';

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

function hasFlashModules(cmd) {
  try {
    execFileSync(cmd, ['-c', REQUIRED_MODULES], {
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
 * 运行时解析一个「装好烧录依赖」的 Python 解释器。
 * 顺序：FLASHER_PYTHON 显式覆盖 -> Windows `py -3` -> PATH 上 python/python3 -> 旧硬编码路径。
 * 每个候选先验证能运行，再验证同时装有 stcgal/pyocd/stm32loader；优先返回第一个全齐的。
 * 若没有任何解释器装齐依赖，退回第一个「能跑」的解释器并明确告警（便于用户 pip install 或设 FLASHER_PYTHON）。
 * @returns {string} 可直接传给 spawn() 的解释器路径或命令名
 */
export function findPython() {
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

  // 2. 组装候选列表（按优先级）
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

  // 3. 先找装齐依赖的；同时记下第一个「能跑」的作为兜底
  let firstRunnable = null;
  for (const cmd of candidates) {
    if (!canRun(cmd)) continue;
    if (!firstRunnable) firstRunnable = cmd;
    if (hasFlashModules(cmd)) return cmd;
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
   * 子类必须实现
   */
  async flash(params) {
    throw new Error('flash() 方法必须在具体适配器中实现');
  }
}
