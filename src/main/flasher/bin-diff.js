import fs from 'node:fs';

/**
 * 对比两份固件缓冲区，计算变更字节数、脏页索引列表与增量烧录节省率。
 * @param {Buffer|Uint8Array} oldBuf
 * @param {Buffer|Uint8Array} newBuf
 * @param {{ pageSize?: number }} [options]
 */
export function diffFirmwareBuffers(oldBuf, newBuf, { pageSize = 1024 } = {}) {
  const page = Number(pageSize);
  if (!Number.isInteger(page) || page <= 0) {
    throw new Error(`pageSize 必须为正整数: ${pageSize}`);
  }

  const a = Buffer.isBuffer(oldBuf) ? oldBuf : Buffer.from(oldBuf || []);
  const b = Buffer.isBuffer(newBuf) ? newBuf : Buffer.from(newBuf || []);
  const maxSize = Math.max(a.length, b.length);
  const totalPages = maxSize === 0 ? 0 : Math.ceil(maxSize / page);

  let changedBytes = 0;
  const dirtySet = new Set();

  for (let i = 0; i < maxSize; i += 1) {
    const diff = i >= a.length || i >= b.length || a[i] !== b[i];
    if (diff) {
      changedBytes += 1;
      dirtySet.add(Math.floor(i / page));
    }
  }

  const dirtyPages = Array.from(dirtySet).sort((x, y) => x - y);
  const flashSaveRatio = totalPages === 0
    ? 1
    : Number(((totalPages - dirtyPages.length) / totalPages).toFixed(4));

  return {
    pageSize: page,
    oldSize: a.length,
    newSize: b.length,
    maxSize,
    totalPages,
    dirtyPages,
    dirtyPageCount: dirtyPages.length,
    changedBytes,
    identical: changedBytes === 0,
    flashSaveRatio,
  };
}

/**
 * 对比两个固件文件。
 * @param {string} oldPath
 * @param {string} newPath
 * @param {{ pageSize?: number }} [options]
 */
export function diffFirmwareFiles(oldPath, newPath, { pageSize = 1024 } = {}) {
  if (!oldPath || !fs.existsSync(oldPath)) {
    throw new Error(`旧固件文件不存在: ${oldPath || '(empty)'}`);
  }
  if (!newPath || !fs.existsSync(newPath)) {
    throw new Error(`新固件文件不存在: ${newPath || '(empty)'}`);
  }
  const oldBuf = fs.readFileSync(oldPath);
  const newBuf = fs.readFileSync(newPath);
  return {
    oldPath,
    newPath,
    ...diffFirmwareBuffers(oldBuf, newBuf, { pageSize }),
  };
}
