import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

import { findPython } from '../src/main/flasher/base-flasher.js';
import {
  SERIAL_MONITOR_SCRIPT,
  SerialMonitorManager,
} from '../src/main/serial-monitor.js';

function resolveTestPython() {
  const winPython = 'D:\\Python312\\python.exe';
  return fs.existsSync(winPython) ? winPython : findPython();
}

function createMockChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.pid = 424242;
  child.killCalls = [];
  child.kill = (signal) => {
    child.killCalls.push(signal);
    return true;
  };
  return child;
}

test('serial_monitor.py --version 输出版本并直接退出 0（不打开串口）', () => {
  const pythonBin = resolveTestPython();
  const stdout = execFileSync(pythonBin, [SERIAL_MONITOR_SCRIPT, '--version'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(stdout.trim(), 'serial_monitor 1.0.0-cleanroom');
});

test('serial_monitor.py 缺少 --port 时快速报错退出（不打开串口）', () => {
  const pythonBin = resolveTestPython();
  const res = spawnSync(pythonBin, [SERIAL_MONITOR_SCRIPT], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /--port is required/);
});

test('SerialMonitorManager 生命周期: start / send / 分片与遥测解析 / stop 等待 close', async () => {
  let spawnedCall = null;
  const mockChild = createMockChild();

  const manager = new SerialMonitorManager({
    pythonPath: 'mock-python',
    stopGraceMs: 400,
    stopHardTimeoutMs: 2000,
    killImpl: () => {},
    spawnImpl: (cmd, args, opts) => {
      spawnedCall = { cmd, args, opts };
      return mockChild;
    },
  });

  const statuses = [];
  const dataEvents = [];
  manager.on('status', (s) => statuses.push(s));
  manager.on('data', (d) => dataEvents.push(d));

  const startStatus = await manager.start({ port: 'COM99', baud: 9600 });
  assert.deepEqual(startStatus, { running: true, port: 'COM99', baud: 9600 });
  assert.equal(manager.isRunning(), true);
  assert.equal(spawnedCall.cmd, 'mock-python');
  assert.deepEqual(spawnedCall.args, [
    SERIAL_MONITOR_SCRIPT,
    '--port',
    'COM99',
    '--baud',
    '9600',
  ]);
  assert.equal(spawnedCall.opts.env.PYTHONIOENCODING, 'utf-8');
  assert.equal(spawnedCall.opts.env.PYTHONUNBUFFERED, '1');

  // 发送 TX 数据
  let txCaptured = '';
  mockChild.stdin.setEncoding('utf8');
  mockChild.stdin.on('data', (chunk) => {
    txCaptured += chunk;
  });
  assert.equal(manager.send('AT+RST'), true);
  assert.equal(manager.send('PING', { lineEnding: '\n' }), true);
  await delay(10);
  assert.equal(txCaptured, 'AT+RST\r\nPING\n');

  // 推送跨分片 stdout 数据（普通日志 + CSV 遥测 + JSON 遥测）
  mockChild.stdout.write(Buffer.from('[BOOT] Re'));
  assert.equal(dataEvents.length, 0);
  mockChild.stdout.write(Buffer.from('ady\r\n12.5, 3.3\r\n{"temp": 25.4}\n'));
  await delay(10);

  assert.equal(dataEvents.length, 3);
  assert.equal(dataEvents[0].line, '[BOOT] Ready');
  assert.equal(dataEvents[0].text, '[BOOT] Ready');
  assert.equal(dataEvents[0].kind, 'log');
  assert.equal(dataEvents[0].channels, null);
  assert.equal(typeof dataEvents[0].timestamp, 'number');

  assert.equal(dataEvents[1].kind, 'csv');
  assert.deepEqual(dataEvents[1].channels, { ch0: 12.5, ch1: 3.3 });

  assert.equal(dataEvents[2].kind, 'json');
  assert.deepEqual(dataEvents[2].channels, { temp: 25.4 });

  // stop() 必须等待 child 的 close 事件后才 resolve
  let stopResolved = false;
  const stopPromise = manager.stop('released-for-flash').then((res) => {
    stopResolved = true;
    return res;
  });

  await delay(50);
  assert.equal(mockChild.stdin.writableEnded, true);
  assert.equal(stopResolved, false);

  mockChild.emit('close', 0);
  const finalStatus = await stopPromise;
  assert.equal(stopResolved, true);
  assert.equal(manager.isRunning(), false);
  assert.deepEqual(finalStatus, { running: false, port: '', baud: 9600 });

  assert.deepEqual(statuses, [
    { running: true, port: 'COM99', baud: 9600 },
    { running: false, port: '', baud: 9600, reason: 'released-for-flash' },
  ]);
});

test('SerialMonitorManager stop() 超时兜底触发 killImpl 与 child.kill', async () => {
  const mockChild = createMockChild();
  let killedChild = null;

  const manager = new SerialMonitorManager({
    pythonPath: 'mock-python',
    stopGraceMs: 25,
    stopHardTimeoutMs: 1000,
    killImpl: (c) => {
      killedChild = c;
    },
    spawnImpl: () => mockChild,
  });

  await manager.start({ port: 'COM77', baud: 115200 });

  let resolved = false;
  const stopPromise = manager.stop().then(() => {
    resolved = true;
  });

  await delay(60);
  assert.equal(resolved, false);
  assert.deepEqual(mockChild.killCalls, ['SIGTERM']);
  assert.equal(killedChild, mockChild);

  mockChild.emit('close', 1);
  await stopPromise;
  assert.equal(resolved, true);
  assert.equal(manager.isRunning(), false);
});

test('SerialMonitorManager 参数校验与未运行状态错误处理', async () => {
  const mockChild = createMockChild();
  const manager = new SerialMonitorManager({
    pythonPath: 'mock-python',
    killImpl: () => {},
    spawnImpl: () => mockChild,
  });

  await assert.rejects(() => manager.start({}), /串口/);
  await assert.rejects(() => manager.start({ port: '   ' }), /串口/);
  await assert.rejects(() => manager.start({ port: 'COM3', baud: 0 }), /波特率/);
  assert.throws(() => manager.send('AT'), /未运行/);

  // 未运行时 stop() 幂等返回
  const idleStatus = await manager.stop();
  assert.deepEqual(idleStatus, { running: false, port: '', baud: 115200 });

  // 子进程 error 与 stderr 转发为 error 事件
  const errors = [];
  manager.on('error', (err) => errors.push(err.message));

  await manager.start({ port: 'COM3', baud: 115200 });
  mockChild.stderr.write('SERIAL_ERROR: Device unplugged\n');
  mockChild.emit('error', new Error('spawn ENOENT'));
  await delay(10);

  assert.equal(errors.length, 2);
  assert.match(errors[0], /Device unplugged/);
  assert.match(errors[1], /spawn ENOENT/);

  const p = manager.stop();
  mockChild.emit('close', 1);
  await p;
});
