// 纯逻辑测试：stcgal 命令行参数构造（参照 PZ-ISP / STC-ISP 官方能力：握手波特率 / IRC / EEPROM）。
// 不依赖外部模块、不触碰硬件、不运行 stcgal。
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStcArgs } from '../src/main/flasher/stc-flasher.js';

const FW = 'C:\\fw\\app.hex';
const EEPROM = 'C:\\fw\\eeprom.bin';

test('buildStcArgs: 基础参数含 -m/-P/-p/-b 与固件路径（两阶段握手由 stcgal 内部完成）', () => {
  const args = buildStcArgs({ port: 'COM3', baud: 115200, protocol: 'auto', filePath: FW });
  assert.deepEqual(args, ['-m', 'stcgal', '-P', 'auto', '-p', 'COM3', '-b', '115200', FW]);
});

test('buildStcArgs: handshake 透传为 -l（握手波特率，stcgal 默认 2400）', () => {
  const args = buildStcArgs({ port: 'COM3', filePath: FW, handshake: 1200 });
  assert.ok(args.includes('-l'));
  assert.equal(args[args.indexOf('-l') + 1], '1200');
});

test('buildStcArgs: trim 透传为 -t，单位按源码为 MHz（如 11.0592）', () => {
  const args = buildStcArgs({ port: 'COM3', filePath: FW, trim: 11.0592 });
  assert.ok(args.includes('-t'));
  assert.equal(args[args.indexOf('-t') + 1], '11.0592');
});

test('buildStcArgs: eepromFile 作为第二个位置参数（stcgal code+eeprom 双镜像）', () => {
  const args = buildStcArgs({ port: 'COM3', filePath: FW, eepromFile: EEPROM });
  assert.equal(args[args.length - 2], FW, '固件应为倒数第二个位置参数');
  assert.equal(args[args.length - 1], EEPROM, 'EEPROM 应为最后一个位置参数');
});

test('buildStcArgs: 全参数组合顺序稳定，便于回归', () => {
  const args = buildStcArgs({
    port: 'COM5', baud: 57600, protocol: 'stc15', filePath: FW,
    handshake: 2400, trim: 22.1184, eepromFile: EEPROM,
  });
  assert.deepEqual(args, [
    '-m', 'stcgal', '-P', 'stc15', '-p', 'COM5', '-b', '57600',
    '-l', '2400', '-t', '22.1184', FW, EEPROM,
  ]);
});

test('buildStcArgs: 未提供的可选参数不出现在命令行', () => {
  const args = buildStcArgs({ port: 'COM3', filePath: FW });
  assert.ok(!args.includes('-l'), '无 handshake 不应有 -l');
  assert.ok(!args.includes('-t'), '无 trim 不应有 -t');
  assert.equal(args.length, 9, '仅 4 组基础参数(-m/-P/-p/-b 各 2 项) + 1 个固件路径');
});
