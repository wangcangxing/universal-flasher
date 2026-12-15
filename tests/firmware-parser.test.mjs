import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseIntelHex, inspectFirmwareFile } from '../src/main/flasher/firmware-parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, '..', 'src', 'cli', 'flasher-cli.js');

function makeHexRecord(byteCount, addr16, recordType, dataBytes = []) {
  const bytes = [byteCount, (addr16 >> 8) & 0xff, addr16 & 0xff, recordType, ...dataBytes];
  const sum = bytes.reduce((a, b) => (a + b) & 0xff, 0);
  const checksum = (-sum) & 0xff;
  return `:${[...bytes, checksum].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('')}`;
}

test('parseIntelHex: 解析标准 00/01 记录并计算地址范围与字节数', () => {
  const hex = [
    makeHexRecord(4, 0x0000, 0x00, [0x01, 0x02, 0x03, 0x04]),
    makeHexRecord(2, 0x0004, 0x00, [0xaa, 0xbb]),
    makeHexRecord(0, 0x0000, 0x01),
  ].join('\n');

  const parsed = parseIntelHex(hex);
  assert.equal(parsed.format, 'hex');
  assert.equal(parsed.recordCount, 3);
  assert.equal(parsed.totalBytes, 6);
  assert.equal(parsed.segmentCount, 1);
  assert.equal(parsed.minAddress, '0x00000000');
  assert.equal(parsed.maxAddress, '0x00000005');
});

test('parseIntelHex: 支持 04 扩展线性地址并拒绝错误校验和', () => {
  const hex32 = [
    makeHexRecord(2, 0x0000, 0x04, [0x08, 0x00]),
    makeHexRecord(4, 0x1000, 0x00, [0x10, 0x20, 0x30, 0x40]),
    makeHexRecord(0, 0x0000, 0x01),
  ].join('\n');

  const parsed = parseIntelHex(hex32);
  assert.equal(parsed.minAddress, '0x08001000');
  assert.equal(parsed.maxAddress, '0x08001003');
  assert.equal(parsed.totalBytes, 4);

  const badHex = ':040000000102030400\n:00000001FF\n';
  assert.throws(() => parseIntelHex(badHex), /校验和错误/);
});

test('inspectFirmwareFile 与 CLI inspect-firmware --json 覆盖 .bin 与 .hex', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uf-fw-'));
  try {
    const binPath = path.join(tmpDir, 'app.bin');
    fs.writeFileSync(binPath, Buffer.from([0xde, 0xad, 0xbe, 0xef]));
    const binReport = inspectFirmwareFile(binPath);
    assert.equal(binReport.format, 'bin');
    assert.equal(binReport.totalBytes, 4);
    assert.equal(binReport.minAddress, '0x00000000');
    assert.equal(binReport.maxAddress, '0x00000003');
    assert.equal(binReport.sha256.length, 64);

    const hexPath = path.join(tmpDir, 'app.hex');
    fs.writeFileSync(
      hexPath,
      [makeHexRecord(2, 0x0010, 0x00, [0x12, 0x34]), makeHexRecord(0, 0x0000, 0x01)].join('\n')
    );
    const cliOut = execFileSync(process.execPath, [CLI_PATH, 'inspect-firmware', hexPath, '--json'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    const cliJson = JSON.parse(cliOut);
    assert.equal(cliJson.format, 'hex');
    assert.equal(cliJson.totalBytes, 2);
    assert.equal(cliJson.minAddress, '0x00000010');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
