import crypto from 'node:crypto';
import fs from 'node:fs';
import { createFlasher, previewFlashCommand } from './flasher-registry.js';

/**
 * 计算固件文件的 SHA-256 摘要（小写十六进制）。
 * @param {string} filePath
 * @returns {string}
 */
export function computeFileSha256(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error(`固件文件不存在: ${filePath || '(empty)'}`);
  }
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function normalizeStepConfig(step) {
  return {
    ...step,
    protocol: step.protocol ?? step.target,
    family: step.family ?? step.target,
    chip: step.chip ?? step.target,
    part: step.part ?? step.target,
    baseAddress: step.baseAddress ?? step.address,
  };
}

/**
 * 执行批量烧录配方（支持 SHA-256 完整性校验与 dryRun 命令预演）。
 * @param {object} recipe
 * @param {object} [options]
 * @returns {Promise<object>}
 */
export async function runBatchRecipe(recipe, { dryRun = false, onProgress = null, onLog = null } = {}) {
  if (!recipe || !Array.isArray(recipe.steps) || recipe.steps.length === 0) {
    throw new Error('批量配方无效：steps 必须为非空数组');
  }

  const recipeName = recipe.name || 'Unnamed Recipe';
  const stopOnError = recipe.stopOnError !== false;
  const totalSteps = recipe.steps.length;
  const results = [];

  for (let i = 0; i < totalSteps; i += 1) {
    const step = recipe.steps[i] || {};
    const label = step.label || `Step ${i + 1} (${step.mode || 'unknown'})`;
    onProgress?.({ stepIndex: i, totalSteps, label, percent: Math.round((i / totalSteps) * 100) });
    onLog?.({ level: 'info', text: `[${i + 1}/${totalSteps}] ${label}` });

    try {
      const sha256 = computeFileSha256(step.filePath);
      if (step.expectedSha256) {
        const expected = String(step.expectedSha256).trim().toLowerCase();
        if (sha256 !== expected) {
          throw new Error(`SHA-256 校验失败 (${label}): expected ${expected}, got ${sha256}`);
        }
      }

      const config = normalizeStepConfig(step);
      if (dryRun) {
        const command = previewFlashCommand(config);
        results.push({ index: i, label, mode: step.mode, ok: true, dryRun: true, sha256, command });
      } else {
        const flasher = createFlasher(step.mode);
        if (onLog) {
          flasher.on('log', (entry) => onLog({ ...entry, stepIndex: i, label }));
        }
        const res = await flasher.flash(config);
        const ok = Boolean(res?.success);
        results.push({ index: i, label, mode: step.mode, ok, dryRun: false, sha256, result: res });
        if (!ok && stopOnError) break;
      }
    } catch (err) {
      onLog?.({ level: 'error', text: `[${i + 1}/${totalSteps}] ${label} 失败: ${err.message}` });
      results.push({ index: i, label, mode: step.mode, ok: false, dryRun, error: err.message });
      if (stopOnError) break;
    }
  }

  onProgress?.({ stepIndex: totalSteps, totalSteps, label: '完成', percent: 100 });

  return {
    name: recipeName,
    dryRun,
    stopOnError,
    totalSteps,
    completedSteps: results.length,
    ok: results.length === totalSteps && results.every((r) => r.ok),
    results,
  };
}
