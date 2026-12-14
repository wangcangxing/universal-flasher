#!/usr/bin/env node
/**
 * Universal MCU Flasher CLI
 * 供终端用户、自动化脚本及 Codex / AI Agent 直接调用的命令行接口。
 */
import { parseArgs } from 'node:util';
import { getSerialPorts, getSwdProbes } from '../main/serial-scanner.js';
import { MODES_META, createFlasher, previewFlashCommand } from '../main/flasher/flasher-registry.js';
import { checkEnvironment } from '../main/env-doctor.js';

function printHelp() {
  console.log(`Universal MCU Flasher CLI

用法:
  node src/cli/flasher-cli.js <command> [options]

命令:
  list-modes                  列出所有支持的芯片模式及参数
  doctor                      检查本机 Python 及全部烧录引擎可用状态
  scan-ports                  扫描当前系统可用的串口 (COM口)
  scan-probes                 扫描已连接的 SWD 仿真器探针
  flash                       烧录固件到目标单片机

烧录选项 (flash):
  --mode, -m <mode>           烧录模式: c51 | stm32-swd | stm32-isp | esp | wch | avr
  --file, -f <path>           固件文件路径 (.hex / .bin)
  --port, -p <port>           串口名称 (如 COM3)
  --baud, -b <baud>           波特率 (如 115200 / 460800)
  --target, -t <target>       芯片型号/协议/系列 (如 stm32f103rc / esp32s3 / m328p / stc15 / F1)
  --address, -a <addr>        加载基址 (如 0x0 / 0x10000 / 0x08000000)
  --transport <usb|serial>    WCH 传输层 (usb 或 serial)
  --programmer <name>         AVR 编程器 (arduino | wiring | usbasp | stk500v1)
  --handshake <baud>          STC 握手波特率 (默认 2400)
  --trim <mhz>                STC15+ IRC 目标频率 MHz
  --eeprom <path>             STC EEPROM 文件路径
  --probe <id>                SWD 探针 ID
  --dry-run                   仅预演并输出将执行的底层命令，不实际操作硬件
  --json                      以标准 JSON 格式输出结构化结果
  --help, -h                  显示本帮助信息
`);
}

function outputResult(asJson, data, humanFormatter) {
  if (asJson) {
    console.log(JSON.stringify(data, null, 2));
  } else {
    humanFormatter(data);
  }
}

async function main() {
  const rawArgs = process.argv.slice(2);
  const command = rawArgs[0];

  if (!command || command === '--help' || command === '-h') {
    printHelp();
    process.exit(0);
  }

  const { values } = parseArgs({
    args: rawArgs.slice(1),
    options: {
      mode: { type: 'string', short: 'm' },
      file: { type: 'string', short: 'f' },
      port: { type: 'string', short: 'p' },
      baud: { type: 'string', short: 'b' },
      target: { type: 'string', short: 't' },
      address: { type: 'string', short: 'a' },
      transport: { type: 'string' },
      programmer: { type: 'string' },
      handshake: { type: 'string' },
      trim: { type: 'string' },
      eeprom: { type: 'string' },
      probe: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    printHelp();
    process.exit(0);
  }

  const asJson = Boolean(values.json);

  if (command === 'list-modes') {
    outputResult(asJson, MODES_META, (modes) => {
      for (const m of modes) {
        console.log(`${m.mode.padEnd(11)} | ${m.name} | 引擎: ${m.engine}`);
      }
    });
    return;
  }

  if (command === 'doctor') {
    const report = await checkEnvironment();
    outputResult(asJson, report, (r) => {
      console.log(`环境体检: ${r.readyCount}/${r.totalCount} 就绪 (Python: ${r.pythonPath})`);
      for (const t of r.tools) {
        console.log(`  ${t.ok ? '✔' : '✘'} ${t.name}: ${t.detail}`);
      }
    });
    return;
  }

  if (command === 'scan-ports') {
    const ports = await getSerialPorts();
    outputResult(asJson, ports, (list) => {
      if (list.length === 0) {
        console.log('未检测到可用串口。');
        return;
      }
      for (const p of list) {
        console.log(`${p.port}\t${p.name}`);
      }
    });
    return;
  }

  if (command === 'scan-probes') {
    const probes = await getSwdProbes();
    outputResult(asJson, probes, (list) => {
      if (list.length === 0) {
        console.log('未检测到 SWD 硬件探针。');
        return;
      }
      for (const pr of list) {
        console.log(`${pr.id}\t${pr.name}\t${pr.uid}`);
      }
    });
    return;
  }

  if (command === 'flash') {
    const mode = values.mode;
    const config = {
      mode,
      filePath: values.file,
      port: values.port,
      baud: values.baud ? Number(values.baud) : undefined,
      protocol: values.target,
      target: values.target,
      family: values.target,
      chip: values.target,
      part: values.target,
      baseAddress: values.address,
      address: values.address,
      transport: values.transport,
      programmer: values.programmer,
      handshake: values.handshake ? Number(values.handshake) : undefined,
      trim: values.trim ? Number(values.trim) : undefined,
      eepromFile: values.eeprom,
      probeId: values.probe,
    };

    if (values['dry-run']) {
      const cmd = previewFlashCommand(config);
      outputResult(asJson, { dryRun: true, mode, ...cmd }, (res) => {
        console.log(`[dry-run] mode=${res.mode}`);
        console.log(`可执行文件: ${res.executable}`);
        console.log(`参数列表: ${res.args.join(' ')}`);
      });
      return;
    }

    const flasher = createFlasher(mode);
    const logs = [];
    flasher.on('log', ({ text, level }) => {
      logs.push({ level, text });
      if (!asJson) {
        console.log(`[${level}] ${text}`);
      }
    });
    flasher.on('progress', ({ percent, detail }) => {
      if (!asJson) {
        console.log(`[progress ${percent}%] ${detail}`);
      }
    });

    const result = await flasher.flash(config);
    outputResult(asJson, { ...result, mode, logs }, (res) => {
      console.log(res.success ? '烧录完成。' : '烧录未完成。');
    });
    return;
  }

  console.error(`未知命令: ${command}`);
  printHelp();
  process.exit(1);
}

main().catch((err) => {
  console.error(JSON.stringify({ error: err.message }));
  process.exit(1);
});
