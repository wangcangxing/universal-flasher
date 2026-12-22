import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { buildEspArgs, buildEspInfoArgs, buildEspEraseArgs, buildEspReadArgs, parseEspProgress } from '../src/main/flasher/esp-flasher.js';
import { buildWchArgs, buildWchInfoArgs, buildWchEraseArgs, parseWchProgress, WCH_ISP_SCRIPT } from '../src/main/flasher/wch-flasher.js';
import { buildAvrArgs, buildAvrInfoArgs, buildAvrEraseArgs, buildAvrReadArgs, parseAvrProgress, AVR_STK500_SCRIPT } from '../src/main/flasher/avr-flasher.js';
import { buildIspArgs, buildIspInfoArgs, buildIspEraseArgs, buildIspReadArgs, STM32_ISP_SCRIPT } from '../src/main/flasher/stm32-isp-flasher.js';
import { StcFlasher, buildStcInfoArgs, buildStcEraseArgs } from '../src/main/flasher/stc-flasher.js';
import { buildSwdInfoArgs, buildSwdEraseArgs, buildSwdReadArgs } from '../src/main/flasher/stm32-swd-flasher.js';
import { WchFlasher } from '../src/main/flasher/wch-flasher.js';
import { MODES_META, previewReadCommand, previewAuxCommand, runAuxAction } from '../src/main/flasher/flasher-registry.js';
import { findPython } from '../src/main/flasher/base-flasher.js';
import { parseSwdProbesOutput } from '../src/main/serial-scanner.js';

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

test('Info 与 Erase 参数构造覆盖全部 6 种适配器', () => {
  assert.deepEqual(buildStcInfoArgs({ port: 'COM3', protocol: 'stc15' }), ['-m', 'stcgal', '-P', 'stc15', '-p', 'COM3', '-b', '115200']);
  assert.deepEqual(buildStcEraseArgs({ port: 'COM3', protocol: 'stc15' }), ['-m', 'stcgal', '-e', '-P', 'stc15', '-p', 'COM3', '-b', '115200']);

  assert.deepEqual(buildSwdInfoArgs({ target: 'stm32f103rc' }), ['-m', 'pyocd', 'cmd', '-t', 'stm32f103rc', '-c', 'status']);
  assert.deepEqual(buildSwdEraseArgs({ target: 'stm32f103rc' }), ['-m', 'pyocd', 'erase', '--mass', '-t', 'stm32f103rc']);

  assert.deepEqual(buildIspInfoArgs({ port: 'COM3', baud: 115200 }), [STM32_ISP_SCRIPT, '-p', 'COM3', '-b', '115200', '--info']);
  assert.deepEqual(buildIspEraseArgs({ port: 'COM3', baud: 115200 }), [STM32_ISP_SCRIPT, '-p', 'COM3', '-b', '115200', '--erase-only']);

  assert.ok(buildEspInfoArgs({ port: 'COM4', chip: 'esp32' }).includes('flash-id'));
  assert.ok(buildEspEraseArgs({ port: 'COM4', chip: 'esp32' }).includes('erase-flash'));

  assert.deepEqual(buildWchInfoArgs({ transport: 'usb' }), [WCH_ISP_SCRIPT, '-u', 'info']);
  assert.deepEqual(buildWchEraseArgs({ transport: 'serial', port: 'COM6', baud: '1000000' }), [WCH_ISP_SCRIPT, '-s', '-p', 'COM6', '-b', 'Baud1m', 'erase']);

  assert.deepEqual(buildAvrInfoArgs({ port: 'COM5', part: 'm328p' }), [AVR_STK500_SCRIPT, '-p', 'm328p', '-c', 'arduino', '-P', 'COM5', '-b', '115200', '--info']);
  assert.deepEqual(buildAvrEraseArgs({ port: 'COM5', part: 'm328p' }), [AVR_STK500_SCRIPT, '-p', 'm328p', '-c', 'arduino', '-P', 'COM5', '-b', '115200', '--erase']);
});

test('parseSwdProbesOutput: 仅解析数字序号行，忽略告警与空探针提示', () => {
  const sample = [
    '0000834:W:Warning line  extra',
    '  0   CMSIS-DAP v2   1234567890ABCDEF   cortex_m',
    'No available debug probes',
  ].join('\n');
  assert.deepEqual(parseSwdProbesOutput(sample), [
    { id: '0', name: 'CMSIS-DAP v2', uid: '1234567890ABCDEF' },
  ]);
  assert.deepEqual(parseSwdProbesOutput('No available debug probes'), []);
});

test('安全与代码健壮性回归: app.js 无 innerHTML 插值且无残留 undefined 路径字段', () => {
  const appJs = fs.readFileSync(new URL('../src/renderer/js/app.js', import.meta.url), 'utf8');
  assert.equal(/item\.innerHTML\s*=/.test(appJs), false, 'runDoctorModal 不应通过 innerHTML 模板插值 tool 字段');
  const wchJs = fs.readFileSync(new URL('../src/main/flasher/wch-flasher.js', import.meta.url), 'utf8');
  const avrJs = fs.readFileSync(new URL('../src/main/flasher/avr-flasher.js', import.meta.url), 'utf8');
  assert.equal(wchJs.includes('this.wchispPath'), false);
  assert.equal(avrJs.includes('this.avrdudePath'), false);
});

test('Read 参数构造: 支持的 4 种模式与 stm32-swd Windows 路径引号规范化', () => {
  assert.deepEqual(
    buildSwdReadArgs({
      target: 'stm32f103rc',
      probeId: 'DAP001',
      address: '0x08000000',
      length: 65536,
      outFile: 'D:\\backup dir\\stm32 dump.bin',
    }),
    ['-m', 'pyocd', 'cmd', '-t', 'stm32f103rc', '-u', 'DAP001', '-c', 'savemem 0x08000000 65536 "D:/backup dir/stm32 dump.bin"']
  );

  assert.deepEqual(
    buildIspReadArgs({
      port: 'COM3',
      baud: 115200,
      address: '0x08000000',
      length: 4096,
      outFile: 'D:\\dump\\isp.bin',
    }),
    [STM32_ISP_SCRIPT, '-p', 'COM3', '-b', '115200', '-a', '0x08000000', '--read', 'D:\\dump\\isp.bin', '--length', '4096']
  );

  assert.deepEqual(
    buildEspReadArgs({
      chip: 'esp32s3',
      port: 'COM4',
      baud: 460800,
      address: '0x1000',
      length: 8192,
      outFile: 'D:\\dump\\esp.bin',
    }),
    ['-m', 'esptool', '--chip', 'esp32s3', '--port', 'COM4', '--baud', '460800', '--before', 'default-reset', '--after', 'hard-reset', 'read-flash', '0x1000', '8192', 'D:\\dump\\esp.bin']
  );

  assert.deepEqual(
    buildAvrReadArgs({
      part: 'm328p',
      programmer: 'arduino',
      port: 'COM5',
      baud: 115200,
      length: 32768,
      outFile: 'D:\\dump\\avr.bin',
    }),
    [AVR_STK500_SCRIPT, '-p', 'm328p', '-c', 'arduino', '-P', 'COM5', '-b', '115200', '--read', 'D:\\dump\\avr.bin', '--length', '32768']
  );
});

test('MODES_META capabilities 与 c51/wch readFlash 显式拒绝', async () => {
  const byMode = Object.fromEntries(MODES_META.map((m) => [m.mode, m.capabilities]));
  assert.deepEqual(byMode['c51'], { flash: true, info: true, erase: true, read: false });
  assert.deepEqual(byMode['wch'], { flash: true, info: true, erase: true, read: false });
  assert.deepEqual(byMode['stm32-swd'], { flash: true, info: true, erase: true, read: true });
  assert.deepEqual(byMode['stm32-isp'], { flash: true, info: true, erase: true, read: true });
  assert.deepEqual(byMode['esp'], { flash: true, info: true, erase: true, read: true });
  assert.deepEqual(byMode['avr'], { flash: true, info: true, erase: true, read: true });

  await assert.rejects(() => new StcFlasher().readFlash(), /不支持读取\/备份 Flash/);
  await assert.rejects(() => new WchFlasher().readFlash(), /不支持读取\/备份 Flash/);
});

test('previewReadCommand, previewAuxCommand 与 runAuxAction dryRun 覆盖全部 6 种模式', async () => {
  const configs = {
    'c51': { mode: 'c51', port: 'COM3', protocol: 'stc15' },
    'stm32-swd': { mode: 'stm32-swd', target: 'stm32f103rc', outFile: 'D:\\tmp\\swd.bin' },
    'stm32-isp': { mode: 'stm32-isp', port: 'COM3', outFile: 'D:\\tmp\\isp.bin' },
    'esp': { mode: 'esp', port: 'COM4', chip: 'esp32', outFile: 'D:\\tmp\\esp.bin' },
    'wch': { mode: 'wch', transport: 'usb' },
    'avr': { mode: 'avr', port: 'COM5', part: 'm328p', outFile: 'D:\\tmp\\avr.bin' },
  };

  for (const [mode, cfg] of Object.entries(configs)) {
    for (const action of ['info', 'erase']) {
      const preview = previewAuxCommand(action, cfg);
      assert.equal(preview.action, action);
      assert.equal(preview.mode, mode);
      assert.ok(preview.executable);
      assert.equal(Array.isArray(preview.args), true);

      const dry = await runAuxAction(action, { ...cfg, dryRun: true });
      assert.equal(dry.ok, true);
      assert.equal(dry.dryRun, true);
      assert.equal(dry.action, action);
      assert.equal(dry.mode, mode);
    }

    if (mode === 'c51' || mode === 'wch') {
      assert.throws(() => previewReadCommand(cfg), /不支持读取\/备份 Flash/);
      assert.throws(() => previewAuxCommand('read', cfg), /不支持读取\/备份 Flash/);
      await assert.rejects(() => runAuxAction('read', { ...cfg, dryRun: true }), /不支持读取\/备份 Flash/);
    } else {
      const readPrev = previewReadCommand(cfg);
      assert.ok(readPrev.executable);
      assert.equal(Array.isArray(readPrev.args), true);
      const auxPrev = previewAuxCommand('read', cfg);
      assert.equal(auxPrev.action, 'read');
      const dryRead = await runAuxAction('read', { ...cfg, dryRun: true });
      assert.equal(dryRead.ok, true);
      assert.equal(dryRead.dryRun, true);
      assert.equal(dryRead.action, 'read');
    }
  }
});

test('自研 Python 引擎 --help 包含 R3 新参数选项', () => {
  const python = findPython();

  const stm32Help = execFileSync(python, [STM32_ISP_SCRIPT, '--help'], { encoding: 'utf8', windowsHide: true });
  assert.match(stm32Help, /--info-only/);
  assert.match(stm32Help, /--erase-only/);
  assert.match(stm32Help, /--read/);
  assert.match(stm32Help, /--length/);

  const wchHelp = execFileSync(python, [WCH_ISP_SCRIPT, '--help'], { encoding: 'utf8', windowsHide: true });
  assert.match(wchHelp, /--sectors/);
  assert.match(wchHelp, /erase/);

  const avrHelp = execFileSync(python, [AVR_STK500_SCRIPT, '--help'], { encoding: 'utf8', windowsHide: true });
  assert.match(avrHelp, /--info-only/);
  assert.match(avrHelp, /--erase/);
  assert.match(avrHelp, /--read/);
  assert.match(avrHelp, /--length/);
});
