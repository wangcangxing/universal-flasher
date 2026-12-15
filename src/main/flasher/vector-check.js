function toHex32(val) {
  return `0x${(val >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

/**
 * 校验 ARM Cortex-M 固件向量表头部（至少 8 字节：初始 MSP 在 SRAM，Reset_Handler 为 Flash 奇数 Thumb 地址）。
 * @param {Buffer|Uint8Array} buf
 * @returns {{ ok: boolean, msp: string|null, resetHandler: string|null, reasons: string[] }}
 */
export function checkArmVectorTable(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || []);
  const reasons = [];

  if (b.length < 8) {
    return {
      ok: false,
      msp: null,
      resetHandler: null,
      reasons: [`固件长度不足 8 字节 (当前 ${b.length} 字节)`],
    };
  }

  const msp = b.readUInt32LE(0);
  const resetHandler = b.readUInt32LE(4);

  if (msp < 0x20000000 || msp > 0x20100000) {
    reasons.push(`初始 MSP ${toHex32(msp)} 不在 SRAM 范围 (0x20000000..0x20100000)`);
  }
  if ((resetHandler & 1) !== 1) {
    reasons.push(`Reset_Handler ${toHex32(resetHandler)} 未设置 Thumb 最低位 (bit0=1)`);
  }
  const resetAddr = (resetHandler & ~1) >>> 0;
  if (resetAddr < 0x08000000 || resetAddr >= 0x08200000) {
    reasons.push(`Reset_Handler ${toHex32(resetHandler)} 不在 Flash 范围 (0x08000000..0x08200000)`);
  }

  return {
    ok: reasons.length === 0,
    msp: toHex32(msp),
    resetHandler: toHex32(resetHandler),
    reasons,
  };
}

/**
 * 校验 8051/STC 固件复位向量（0x0000 处应为 LJMP 0x02、AJMP *1h 或 SJMP 0x80）。
 * @param {Buffer|Uint8Array} buf
 * @returns {{ ok: boolean, opcode: string|null, instruction: string|null, reason?: string }}
 */
export function check8051BootVector(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || []);
  if (b.length < 2) {
    return {
      ok: false,
      opcode: null,
      instruction: null,
      reason: `固件长度不足 2 字节 (当前 ${b.length} 字节)`,
    };
  }

  const op = b[0];
  const opHex = `0x${op.toString(16).toUpperCase().padStart(2, '0')}`;

  if (op === 0x02) {
    if (b.length < 3) {
      return { ok: false, opcode: opHex, instruction: 'LJMP', reason: 'LJMP 指令不足 3 字节' };
    }
    return { ok: true, opcode: opHex, instruction: 'LJMP' };
  }
  if ((op & 0x1f) === 0x01) {
    return { ok: true, opcode: opHex, instruction: 'AJMP' };
  }
  if (op === 0x80) {
    return { ok: true, opcode: opHex, instruction: 'SJMP' };
  }

  return {
    ok: false,
    opcode: opHex,
    instruction: null,
    reason: `0x0000 处首字节 ${opHex} 不是有效的 8051 跳转指令 (LJMP/AJMP/SJMP)`,
  };
}
