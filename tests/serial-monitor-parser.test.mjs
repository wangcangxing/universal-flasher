import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBytesAsHex,
  createLineStreamParser,
  parseTelemetryLine,
} from '../src/main/serial-monitor-parser.js';

test('formatBytesAsHex: 格式化 Buffer 与空输入', () => {
  assert.equal(formatBytesAsHex(Buffer.from([0x48, 0x65, 0x0a, 0xff])), '48 65 0A FF');
  assert.equal(formatBytesAsHex(Buffer.alloc(0)), '');
});

test('createLineStreamParser: 跨分片缓冲 \\r\\n 并支持 flush', () => {
  const lines = [];
  const parser = createLineStreamParser({ onLine: (l) => lines.push(l) });
  parser.push(Buffer.from('12.5, 3.3'));
  assert.deepEqual(lines, []);
  parser.push(Buffer.from('\r\n{"temp": 25.4}\npartial'));
  assert.deepEqual(lines, ['12.5, 3.3', '{"temp": 25.4}']);
  parser.flush();
  assert.deepEqual(lines, ['12.5, 3.3', '{"temp": 25.4}', 'partial']);
});

test('parseTelemetryLine: 提取 CSV/FireWater 与 JSON 遥测并透传普通日志', () => {
  assert.deepEqual(parseTelemetryLine('12.5, 3.3, -1'), {
    kind: 'csv',
    raw: '12.5, 3.3, -1',
    channels: { ch0: 12.5, ch1: 3.3, ch2: -1 },
  });

  assert.deepEqual(parseTelemetryLine('CH:12.5,3.3'), {
    kind: 'csv',
    raw: 'CH:12.5,3.3',
    channels: { ch0: 12.5, ch1: 3.3 },
  });

  assert.deepEqual(parseTelemetryLine('{"temp": 25.4, "v": 3.3, "msg": "ok"}'), {
    kind: 'json',
    raw: '{"temp": 25.4, "v": 3.3, "msg": "ok"}',
    channels: { temp: 25.4, v: 3.3 },
  });

  assert.deepEqual(parseTelemetryLine('[BOOT] System ready on COM3'), {
    kind: 'log',
    raw: '[BOOT] System ready on COM3',
    channels: null,
  });
});
