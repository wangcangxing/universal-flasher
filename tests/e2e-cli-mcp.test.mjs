import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(ROOT, 'src', 'cli', 'flasher-cli.js');
const MCP_PATH = path.join(ROOT, 'src', 'mcp', 'mcp-server.js');

test('CLI list-modes --json 返回全部 6 种烧录模式', () => {
  const out = execFileSync(process.execPath, [CLI_PATH, 'list-modes', '--json'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const modes = JSON.parse(out);
  assert.equal(Array.isArray(modes), true);
  assert.deepEqual(
    modes.map((m) => m.mode),
    ['c51', 'stm32-swd', 'stm32-isp', 'esp', 'wch', 'avr']
  );
});

test('CLI scan-ports --json 返回合法串口列表数组', () => {
  const out = execFileSync(process.execPath, [CLI_PATH, 'scan-ports', '--json'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const ports = JSON.parse(out);
  assert.equal(Array.isArray(ports), true);
});

test('CLI flash --dry-run --json 覆盖全部 6 种芯片模式命令行预演', () => {
  const cases = [
    ['--mode', 'c51', '--port', 'COM3', '--file', 'fw.hex', '--target', 'stc15'],
    ['--mode', 'stm32-swd', '--file', 'fw.bin', '--target', 'stm32f103rc', '--address', '0x08000000'],
    ['--mode', 'stm32-isp', '--port', 'COM3', '--file', 'fw.bin', '--target', 'F1'],
    ['--mode', 'esp', '--port', 'COM4', '--file', 'app.bin', '--target', 'esp32s3', '--address', '0x10000'],
    ['--mode', 'wch', '--file', 'ch32.hex', '--transport', 'usb'],
    ['--mode', 'avr', '--port', 'COM5', '--file', 'blink.hex', '--programmer', 'arduino', '--target', 'm328p'],
  ];

  for (const args of cases) {
    const out = execFileSync(process.execPath, [CLI_PATH, 'flash', ...args, '--dry-run', '--json'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.dryRun, true);
    assert.ok(parsed.executable);
    assert.equal(Array.isArray(parsed.args), true);
  }
});

test('CLI info 和 erase --dry-run --json 覆盖全部 6 种芯片模式', () => {
  const cases = [
    ['--mode', 'c51', '--port', 'COM3', '--target', 'stc15'],
    ['--mode', 'stm32-swd', '--target', 'stm32f103rc'],
    ['--mode', 'stm32-isp', '--port', 'COM3', '--target', 'F1'],
    ['--mode', 'esp', '--port', 'COM4', '--target', 'esp32s3'],
    ['--mode', 'wch', '--transport', 'usb'],
    ['--mode', 'avr', '--port', 'COM5', '--programmer', 'arduino', '--target', 'm328p'],
  ];

  for (const action of ['info', 'erase']) {
    for (const args of cases) {
      const out = execFileSync(process.execPath, [CLI_PATH, action, ...args, '--dry-run', '--json'], {
        encoding: 'utf8',
        windowsHide: true,
      });
      const parsed = JSON.parse(out);
      assert.equal(parsed.dryRun, true);
      assert.equal(parsed.action, action);
      assert.ok(parsed.executable);
      assert.equal(Array.isArray(parsed.args), true);
    }
  }
});

test('CLI read --dry-run --json 覆盖支持的 4 种模式并拒绝 c51/wch', () => {
  const supported = [
    ['--mode', 'stm32-swd', '--target', 'stm32f103rc', '--out', 'D:\\tmp\\swd.bin', '--length', '0x1000'],
    ['--mode', 'stm32-isp', '--port', 'COM3', '--out', 'D:\\tmp\\isp.bin', '--length', '4096'],
    ['--mode', 'esp', '--port', 'COM4', '--target', 'esp32s3', '--address', '0x1000', '--out', 'D:\\tmp\\esp.bin'],
    ['--mode', 'avr', '--port', 'COM5', '--programmer', 'arduino', '--target', 'm328p', '--out', 'D:\\tmp\\avr.bin'],
  ];

  for (const args of supported) {
    const out = execFileSync(process.execPath, [CLI_PATH, 'read', ...args, '--dry-run', '--json'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.dryRun, true);
    assert.equal(parsed.action, 'read');
    assert.ok(parsed.executable);
    assert.equal(Array.isArray(parsed.args), true);
  }

  for (const unsupported of [
    ['--mode', 'c51', '--port', 'COM3'],
    ['--mode', 'wch', '--transport', 'usb'],
  ]) {
    assert.throws(
      () => execFileSync(process.execPath, [CLI_PATH, 'read', ...unsupported, '--dry-run', '--json'], {
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
      /不支持读取\/备份 Flash/
    );
  }
});

test('MCP Server stdio 全流程握手、列举工具与 dry-run 调用', async () => {
  const child = spawn(process.execPath, [MCP_PATH], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const responses = new Map();
  let buffer = '';

  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined) responses.set(msg.id, msg);
    }
  });

  function rpc(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`MCP RPC timeout: ${method}`)), 5000);
      const check = () => {
        if (responses.has(id)) {
          clearTimeout(timer);
          resolve(responses.get(id));
        } else {
          setTimeout(check, 20);
        }
      };
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      check();
    });
  }

  try {
    const initRes = await rpc(1, 'initialize', { protocolVersion: '2024-11-05', clientInfo: { name: 'test' } });
    assert.equal(initRes.result.serverInfo.name, 'universal-mcu-flasher');

    const listRes = await rpc(2, 'tools/list');
    assert.deepEqual(
      listRes.result.tools.map((t) => t.name),
      ['list_flasher_modes', 'check_environment', 'scan_serial_ports', 'scan_swd_probes', 'flash_firmware', 'probe_chip_info', 'erase_flash', 'chip_action', 'run_flash_recipe', 'inspect_firmware']
    );

    const callModes = await rpc(3, 'tools/call', { name: 'list_flasher_modes', arguments: {} });
    const modesParsed = JSON.parse(callModes.result.content[0].text);
    assert.equal(modesParsed.length, 6);

    const callDryRun = await rpc(4, 'tools/call', {
      name: 'flash_firmware',
      arguments: {
        mode: 'esp',
        port: 'COM4',
        filePath: 'D:\\fw\\app.bin',
        target: 'esp32',
        address: '0x10000',
        dryRun: true,
      },
    });
    const dryParsed = JSON.parse(callDryRun.result.content[0].text);
    assert.equal(dryParsed.dryRun, true);
    assert.ok(dryParsed.args.includes('write-flash'));

    const callProbeDry = await rpc(5, 'tools/call', {
      name: 'probe_chip_info',
      arguments: { mode: 'stm32-swd', target: 'stm32f103rc', dryRun: true },
    });
    const probeParsed = JSON.parse(callProbeDry.result.content[0].text);
    assert.equal(probeParsed.dryRun, true);
    assert.equal(probeParsed.action, 'info');
    assert.ok(probeParsed.args.includes('cmd'));

    const callEraseDry = await rpc(6, 'tools/call', {
      name: 'erase_flash',
      arguments: { mode: 'esp', port: 'COM4', target: 'esp32', dryRun: true },
    });
    const eraseParsed = JSON.parse(callEraseDry.result.content[0].text);
    assert.equal(eraseParsed.dryRun, true);
    assert.equal(eraseParsed.action, 'erase');
    assert.ok(eraseParsed.args.includes('erase-flash'));

    const callErr = await rpc(7, 'tools/call', { name: 'unknown_tool', arguments: {} });
    assert.equal(callErr.result.isError, true);

    const callRecipeErr = await rpc(8, 'tools/call', {
      name: 'run_flash_recipe',
      arguments: {
        recipe: { name: 'mcp-dry', steps: [{ mode: 'stm32-swd', filePath: 'D:\\nonexistent-fw.bin' }] },
        dryRun: true,
      },
    });
    const recipeParsed = JSON.parse(callRecipeErr.result.content[0].text);
    assert.equal(recipeParsed.dryRun, true);
    assert.equal(recipeParsed.ok, false);
    assert.match(recipeParsed.results[0].error, /不存在/);

    const callChipInfo = await rpc(9, 'tools/call', {
      name: 'chip_action',
      arguments: { action: 'info', mode: 'stm32-isp', port: 'COM3', dryRun: true },
    });
    const chipInfoParsed = JSON.parse(callChipInfo.result.content[0].text);
    assert.equal(chipInfoParsed.dryRun, true);
    assert.equal(chipInfoParsed.action, 'info');
    assert.ok(chipInfoParsed.args.includes('--info'));

    const callChipErase = await rpc(10, 'tools/call', {
      name: 'chip_action',
      arguments: { action: 'erase', mode: 'wch', transport: 'usb', dryRun: true },
    });
    const chipEraseParsed = JSON.parse(callChipErase.result.content[0].text);
    assert.equal(chipEraseParsed.dryRun, true);
    assert.equal(chipEraseParsed.action, 'erase');
    assert.ok(chipEraseParsed.args.includes('erase'));

    const callChipRead = await rpc(11, 'tools/call', {
      name: 'chip_action',
      arguments: {
        action: 'read',
        mode: 'stm32-swd',
        target: 'stm32f103rc',
        outFile: 'D:\\tmp\\backup.bin',
        length: 65536,
        dryRun: true,
      },
    });
    const chipReadParsed = JSON.parse(callChipRead.result.content[0].text);
    assert.equal(chipReadParsed.dryRun, true);
    assert.equal(chipReadParsed.action, 'read');
    assert.ok(chipReadParsed.args.some((a) => a.includes('savemem 0x08000000 65536')));

    const callChipReadUnsupported = await rpc(12, 'tools/call', {
      name: 'chip_action',
      arguments: { action: 'read', mode: 'c51', port: 'COM3', dryRun: true },
    });
    assert.equal(callChipReadUnsupported.result.isError, true);
    assert.match(callChipReadUnsupported.result.content[0].text, /不支持读取\/备份 Flash/);
  } finally {
    child.kill();
  }
});

test('ConfigStore: 持久化保存模式、参数与最近固件列表去重上限', async () => {
  const { ConfigStore } = await import('../src/main/config-store.js');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const tmpFile = path.join(os.tmpdir(), `uf-config-test-${Date.now()}.json`);
  try {
    const store = new ConfigStore(tmpFile);
    assert.equal(store.load().lastMode, 'c51');

    store.save({
      lastMode: 'esp',
      modeSettings: { esp: { chipFamily: 'esp32s3', baud: '460800' } },
      addRecentFile: 'D:\\fw\\a.bin',
    });
    store.save({ addRecentFile: 'D:\\fw\\b.bin' });
    store.save({ addRecentFile: 'D:\\fw\\a.bin' });

    const loaded = store.load();
    assert.equal(loaded.lastMode, 'esp');
    assert.equal(loaded.modeSettings.esp.chipFamily, 'esp32s3');
    assert.deepEqual(loaded.recentFiles, ['D:\\fw\\a.bin', 'D:\\fw\\b.bin']);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

test('CLI doctor --json 返回 7/7 完整环境体检结果', () => {
  const out = execFileSync(process.execPath, [CLI_PATH, 'doctor', '--json'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  const report = JSON.parse(out);
  assert.equal(report.totalCount, 7);
  assert.equal(report.readyCount, 7);
  assert.equal(report.ready, true);
});
