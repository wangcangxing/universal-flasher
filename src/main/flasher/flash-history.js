import fs from 'node:fs';
import path from 'node:path';

function escapeCsvCell(value) {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

/**
 * 生产烧录审计历史存储（JSONL 追加写入、按模式查询、统计与可追溯 CSV 导出）。
 */
export class FlashHistoryStore {
  constructor(jsonlPath) {
    this.jsonlPath = jsonlPath;
  }

  append(entry) {
    if (!entry || typeof entry !== 'object') {
      throw new Error('审计记录必须为对象');
    }
    const record = {
      timestamp: entry.timestamp || new Date().toISOString(),
      mode: entry.mode || 'unknown',
      target: entry.target || '',
      port: entry.port || '',
      filePath: entry.filePath || '',
      sha256: entry.sha256 || '',
      success: Boolean(entry.success),
      durationMs: Number.isFinite(Number(entry.durationMs)) ? Number(entry.durationMs) : 0,
      error: entry.error || '',
    };

    const dir = path.dirname(this.jsonlPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.appendFileSync(this.jsonlPath, `${JSON.stringify(record)}\n`, 'utf8');
    return record;
  }

  _readAll() {
    if (!fs.existsSync(this.jsonlPath)) return [];
    const raw = fs.readFileSync(this.jsonlPath, 'utf8');
    const list = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      list.push(JSON.parse(trimmed));
    }
    return list;
  }

  query({ mode = '', limit = 50 } = {}) {
    let list = this._readAll();
    if (mode) {
      list = list.filter((item) => item.mode === mode);
    }
    if (limit > 0 && list.length > limit) {
      return list.slice(list.length - limit);
    }
    return list;
  }

  getStats() {
    const list = this._readAll();
    const total = list.length;
    if (total === 0) {
      return { total: 0, successCount: 0, successRate: 0, avgDurationMs: 0 };
    }
    const successCount = list.filter((r) => r.success).length;
    const durationSum = list.reduce((acc, r) => acc + (Number(r.durationMs) || 0), 0);
    return {
      total,
      successCount,
      successRate: Number((successCount / total).toFixed(4)),
      avgDurationMs: Math.round(durationSum / total),
    };
  }

  exportCsv() {
    const list = this._readAll();
    const header = ['timestamp', 'mode', 'target', 'port', 'filePath', 'sha256', 'success', 'durationMs', 'error'];
    const lines = [header.join(',')];
    for (const r of list) {
      lines.push(header.map((k) => escapeCsvCell(r[k])).join(','));
    }
    return `${lines.join('\n')}\n`;
  }
}
