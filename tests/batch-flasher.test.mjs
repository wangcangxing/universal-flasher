import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { computeFileSha256, runBatchRecipe } from '../src/main/flasher/batch-flasher.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, '..', 'src', 'cli', 'flasher-cli.js');

test('computeFileSha256: 正确计算文件摘要并在文件缺失时抛错', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uf-batch-'));
  try {
    const fwPath = path.join(tmpDir, 'fw.bin');
    fs.writeFileSync(fwPath, 'hello-firmware', 'utf8');
    const digest = computeFileSha256(fwPath);
    assert.equal(digest.length, 64);
    assert.equal(digest, computeFileSha256(fwPath));
    assert.throws(() => computeFileSha256(path.join(tmpDir, 'missing.bin')), /不存在/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runBatchRecipe: dryRun 多步预演与 SHA-256 校验通过', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uf-batch-'));
  try {
    const fw1 = path.join(tmpDir, 'boot.bin');
    const fw2 = path.join(tmpDir, 'app.bin');
    fs.writeFileSync(fw1, 'bootloader-bytes');
    fs.writeFileSync(fw2, 'application-bytes');

    const progressEvents = [];
    const summary = await runBatchRecipe(
      {
        name: 'dual-image',
        steps: [
          { label: 'Bootloader', mode: 'stm32-swd', target: 'stm32f103rc', filePath: fw1, expectedSha256: computeFileSha256(fw1).toUpperCase() },
          { label: 'ESP App', mode: 'esp', port: 'COM4', target: 'esp32s3', address: '0x10000', filePath: fw2, expectedSha256: computeFileSha256(fw2) },
        ],
      },
      { dryRun: true, onProgress: (p) => progressEvents.push(p) }
    );

    assert.equal(summary.ok, true);
    assert.equal(summary.dryRun, true);
    assert.equal(summary.completedSteps, 2);
    assert.equal(summary.results[0].command.args.includes('flash'), true);
    assert.equal(summary.results[1].command.args.includes('write-flash'), true);
    assert.equal(progressEvents.at(-1).percent, 100);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runBatchRecipe: SHA-256 不匹配时按 stopOnError 控制中断或继续', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uf-batch-'));
  try {
    const fw1 = path.join(tmpDir, 'a.bin');
    const fw2 = path.join(tmpDir, 'b.bin');
    fs.writeFileSync(fw1, 'aaa');
    fs.writeFileSync(fw2, 'bbb');

    const stopSummary = await runBatchRecipe(
      {
        name: 'stop-on-err',
        stopOnError: true,
        steps: [
          { label: 'Bad', mode: 'stm32-swd', filePath: fw1, expectedSha256: '0'.repeat(64) },
          { label: 'Good', mode: 'stm32-swd', filePath: fw2, expectedSha256: computeFileSha256(fw2) },
        ],
      },
      { dryRun: true }
    );
    assert.equal(stopSummary.ok, false);
    assert.equal(stopSummary.completedSteps, 1);
    assert.match(stopSummary.results[0].error, /SHA-256 校验失败/);

    const contSummary = await runBatchRecipe(
      {
        name: 'continue-on-err',
        stopOnError: false,
        steps: [
          { label: 'Bad', mode: 'stm32-swd', filePath: fw1, expectedSha256: '0'.repeat(64) },
          { label: 'Good', mode: 'stm32-swd', filePath: fw2, expectedSha256: computeFileSha256(fw2) },
        ],
      },
      { dryRun: true }
    );
    assert.equal(contSummary.ok, false);
    assert.equal(contSummary.completedSteps, 2);
    assert.equal(contSummary.results[0].ok, false);
    assert.equal(contSummary.results[1].ok, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI batch --recipe <path> --dry-run --json 端到端预演', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uf-batch-cli-'));
  try {
    const fw = path.join(tmpDir, 'fw.hex');
    fs.writeFileSync(fw, ':00000001FF\n');
    const recipePath = path.join(tmpDir, 'recipe.json');
    fs.writeFileSync(
      recipePath,
      JSON.stringify({
        name: 'cli-batch',
        steps: [{ label: 'STC', mode: 'c51', port: 'COM3', target: 'stc15', filePath: fw, expectedSha256: computeFileSha256(fw) }],
      })
    );
    const out = execFileSync(process.execPath, [CLI_PATH, 'batch', '--recipe', recipePath, '--dry-run', '--json'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.dryRun, true);
    assert.equal(parsed.results.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
