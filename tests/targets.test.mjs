// 核对：UI（app.js 的 stm32-swd 目标列表）里出现的每个目标名，
// 都必须真实存在于当前 pyOCD 0.46.1 的 TARGET 注册表中。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_JS = path.resolve(__dirname, '../src/renderer/js/app.js');
const PYTHON = process.env.FLASHER_PYTHON || 'D:\\Python312\\python.exe';

// 从 app.js 的 stm32-swd 配置块中提取所有 value: '...' 目标名。
function readSwdTargetsFromApp() {
  const src = fs.readFileSync(APP_JS, 'utf8');
  const blockMatch = src.match(/['"]stm32-swd['"]\s*:\s*\{([\s\S]*?)\n\s*\},/);
  assert.ok(blockMatch, '找不到 app.js 中的 stm32-swd 配置块');
  const familiesMatch = blockMatch[1].match(/families\s*:\s*\[([\s\S]*?)\]/);
  assert.ok(familiesMatch, '找不到 stm32-swd 的 families 数组');
  const values = [...familiesMatch[1].matchAll(/value\s*:\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
  assert.ok(values.length > 0, 'stm32-swd families 中没有解析到任何 value');
  return values;
}

function pyocdTargetNames(pythonExe) {
  const code = 'from pyocd.target import TARGET; print("\\n".join(sorted(str(k) for k in TARGET)))';
  const out = execFileSync(pythonExe, ['-c', code], {
    encoding: 'utf8',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    windowsHide: true,
  });
  return new Set(out.split(/\r?\n/).map(s => s.trim()).filter(Boolean));
}

test('pyocd TARGET registry contains every SWD target exposed in the UI', { skip: !fs.existsSync(PYTHON) && `python not found: ${PYTHON}` }, () => {
  const uiTargets = readSwdTargetsFromApp();
  const available = pyocdTargetNames(PYTHON);
  const missing = uiTargets.filter(t => !available.has(t));
  assert.deepEqual(
    missing,
    [],
    `以下 UI 目标在 pyOCD TARGET 中不存在: ${missing.join(', ')}`
  );
  // 明确断言这些目标确实存在（防止列表为空时误通过）。
  for (const t of uiTargets) {
    assert.ok(available.has(t), `目标 ${t} 应存在于 pyOCD TARGET`);
  }
});
