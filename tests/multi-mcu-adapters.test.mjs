import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findBinary } from '../src/main/flasher/base-flasher.js';
import { buildEspArgs, parseEspProgress } from '../src/main/flasher/esp-flasher.js';
import { buildWchArgs, parseWchProgress } from '../src/main/flasher/wch-flasher.js';
import { buildAvrArgs, parseAvrProgress } from '../src/main/flasher/avr-flasher.js';

test('buildEspArgs: 构造 esptool v5 write-flash 参数与默认复位策略', () => {
  const args = buildEspArgs({
    chip: 'esp32s3',
    port: 'COM4',
    baud: 921600,
    address: '0x10000',
    filePath: 'D:\\fw\\app.bin',
  });
  assert.deepEqual(args, [
    '-m', 'esptool',
    '--chip', 'esp32s3',
    '--port', 'COM4',
    '--baud', '921600',
    '--before', 'default-reset',
    '--after', 'hard-reset',
    'write-flash', '0x10000', 'D:\\fw\\app.bin',
  ]);
});

test('parseEspProgress: 仅匹配 Writing at 行并映射进度', () => {
  assert.deepEqual(parseEspProgress('Writing at 0x00010000... (50 %)'), {
    rawPercent: 50,
    mapped: 60,
  });
  assert.equal(parseEspProgress('Connecting........'), null);
});

test('buildWchArgs: USB 模式与串口波特率映射', () => {
  assert.deepEqual(
    buildWchArgs({ transport: 'usb', filePath: 'D:\\fw\\ch32.hex' }),
    ['-u', 'flash', 'D:\\fw\\ch32.hex']
  );
  assert.deepEqual(
    buildWchArgs({
      transport: 'serial',
      port: 'COM6',
      baud: '1000000',
      noVerify: true,
      filePath: 'D:\\fw\\ch32.bin',
    }),
    ['-s', '-p', 'COM6', '-b', 'Baud1m', 'flash', '--no-verify', 'D:\\fw\\ch32.bin']
  );
});

test('parseWchProgress: 识别擦除与写入阶段', () => {
  assert.deepEqual(parseWchProgress('Erasing code flash...'), {
    percent: 25,
    detail: '擦除 Flash',
  });
  assert.deepEqual(parseWchProgress('Writing 40%'), {
    percent: 48,
    detail: '写入中: 40%',
  });
});

test('buildAvrArgs: 串口编程器带 -P/-b，USBasp 不带 -P', () => {
  assert.deepEqual(
    buildAvrArgs({
      part: 'm328p',
      programmer: 'arduino',
      port: 'COM5',
      baud: 115200,
      filePath: 'D:\\fw\\blink.hex',
    }),
    ['-p', 'm328p', '-c', 'arduino', '-P', 'COM5', '-b', '115200', '-U', 'flash:w:D:\\fw\\blink.hex:a']
  );
  assert.deepEqual(
    buildAvrArgs({
      part: 'm328p',
      programmer: 'usbasp',
      port: 'COM5',
      baud: 115200,
      filePath: 'D:\\fw\\blink.hex',
    }),
    ['-p', 'm328p', '-c', 'usbasp', '-U', 'flash:w:D:\\fw\\blink.hex:a']
  );
});

test('parseAvrProgress: 区分 Writing 与 Reading 校验阶段', () => {
  assert.deepEqual(
    parseAvrProgress('Writing | ################################################## | 100% 0.85s'),
    { phase: 'write', rawPercent: 100, mapped: 75 }
  );
  assert.deepEqual(
    parseAvrProgress('Reading | #########################                          | 50% 0.21s'),
    { phase: 'verify', rawPercent: 50, mapped: 87 }
  );
});

test('findBinary: 自动解析随工程下载的 wchisp 与 avrdude 二进制', () => {
  const wchPath = findBinary('FLASHER_WCHISP', 'tools/bin/wchisp/wchisp.exe', 'wchisp');
  const avrPath = findBinary('FLASHER_AVRDUDE', 'tools/bin/avrdude/avrdude.exe', 'avrdude');
  assert.equal(fs.existsSync(wchPath), true);
  assert.equal(fs.existsSync(avrPath), true);
});
