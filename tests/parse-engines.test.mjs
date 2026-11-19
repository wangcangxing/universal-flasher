// 纯逻辑测试：复刻修复后的烧录引擎输出解析逻辑（不依赖外部模块、不接触硬件）。
import test from 'node:test';
import assert from 'node:assert/strict';

// ---------- stcgal (stc-flasher.js) ----------
// 修复后的逻辑：trimmed = line.trim(); progressMatch = trimmed.match(/(\d+)%/);
// isWritingLine = /Writing flash/i.test(trimmed) || writingPhase;
// 仅当 isWritingLine 为 true 时才把百分比视为写入进度。
function parseStcLine(trimmed, writingPhase = false) {
  const progressMatch = trimmed.match(/(\d+)%/);
  const isWritingLine = /Writing flash/i.test(trimmed) || writingPhase;
  let rawPercent = null;
  let mapped = null;
  if (isWritingLine && progressMatch) {
    rawPercent = parseInt(progressMatch[1], 10);
    mapped = 25 + Math.round(rawPercent * 0.65);
  }
  // tqdm 行判定：写入阶段且（含 '|' 或含百分比）→ 不输出原始日志
  const isTqdmLine = isWritingLine &&
    (trimmed.includes('|') || /(\d+)%/.test(trimmed));
  return { rawPercent, mapped, isWritingLine, isTqdmLine };
}

// ---------- stm32loader (stm32-isp-flasher.js) ----------
// 修复后的逻辑：先判 Verifying，再判 Writing，两者都没有则忽略该行。
function parseStm32Line(trimmed) {
  const percentMatch = trimmed.match(/(\d+)%/);
  if (!percentMatch) return { branch: null, rawPercent: null, mapped: null };
  const rawPercent = parseInt(percentMatch[1], 10);
  if (trimmed.includes('Verifying')) {
    const mapped = 80 + Math.round(rawPercent * 0.18);
    return { branch: 'verify', rawPercent, mapped, detail: `校验中: ${rawPercent}%` };
  }
  if (trimmed.includes('Writing')) {
    const mapped = 30 + Math.round(rawPercent * 0.50);
    return { branch: 'write', rawPercent, mapped, detail: `写入中: ${rawPercent}%` };
  }
  return { branch: null, rawPercent, mapped: null };
}

// ---------- serial scanner (serial-scanner.js) ----------
// 修复后的 getSerialPorts 过滤：蓝牙串口（BTHENUM / Bluetooth）不是物理 USB 串口，
// 予以剔除；USB 枚举设备（USB\VID_xxxx...）保留。与源码使用同一判定式：
//   if (item.DeviceID && /BTHENUM|Bluetooth/i.test(item.DeviceID)) continue;
function makePortItem(deviceId) {
  return { Name: `USB-SERIAL CH340 (COM3)`, DeviceID: deviceId };
}
function replicateGetSerialPortsFilter(parsed) {
  const ports = [];
  for (const item of parsed) {
    if (!item || !item.Name) continue;
    // 过滤虚拟蓝牙串口：与源码一致的 /BTHENUM|Bluetooth/i 判定。
    if (item.DeviceID && /BTHENUM|Bluetooth/i.test(item.DeviceID)) continue;
    const match = item.Name.match(/\((COM\d+)\)/i);
    if (match) {
      ports.push({ port: match[1].toUpperCase(), name: item.Name, deviceId: item.DeviceID || '' });
    }
  }
  return ports;
}

// ------------------------- tests -------------------------

test('stcgal tqdm line yields percent 50 (and maps to 58)', () => {
  const line = 'Writing flash:  50%|#####     | 4096/8192 [00:01<00:01]';
  const r = parseStcLine(line.trim());
  assert.equal(r.isWritingLine, true, 'must be recognized as a writing line');
  assert.equal(r.rawPercent, 50, 'regex /(\\d+)%/ must extract 50');
  assert.equal(r.mapped, 58, '25 + round(50*0.65) = 58');
  assert.equal(r.isTqdmLine, true, 'tqdm line must be suppressed from raw log');
});

test('stcgal tqdm line with leading whitespace is trimmed before parsing', () => {
  const line = '   Writing flash:  50%|#####     | 4096/8192 [00:01<00:01]   ';
  const r = parseStcLine(line.trim());
  assert.equal(r.rawPercent, 50);
});

test('stm32loader "Writing [####      ] 40%" -> write branch, percent 40', () => {
  const r = parseStm32Line('Writing [####      ] 40%'.trim());
  assert.equal(r.branch, 'write');
  assert.equal(r.rawPercent, 40);
  assert.equal(r.mapped, 50, '30 + round(40*0.50) = 50');
  assert.equal(r.detail, '写入中: 40%');
});

test('stm32loader "Verifying [####] 40%" -> verify branch, NOT write', () => {
  const r = parseStm32Line('Verifying [####] 40%'.trim());
  assert.equal(r.branch, 'verify', 'Verifying must be checked before Writing');
  assert.equal(r.rawPercent, 40);
  assert.equal(r.mapped, 87, '80 + round(40*0.18) = 87');
  assert.equal(r.detail, '校验中: 40%');
});

test('stm32loader line without Writing/Verifying is ignored (no false progress)', () => {
  const r = parseStm32Line('Erasing flash [####] 40%'.trim());
  assert.equal(r.branch, null, 'unrelated percent lines must not produce progress');
});

test('getSerialPorts: BTHENUM device rejected, USB device kept', () => {
  const bt = makePortItem('BTHENUM\\{00001801-0000-1000-8000-00805f9b34fb}\\ABC');
  const usb = makePortItem('USB\\VID_1A86&PID_7523\\5&12345678&0&2');
  const kept = replicateGetSerialPortsFilter([bt, usb]);
  assert.equal(kept.length, 1, 'BTHENUM item must be filtered out');
  assert.equal(kept[0].port, 'COM3');
  assert.match(kept[0].deviceId, /^USB\\VID_1A86/);
});
