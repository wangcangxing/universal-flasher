import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FlashHistoryStore } from '../src/main/flasher/flash-history.js';

test('FlashHistoryStore: append、query 过滤、getStats 与 exportCsv', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uf-hist-'));
  try {
    const logPath = path.join(tmpDir, 'history.jsonl');
    const store = new FlashHistoryStore(logPath);

    assert.deepEqual(store.getStats(), {
      total: 0,
      successCount: 0,
      successRate: 0,
      avgDurationMs: 0,
    });

    store.append({ mode: 'esp', target: 'esp32s3', port: 'COM4', filePath: 'app.bin', sha256: 'abc', success: true, durationMs: 1200 });
    store.append({ mode: 'c51', target: 'stc15', port: 'COM3', filePath: 'led.hex', sha256: 'def', success: false, durationMs: 800, error: 'timeout, retry' });
    store.append({ mode: 'esp', target: 'esp32', port: 'COM4', filePath: 'boot.bin', sha256: 'ghi', success: true, durationMs: 1000 });

    const espOnly = store.query({ mode: 'esp', limit: 1 });
    assert.equal(espOnly.length, 1);
    assert.equal(espOnly[0].target, 'esp32');

    const stats = store.getStats();
    assert.equal(stats.total, 3);
    assert.equal(stats.successCount, 2);
    assert.equal(stats.successRate, 0.6667);
    assert.equal(stats.avgDurationMs, 1000);

    const csv = store.exportCsv();
    assert.match(csv, /^timestamp,mode,target,port,filePath,sha256,success,durationMs,error/m);
    assert.match(csv, /"timeout, retry"/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
