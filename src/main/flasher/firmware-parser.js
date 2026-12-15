import fs from 'node:fs';
import { computeFileSha256 } from './batch-flasher.js';

function formatHexAddr(addr) {
  if (addr === null || addr === undefined) return null;
  return `0x${(addr >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

/**
 * 解析并校验 Intel HEX 文本（校验记录语法与补码校验和，支持 00/01/02/04 记录）。
 * @param {string} text
 * @returns {object}
 */
export function parseIntelHex(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('Intel HEX 内容为空');
  }

  const lines = text.split(/\r?\n/);
  let upperBase = 0;
  let totalBytes = 0;
  let recordCount = 0;
  let eofSeen = false;
  let minAddr = null;
  let maxAddr = null;
  let nextContiguousAddr = null;
  let segmentCount = 0;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx].trim();
    if (!line) continue;

    const lineNo = idx + 1;
    if (!line.startsWith(':')) {
      throw new Error(`Intel HEX 第 ${lineNo} 行缺少起始冒号 ':'`);
    }
    const hexBody = line.slice(1);
    if (hexBody.length < 10 || hexBody.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hexBody)) {
      throw new Error(`Intel HEX 第 ${lineNo} 行格式无效`);
    }

    const bytes = [];
    for (let i = 0; i < hexBody.length; i += 2) {
      bytes.push(parseInt(hexBody.slice(i, i + 2), 16));
    }

    const byteCount = bytes[0];
    if (bytes.length !== 5 + byteCount) {
      throw new Error(`Intel HEX 第 ${lineNo} 行字节长度与 LL=${byteCount} 不匹配`);
    }

    const sum = bytes.reduce((acc, b) => (acc + b) & 0xff, 0);
    if (sum !== 0) {
      throw new Error(`Intel HEX 第 ${lineNo} 行校验和错误`);
    }

    recordCount += 1;
    const addr16 = (bytes[1] << 8) | bytes[2];
    const recordType = bytes[3];
    const data = bytes.slice(4, 4 + byteCount);

    if (recordType === 0x00) {
      if (byteCount > 0) {
        const start = (upperBase + addr16) >>> 0;
        const end = (start + byteCount - 1) >>> 0;
        if (nextContiguousAddr === null || start !== nextContiguousAddr) {
          segmentCount += 1;
        }
        nextContiguousAddr = (start + byteCount) >>> 0;
        totalBytes += byteCount;
        if (minAddr === null || start < minAddr) minAddr = start;
        if (maxAddr === null || end > maxAddr) maxAddr = end;
      }
    } else if (recordType === 0x01) {
      eofSeen = true;
      break;
    } else if (recordType === 0x02) {
      if (byteCount !== 2) throw new Error(`Intel HEX 第 ${lineNo} 行 02 记录长度必须为 2`);
      upperBase = (((data[0] << 8) | data[1]) << 4) >>> 0;
    } else if (recordType === 0x04) {
      if (byteCount !== 2) throw new Error(`Intel HEX 第 ${lineNo} 行 04 记录长度必须为 2`);
      upperBase = (((data[0] << 8) | data[1]) << 16) >>> 0;
    }
  }

  if (recordCount === 0 || !eofSeen) {
    throw new Error('Intel HEX 缺少有效的 EOF (01) 结束记录');
  }

  return {
    format: 'hex',
    recordCount,
    totalBytes,
    segmentCount,
    minAddr,
    maxAddr,
    minAddress: formatHexAddr(minAddr),
    maxAddress: formatHexAddr(maxAddr),
  };
}

/**
 * 检查固件文件（支持 .hex 与 .bin），返回格式、大小、地址范围及 SHA-256 摘要。
 * @param {string} filePath
 * @returns {object}
 */
export function inspectFirmwareFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error(`固件文件不存在: ${filePath || '(empty)'}`);
  }
  const fileSize = fs.statSync(filePath).size;
  const sha256 = computeFileSha256(filePath);

  if (/\.hex$/i.test(filePath)) {
    const text = fs.readFileSync(filePath, 'utf8');
    return {
      filePath,
      fileSize,
      sha256,
      ...parseIntelHex(text),
    };
  }

  const maxAddr = fileSize > 0 ? fileSize - 1 : null;
  return {
    filePath,
    fileSize,
    sha256,
    format: 'bin',
    recordCount: null,
    totalBytes: fileSize,
    segmentCount: fileSize > 0 ? 1 : 0,
    minAddr: fileSize > 0 ? 0 : null,
    maxAddr,
    minAddress: fileSize > 0 ? formatHexAddr(0) : null,
    maxAddress: formatHexAddr(maxAddr),
  };
}
