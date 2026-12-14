import fs from 'node:fs';
import path from 'node:path';

const MAX_RECENT_FILES = 8;

/**
 * 轻量本地配置持久化（纯 JSON 文件读写，不依赖第三方库，便于单测）。
 */
export class ConfigStore {
  constructor(filePath) {
    this.filePath = filePath;
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) {
        return { lastMode: 'c51', modeSettings: {}, recentFiles: [] };
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        lastMode: parsed.lastMode || 'c51',
        modeSettings: parsed.modeSettings && typeof parsed.modeSettings === 'object' ? parsed.modeSettings : {},
        recentFiles: Array.isArray(parsed.recentFiles) ? parsed.recentFiles : [],
      };
    } catch {
      return { lastMode: 'c51', modeSettings: {}, recentFiles: [] };
    }
  }

  save(patch = {}) {
    const current = this.load();
    const next = {
      lastMode: patch.lastMode ?? current.lastMode,
      modeSettings: {
        ...current.modeSettings,
        ...(patch.modeSettings || {}),
      },
      recentFiles: Array.isArray(patch.recentFiles) ? patch.recentFiles : current.recentFiles,
    };

    if (patch.addRecentFile) {
      const f = patch.addRecentFile;
      next.recentFiles = [f, ...next.recentFiles.filter((x) => x !== f)].slice(0, MAX_RECENT_FILES);
    }

    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(this.filePath, JSON.stringify(next, null, 2), 'utf8');
    return next;
  }
}
