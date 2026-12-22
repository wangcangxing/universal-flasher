import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNDLED_PYTHON_PATH, findPython } from '../src/main/flasher/base-flasher.js';
import { patchPthContent } from '../tools/bundle-python.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('tools/make-icon.py --help 输出用法且可在临时目录生成 PNG 与多尺寸 ICO', () => {
  const python = findPython();
  const scriptPath = path.join(ROOT, 'tools', 'make-icon.py');

  const helpOut = execFileSync(python, [scriptPath, '--help'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.match(helpOut, /--out-dir/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uf-icon-test-'));
  try {
    execFileSync(python, [scriptPath, '--out-dir', tmpDir], {
      encoding: 'utf8',
      windowsHide: true,
    });

    const pngPath = path.join(tmpDir, 'icon.png');
    const icoPath = path.join(tmpDir, 'icon.ico');
    assert.equal(fs.existsSync(pngPath), true);
    assert.equal(fs.existsSync(icoPath), true);

    // 验证 PNG 魔数与 IHDR 尺寸 (512x512)
    const pngBuf = fs.readFileSync(pngPath);
    assert.equal(pngBuf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(pngBuf.readUInt32BE(16), 512);
    assert.equal(pngBuf.readUInt32BE(20), 512);

    // 验证 ICO 目录表包含全部 7 种标准尺寸
    const icoBuf = fs.readFileSync(icoPath);
    assert.equal(icoBuf.readUInt16LE(0), 0); // reserved
    assert.equal(icoBuf.readUInt16LE(2), 1); // type = ICO
    const count = icoBuf.readUInt16LE(4);
    assert.equal(count, 7);
    const sizes = [];
    for (let i = 0; i < count; i += 1) {
      const w = icoBuf[6 + i * 16] || 256;
      const h = icoBuf[6 + i * 16 + 1] || 256;
      assert.equal(w, h);
      sizes.push(w);
    }
    assert.deepEqual(sizes.sort((a, b) => a - b), [16, 24, 32, 48, 64, 128, 256]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('仓库 assets/icon.png 与 assets/icon.ico 已就绪', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'assets', 'icon.png')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'assets', 'icon.ico')), true);
});

test('findPython() 遵循 FLASHER_PYTHON > BUNDLED_PYTHON_PATH > 系统回退优先级', () => {
  assert.equal(BUNDLED_PYTHON_PATH, path.join(ROOT, 'runtime', 'python', 'python.exe'));

  const origEnv = process.env.FLASHER_PYTHON;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uf-py-precedence-'));
  try {
    delete process.env.FLASHER_PYTHON;
    const systemPython = findPython({ bundledPaths: [] });
    assert.ok(systemPython);

    // 创建临时独立 venv 作为模拟便携 Python（不触碰仓库 runtime/python）
    const venvDir = path.join(tmpDir, 'venv');
    execFileSync(systemPython, ['-m', 'venv', '--without-pip', venvDir], {
      windowsHide: true,
      stdio: 'ignore',
    });
    const bundledMock = process.platform === 'win32'
      ? path.join(venvDir, 'Scripts', 'python.exe')
      : path.join(venvDir, 'bin', 'python');
    assert.equal(fs.existsSync(bundledMock), true);

    // 1. 无 FLASHER_PYTHON 时，便携 Python 优先于系统 Python（即使缺烧录包也不被静默跳过）
    const pickedBundled = findPython({ bundledPaths: [bundledMock] });
    assert.equal(pickedBundled, bundledMock);

    // 2. 设置有效 FLASHER_PYTHON 时，优先级高于便携 Python
    process.env.FLASHER_PYTHON = systemPython;
    const pickedOverride = findPython({ bundledPaths: [bundledMock] });
    assert.equal(pickedOverride, systemPython);

    // 3. 无效 FLASHER_PYTHON 会被忽略并回落到便携 Python
    process.env.FLASHER_PYTHON = path.join(tmpDir, 'missing-python.exe');
    const pickedAfterInvalid = findPython({ bundledPaths: [bundledMock] });
    assert.equal(pickedAfterInvalid, bundledMock);
  } finally {
    if (origEnv === undefined) {
      delete process.env.FLASHER_PYTHON;
    } else {
      process.env.FLASHER_PYTHON = origEnv;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('tools/bundle-python.mjs 支持 --help、--dry-run 与离线 _pth 修补', () => {
  const scriptPath = path.join(ROOT, 'tools', 'bundle-python.mjs');
  const helpOut = execFileSync(process.execPath, [scriptPath, '--help'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.match(helpOut, /--dry-run/);
  assert.match(helpOut, /--from/);

  const dryTmp = path.join(os.tmpdir(), `uf-bundle-dry-${Date.now()}`);
  const dryOut = execFileSync(
    process.execPath,
    [scriptPath, '--dry-run', '--with-esptool', '--out', dryTmp],
    {
      encoding: 'utf8',
      windowsHide: true,
    }
  );
  assert.equal(fs.existsSync(dryTmp), false);
  const plan = JSON.parse(dryOut);
  assert.equal(plan.ok, true);
  assert.equal(plan.dryRun, true);
  assert.equal(plan.targetDir, dryTmp);
  assert.ok(plan.requiredPackages.includes('pyserial'));
  assert.ok(plan.requiredPackages.includes('stcgal'));
  assert.ok(plan.requiredPackages.includes('pyocd'));
  assert.equal(plan.withEsptool, true);
  assert.ok(plan.selectedPackages.includes('esptool'));
  assert.equal(plan.pthPatch.file, 'python312._pth');

  const defaultDry = JSON.parse(
    execFileSync(process.execPath, [scriptPath, '--dry-run'], {
      encoding: 'utf8',
      windowsHide: true,
    })
  );
  assert.equal(defaultDry.relativeTarget, 'runtime/python');

  const patched = patchPthContent('python312.zip\r\n.\r\n#import site\r\n');
  assert.match(patched, /^import site$/m);
  assert.doesNotMatch(patched, /#import site/);
});

test('CI/Release 工作流与 .gitignore / pack-exe.mjs / main.js 配置完整', () => {
  const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(gitignore, /^runtime\/$/m);
  assert.match(gitignore, /^执行报告-\*\.md$/m);

  const oldCiPath = path.join(ROOT, '.github', 'workflows', 'ci.yml');
  const newCiPath = path.join(ROOT, '.github', 'workflows', 'ci-release.yml');
  assert.equal(fs.existsSync(oldCiPath), false);
  assert.equal(fs.existsSync(newCiPath), true);

  const wf = fs.readFileSync(newCiPath, 'utf8');
  assert.match(wf, /runs-on:\s*windows-latest/);
  assert.match(wf, /actions\/setup-python@v5/);
  assert.match(wf, /python-version:\s*['"]?3\.12['"]?/);
  assert.match(wf, /\$LASTEXITCODE/);
  assert.match(wf, /npm test/);
  assert.match(wf, /startsWith\(github\.ref,\s*'refs\/tags\/v'\)/);
  assert.match(wf, /npm run pack:exe/);
  assert.match(wf, /SHA256SUMS\.txt/);
  assert.match(wf, /softprops\/action-gh-release@v2/);

  const packScript = fs.readFileSync(path.join(ROOT, 'tools', 'pack-exe.mjs'), 'utf8');
  assert.match(packScript, /assetsCopied/);
  assert.match(packScript, /bundledPython/);
  assert.match(packScript, /rcedit/);

  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.js'), 'utf8');
  assert.match(mainJs, /icon\.png/);
  assert.match(mainJs, /icon\.ico/);
});
