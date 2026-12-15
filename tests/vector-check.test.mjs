import test from 'node:test';
import assert from 'node:assert/strict';
import { checkArmVectorTable, check8051BootVector } from '../src/main/flasher/vector-check.js';

test('checkArmVectorTable: 校验合法与非法 ARM Cortex-M 向量表', () => {
  const valid = Buffer.alloc(8);
  valid.writeUInt32LE(0x20005000, 0);
  valid.writeUInt32LE(0x08000101, 4);
  const okRes = checkArmVectorTable(valid);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.msp, '0x20005000');
  assert.equal(okRes.resetHandler, '0x08000101');
  assert.deepEqual(okRes.reasons, []);

  const badMspAndThumb = Buffer.alloc(8);
  badMspAndThumb.writeUInt32LE(0x00001000, 0);
  badMspAndThumb.writeUInt32LE(0x08000100, 4);
  const badRes = checkArmVectorTable(badMspAndThumb);
  assert.equal(badRes.ok, false);
  assert.equal(badRes.reasons.length, 2);

  assert.equal(checkArmVectorTable(Buffer.from([0x01, 0x02])).ok, false);
});

test('check8051BootVector: 识别 LJMP/AJMP/SJMP 并拒绝无效复位指令', () => {
  assert.deepEqual(check8051BootVector(Buffer.from([0x02, 0x00, 0x30])), {
    ok: true,
    opcode: '0x02',
    instruction: 'LJMP',
  });
  assert.equal(check8051BootVector(Buffer.from([0x21, 0x10])).instruction, 'AJMP');
  assert.equal(check8051BootVector(Buffer.from([0x80, 0x04])).instruction, 'SJMP');

  const bad = check8051BootVector(Buffer.from([0xff, 0xff, 0xff]));
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /0xFF/);
});
