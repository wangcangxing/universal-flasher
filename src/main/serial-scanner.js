import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { findPython } from './flasher/base-flasher.js';

const execFileAsync = promisify(execFile);

/**
 * 解析 pyocd list -p -H 输出为探针列表（纯函数，便于单测）。
 * @param {string} stdout
 * @returns {Array<{ id: string, name: string, uid: string }>}
 */
export function parseSwdProbesOutput(stdout) {
  const lines = String(stdout || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const probes = [];
  for (const line of lines) {
    if (line.includes('No available debug probes')) continue;
    const parts = line.split(/\s{2,}/);
    if (parts.length >= 2 && /^\d+$/.test(parts[0])) {
      probes.push({
        id: parts[0],
        name: parts[1] || 'CMSIS-DAP / ST-Link Probe',
        uid: parts[2] || '',
      });
    }
  }
  return probes;
}

/**
 * 扫描系统当前可用的 COM 串口（免 node-gyp 原生编译依赖，直接调用 WMI）
 */
export async function getSerialPorts() {
  const psCmd = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_PnPEntity | Where-Object { $_.PNPClass -eq 'Ports' } | Select-Object Name, DeviceID | ConvertTo-Json -Compress`;
  try {
    const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-Command', psCmd], {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 5000,
    });
    const trimmed = stdout.trim();
    if (!trimmed) return [];

    let parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) parsed = [parsed];

    const ports = [];
    for (const item of parsed) {
      if (!item || !item.Name) continue;
      // 过滤蓝牙虚拟串口（BTHENUM / Bluetooth），它们不是真实的 USB 烧录串口
      if (item.DeviceID && /BTHENUM|Bluetooth/i.test(item.DeviceID)) continue;
      const match = item.Name.match(/\((COM\d+)\)/i);
      if (match) {
        ports.push({
          port: match[1].toUpperCase(),
          name: item.Name,
          deviceId: item.DeviceID || '',
        });
      }
    }

    // 按 COM 数字升序排序
    ports.sort((a, b) => {
      const numA = parseInt(a.port.replace('COM', ''), 10) || 0;
      const numB = parseInt(b.port.replace('COM', ''), 10) || 0;
      return numA - numB;
    });

    return ports;
  } catch (err) {
    console.error('Failed to enumerate COM ports:', err);
    return [];
  }
}

/**
 * 扫描当前连接的 CMSIS-DAP / ST-Link 等 SWD 硬件探针
 */
export async function getSwdProbes() {
  const pythonPath = findPython();
  try {
    const { stdout } = await execFileAsync(pythonPath, ['-m', 'pyocd', 'list', '-p', '-H'], {
      windowsHide: true,
      timeout: 6000,
      encoding: 'utf8',
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' },
    });
    return parseSwdProbesOutput(stdout);
  } catch (err) {
    console.error('Failed to list SWD probes:', err);
    return [];
  }
}
