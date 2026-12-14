import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildEspArgs, parseEspProgress } from '../src/main/flasher/esp-flasher.js';
import { buildWchArgs, parseWchProgress, WCH_ISP_SCRIPT } from '../src/main/flasher/wch-flasher.js';
import { buildAvrArgs, parseAvrProgress, AVR_STK500_SCRIPT } from '../src/main/flasher/avr-flasher.js';
import { buildIspArgs, STM32_ISP_SCRIPT } from '../src/main/flasher/stm32-isp-flasher.js';

test('清洁室自研 Python 引擎脚本均存在', () => {
  assert.equal(fs.existsSync(STM32_ISP_SCRIPT), true);
  assert.equal(fs.existsSync(WCH_ISP_SCRIPT), true);
  assert.equal(fs.existsSync(AVR_STK500_SCRIPT), true);
});

test('buildIspArgs: 构造内置 STM32 AN3155 参数', () => {
  const args = buildIspArgs({
    port: 'COM3',
    baud: 115200,
    filePath: 'D:\\fw\\app.bin',
    baseAddress: '0x08000000',
  });
  assert.deepEqual(args, [
    STM32_ISP_SCRIPT,
    '-p', 'COM3',
    '-b', '115200',
    '-e', '-v',
    '-a', '0x08000000',
    'D:\\fw\\app.bin',
  ]);
});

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

test('buildWchArgs: USB 模式与串口波特率映射 (内置 wch_isp.py)', () => {
  assert.deepEqual(
    buildWchArgs({ transport: 'usb', filePath: 'D:\\fw\\ch32.hex' }),
    [WCH_ISP_SCRIPT, '-u', 'flash', 'D:\\fw\\ch32.hex']
  );
  assert.deepEqual(
    buildWchArgs({
      transport: 'serial',
      port: 'COM6',
      baud: '1000000',
      noVerify: true,
      filePath: 'D:\\fw\\ch32.bin',
    }),
    [WCH_ISP_SCRIPT, '-s', '-p', 'COM6', '-b', 'Baud1m', 'flash', '--no-verify', 'D:\\fw\\ch32.bin']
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

test('buildAvrArgs: 串口编程器带 -P/-b，USBasp 不带 -P (内置 avr_stk500.py)', () => {
  assert.deepEqual(
    buildAvrArgs({
      part: 'm328p',
      programmer: 'arduino',
      port: 'COM5',
      baud: 115200,
      filePath: 'D:\\fw\\blink.hex',
    }),
    [AVR_STK500_SCRIPT, '-p', 'm328p', '-c', 'arduino', '-P', 'COM5', '-b', '115200', 'D:\\fw\\blink.hex']
  );
  assert.deepEqual(
    buildAvrArgs({
      part: 'm328p',
      programmer: 'usbasp',
      port: 'COM5',
      baud: 115200,
      filePath: 'D:\\fw\\blink.hex',
    }),
    [AVR_STK500_SCRIPT, '-p', 'm328p', '-c', 'usbasp', 'D:\\fw\\blink.hex']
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
