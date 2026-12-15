import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { diffFirmwareBuffers, diffFirmwareFiles } from '../src/main/flasher/bin-diff.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, '..', 'src', 'cli', 'flasher-cli.js');

test('diffFirmwareBuffers: 相同缓冲区返回 zero diff 与 100% 节省率', () => {
  const buf = Buffer.alloc(2048, 0xaa);
  const res = diffFirmwareBuffers(buf, Buffer.from(buf), { pageSize: 1024 });
  assert.equal(res.identical, true);
  assert.equal(res.changedBytes, 0);
  assert.deepEqual(res.dirtyPages, []);
  assert.equal(res.totalPages, 2);
  assert.equal(res.flashSaveRatio, 1);
});

test('diffFirmwareBuffers: 单页修改与不等长缓冲区处理', () => {
  const oldBuf = Buffer.alloc(4096, 0x00);
  const newBuf = Buffer.alloc(4096, 0x00);
  newBuf[1500] = 0xff;
  newBuf[1501] = 0xee;

  const res = diffFirmwareBuffers(oldBuf, newBuf, { pageSize: 1024 });
  assert.equal(res.identical, false);
  assert.equal(res.changedBytes, 2);
  assert.deepEqual(res.dirtyPages, [1]);
  assert.equal(res.totalPages, 4);
  assert.equal(res.flashSaveRatio, 0.75);

  const longer = Buffer.alloc(4500, 0x00);
  const lenRes = diffFirmwareBuffers(oldBuf, longer, { pageSize: 1024 });
  assert.equal(lenRes.changedBytes, 404);
  assert.deepEqual(lenRes.dirtyPages, [4]);
  assert.equal(lenRes.totalPages, 5);
});

test('diffFirmwareFiles 与 CLI diff --json 端到端对比', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uf-diff-'));
  try {
    const f1 = path.join(tmpDir, 'old.bin');
    const f2 = path.join(tmpDir, 'new.bin');
    const b1 = Buffer.alloc(2048, 0x11);
    const b2 = Buffer.alloc(2048, 0x11);
    b2[10] = 0x22;
    fs.writeFileSync(f1, b1);
    fs.writeFileSync(f2, b2);

    const direct = diffFirmwareFiles(f1, f2, { pageSize: 1024 });
    assert.deepEqual(direct.dirtyPages, [0]);

    const out = execFileSync(process.execPath, [CLI_PATH, 'diff', f1, f2, '--page-size', '1024', '--json'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.changedBytes, 1);
    assert.deepEqual(parsed.dirtyPages, [0]);
    assert.equal(parsed.flashSaveRatio, 0.5);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
