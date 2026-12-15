/**
 * 将字节序列格式化为大写十六进制字符串（空格分隔）。
 * @param {Buffer|Uint8Array|number[]} buffer
 * @returns {string}
 */
export function formatBytesAsHex(buffer) {
  if (!buffer || buffer.length === 0) return '';
  const bytes = Uint8Array.from(buffer);
  return Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

/**
 * 创建跨 chunk 行缓冲解析器（正确处理被拆分的 \r\n 换行）。
 * @param {{ onLine?: (line: string) => void, encoding?: BufferEncoding }} [options]
 */
export function createLineStreamParser({ onLine = null, encoding = 'utf8' } = {}) {
  let remainder = '';

  return {
    push(chunk) {
      if (chunk === undefined || chunk === null) return;
      const text = Buffer.isBuffer(chunk) ? chunk.toString(encoding) : String(chunk);
      remainder += text;
      const parts = remainder.split(/\r?\n/);
      remainder = parts.pop() ?? '';
      if (onLine) {
        for (const line of parts) {
          onLine(line);
        }
      }
    },
    flush() {
      if (remainder.length > 0 && onLine) {
        onLine(remainder);
      }
      remainder = '';
    },
  };
}

const NUMERIC_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * 解析串口监视器单行输出，提取 FireWater/CSV 或 JSON 遥测通道；普通日志原样透传。
 * @param {string} line
 * @returns {{ kind: 'json'|'csv'|'log', raw: string, channels: Record<string, number>|null }}
 */
export function parseTelemetryLine(line) {
  const raw = String(line ?? '').trim();
  if (!raw) {
    return { kind: 'log', raw: '', channels: null };
  }

  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const channels = {};
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'number' && Number.isFinite(v)) {
            channels[k] = v;
          }
        }
        if (Object.keys(channels).length > 0) {
          return { kind: 'json', raw, channels };
        }
      }
    } catch {
      // 非合法 JSON，回退为普通日志
    }
  }

  const stripped = raw.replace(/^[a-zA-Z_][a-zA-Z0-9_]*\s*:\s*/, '');
  const parts = stripped.split(',').map((s) => s.trim());
  if (parts.length >= 2 || (parts.length === 1 && stripped !== raw)) {
    if (parts.every((p) => p.length > 0 && NUMERIC_RE.test(p))) {
      const channels = {};
      parts.forEach((p, idx) => {
        channels[`ch${idx}`] = Number(p);
      });
      return { kind: 'csv', raw, channels };
    }
  }

  return { kind: 'log', raw, channels: null };
}
