import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);
const PYTHON_PATH = 'D:\\Python312\\python.exe';

/**
 * 扫描系统当前可用的 COM 串口（免 node-gyp 原生编译依赖，直接调用 WMI）
 */
export async function getSerialPorts() {
  const psCmd = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_PnPEntity | Where-Object { $_.PNPClass -eq 'Ports' } | Select-Object Name, DeviceID | ConvertTo-Json -Compress`;
  try {
    const { stdout } = await execAsync(`powershell -NoProfile -Command "${psCmd}"`, {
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
  try {
    const cmd = `"${PYTHON_PATH}" -m pyocd list -p -H`;
    const { stdout } = await execAsync(cmd, {
      windowsHide: true,
      timeout: 6000,
    });
    const lines = stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const probes = [];

    for (const line of lines) {
      if (line.includes('No available debug probes')) continue;
      // 每一行是一个探针，格式如: #  Probe Name  Unique ID
      const parts = line.split(/\s{2,}/);
      if (parts.length >= 2) {
        probes.push({
          id: parts[0],
          name: parts[1] || 'CMSIS-DAP / ST-Link Probe',
          uid: parts[2] || '',
        });
      }
    }
    return probes;
  } catch (err) {
    console.error('Failed to list SWD probes:', err);
    return [];
  }
}
