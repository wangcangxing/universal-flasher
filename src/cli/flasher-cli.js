#!/usr/bin/env node
/**
 * Universal MCU Flasher CLI
 * 供终端用户、自动化脚本及 Codex / AI Agent 直接调用的命令行接口。
 */
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { getSerialPorts, getSwdProbes } from '../main/serial-scanner.js';
import { MODES_META, createFlasher, previewFlashCommand, previewAuxCommand, runAuxAction } from '../main/flasher/flasher-registry.js';
import { runBatchRecipe } from '../main/flasher/batch-flasher.js';
import { inspectFirmwareFile } from '../main/flasher/firmware-parser.js';
import { diffFirmwareFiles } from '../main/flasher/bin-diff.js';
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
  info                        探测目标芯片信息 / 签名 / Flash ID
  erase                       擦除目标芯片 Flash
  read                        读取并备份目标芯片 Flash 到二进制文件
  flash                       烧录固件到目标单片机
  batch                       按 JSON 配方批量烧录并校验 SHA-256
  inspect-firmware <file>     解析 .hex/.bin 固件地址范围、校验和与 SHA-256
  diff <oldFile> <newFile>    对比两份固件的变更字节与脏页分布

烧录/探测/擦除/备份选项 (flash / info / erase / read / batch / diff):
  --page-size <bytes>         diff 扇区/页大小 (默认 1024)
  --recipe, -r <path>         批量烧录配方 JSON 文件路径 (batch 命令必填)
  --mode, -m <mode>           烧录模式: c51 | stm32-swd | stm32-isp | esp | wch | avr
  --file, -f <path>           固件文件路径 (.hex / .bin)
  --out, -o <path>            备份输出文件路径 (.bin，read 命令使用)
  --length, -l <bytes>        读取 Flash 字节长度 (支持十进制或 0x 十六进制，read 命令可选)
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

  const { values, positionals } = parseArgs({
    args: rawArgs.slice(1),
    options: {
      mode: { type: 'string', short: 'm' },
      file: { type: 'string', short: 'f' },
      out: { type: 'string', short: 'o' },
      length: { type: 'string', short: 'l' },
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
      recipe: { type: 'string', short: 'r' },
      'page-size': { type: 'string' },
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

  if (command === 'flash' || command === 'info' || command === 'erase' || command === 'read') {
    const mode = values.mode;
    let parsedLength;
    if (values.length !== undefined) {
      parsedLength = Number(values.length);
      if (!Number.isFinite(parsedLength) || parsedLength <= 0) {
        throw new Error('--length 必须为大于 0 的数字或十六进制数');
      }
    }
    if (command === 'read' && !values['dry-run'] && !values.out) {
      throw new Error('read 命令需要提供 --out <path>');
    }

    const config = {
      mode,
      filePath: values.file,
      outFile: command === 'read'
        ? (values.out || values.file || (values['dry-run'] ? 'flash-backup.bin' : undefined))
        : values.out,
      length: parsedLength,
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

    if (command === 'flash') {
      if (values['dry-run']) {
        const cmd = previewFlashCommand(config);
        outputResult(asJson, { dryRun: true, action: 'flash', mode, ...cmd }, (res) => {
          console.log(`[dry-run] action=${res.action} mode=${res.mode}`);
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
      outputResult(asJson, { ...result, action: 'flash', mode, logs }, (res) => {
        console.log(res.success ? 'flash 完成。' : 'flash 未完成。');
      });
      return;
    }

    if (values['dry-run']) {
      const cmd = previewAuxCommand(command, config);
      outputResult(asJson, { dryRun: true, ...cmd }, (res) => {
        console.log(`[dry-run] action=${res.action} mode=${res.mode}`);
        console.log(`可执行文件: ${res.executable}`);
        console.log(`参数列表: ${res.args.join(' ')}`);
      });
      return;
    }

    const logs = [];
    const result = await runAuxAction(command, {
      ...config,
      dryRun: false,
      onLog: ({ text, level }) => {
        logs.push({ level, text });
        if (!asJson) {
          console.log(`[${level}] ${text}`);
        }
      },
      onProgress: ({ percent, detail }) => {
        if (!asJson) {
          console.log(`[progress ${percent}%] ${detail}`);
        }
      },
    });
    outputResult(asJson, { ...result, logs }, (res) => {
      console.log(res.success ? `${command} 完成。` : `${command} 未完成。`);
    });
    return;
  }

  if (command === 'diff') {
    const [oldFile, newFile] = positionals;
    if (!oldFile || !newFile) {
      throw new Error('diff 需要提供 <oldFile> <newFile>');
    }
    const pageSize = values['page-size'] ? Number(values['page-size']) : 1024;
    const report = diffFirmwareFiles(oldFile, newFile, { pageSize });
    outputResult(asJson, report, (r) => {
      console.log(`对比: ${r.oldPath} (${r.oldSize}B) -> ${r.newPath} (${r.newSize}B)`);
      console.log(`变更字节: ${r.changedBytes} | 脏页: [${r.dirtyPages.join(', ')}] (${r.dirtyPageCount}/${r.totalPages}) | 节省率: ${(r.flashSaveRatio * 100).toFixed(1)}%`);
    });
    return;
  }

  if (command === 'inspect-firmware') {
    const filePath = values.file || positionals[0];
    if (!filePath) {
      throw new Error('inspect-firmware 需要提供固件路径 <file> 或 --file <path>');
    }
    const report = inspectFirmwareFile(filePath);
    outputResult(asJson, report, (r) => {
      console.log(`固件: ${r.filePath} (${r.format})`);
      console.log(`大小: ${r.totalBytes} bytes | 分段: ${r.segmentCount} | 地址: ${r.minAddress || '-'} .. ${r.maxAddress || '-'}`);
      console.log(`SHA-256: ${r.sha256}`);
    });
    return;
  }

  if (command === 'batch') {
    if (!values.recipe) {
      throw new Error('batch 命令需要提供 --recipe <path>');
    }
    const recipe = JSON.parse(fs.readFileSync(values.recipe, 'utf8'));
    const logs = [];
    const summary = await runBatchRecipe(recipe, {
      dryRun: values['dry-run'],
      onLog: (entry) => {
        logs.push(entry);
        if (!asJson) {
          console.log(`[${entry.level || 'info'}] ${entry.text}`);
        }
      },
    });
    outputResult(asJson, { ...summary, logs }, (res) => {
      console.log(`配方 ${res.name}: ${res.ok ? '全部成功' : '存在失败'} (${res.completedSteps}/${res.totalSteps})`);
    });
    if (!summary.ok) {
      process.exitCode = 1;
    }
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
