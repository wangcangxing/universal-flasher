#!/usr/bin/env node
/**
 * Universal MCU Flasher MCP Server (stdio JSON-RPC 2.0)
 * 零第三方依赖标准 MCP 服务端，可直接接入 Codex CLI、Claude Code、Antigravity 等支持 MCP 的平台。
 *
 * 约定：stdout 仅用于 JSON-RPC 协议帧，诊断信息一律输出到 stderr。
 */
import readline from 'node:readline';
import { getSerialPorts, getSwdProbes } from '../main/serial-scanner.js';
import { MODES_META, createFlasher, previewFlashCommand } from '../main/flasher/flasher-registry.js';
import { checkEnvironment } from '../main/env-doctor.js';

const SERVER_INFO = {
  name: 'universal-mcu-flasher',
  version: '0.1.0',
};

const PROTOCOL_VERSION = '2024-11-05';

const TOOLS = [
  {
    name: 'list_flasher_modes',
    description: '列出 Universal MCU Flasher 支持的所有单片机烧录模式、底层引擎及参数说明。',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'check_environment',
    description: '检查本机 Python 解释器与 6 大烧录引擎（stcgal/pyocd/stm32loader/esptool/wchisp/avrdude）的就绪状态与版本号。',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'scan_serial_ports',
    description: '扫描当前 Windows 主机可用的串口（已过滤蓝牙虚拟串口），返回 COM 端口号与设备名。',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'scan_swd_probes',
    description: '扫描当前连接的 CMSIS-DAP / DAPLink / ST-Link 等 SWD 调试烧录探针。',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'flash_firmware',
    description:
      '向目标单片机烧录固件 (.hex / .bin)。支持 c51、stm32-swd、stm32-isp、esp、wch、avr。' +
      '可设置 dryRun=true 仅预演底层命令行而不实际触碰硬件。',
    inputSchema: {
      type: 'object',
      required: ['mode', 'filePath'],
      properties: {
        mode: {
          type: 'string',
          enum: ['c51', 'stm32-swd', 'stm32-isp', 'esp', 'wch', 'avr'],
          description: '烧录模式',
        },
        filePath: { type: 'string', description: '待烧录的 .hex 或 .bin 固件绝对路径' },
        port: { type: 'string', description: '串口名称（如 COM3），串口烧录模式必填' },
        baud: { type: 'number', description: '通信波特率（如 115200 / 460800）' },
        target: { type: 'string', description: '芯片型号/协议/系列（如 stm32f103rc / esp32s3 / m328p / stc15 / F1）' },
        address: { type: 'string', description: '加载基址（如 0x0 / 0x10000 / 0x08000000）' },
        transport: { type: 'string', enum: ['usb', 'serial'], description: 'WCH 传输层（usb 或 serial）' },
        programmer: { type: 'string', description: 'AVR 编程器协议（arduino / wiring / usbasp / stk500v1）' },
        probeId: { type: 'string', description: 'SWD 探针 ID（可选）' },
        dryRun: { type: 'boolean', description: '若为 true，仅预演并校验参数与命令，不执行真实写入' },
      },
    },
  },
];

function sendMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function sendResult(id, result) {
  sendMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  sendMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

async function handleToolCall(name, args = {}) {
  if (name === 'list_flasher_modes') {
    return {
      content: [{ type: 'text', text: JSON.stringify(MODES_META, null, 2) }],
    };
  }

  if (name === 'check_environment') {
    const report = await checkEnvironment();
    return {
      content: [{ type: 'text', text: JSON.stringify(report, null, 2) }],
    };
  }

  if (name === 'scan_serial_ports') {
    const ports = await getSerialPorts();
    return {
      content: [{ type: 'text', text: JSON.stringify(ports, null, 2) }],
    };
  }

  if (name === 'scan_swd_probes') {
    const probes = await getSwdProbes();
    return {
      content: [{ type: 'text', text: JSON.stringify(probes, null, 2) }],
    };
  }

  if (name === 'flash_firmware') {
    const config = {
      ...args,
      protocol: args.target,
      family: args.target,
      chip: args.target,
      part: args.target,
      baseAddress: args.address,
    };

    if (args.dryRun) {
      const preview = previewFlashCommand(config);
      return {
        content: [{ type: 'text', text: JSON.stringify({ dryRun: true, mode: args.mode, ...preview }, null, 2) }],
      };
    }

    const flasher = createFlasher(args.mode);
    const logs = [];
    flasher.on('log', (entry) => logs.push(entry));
    const result = await flasher.flash(config);
    return {
      content: [{ type: 'text', text: JSON.stringify({ ...result, logs }, null, 2) }],
    };
  }

  throw new Error(`未知工具: ${name}`);
}

async function handleRequest(line) {
  const trimmed = line.trim();
  if (!trimmed) return;

  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    sendError(null, -32700, 'Parse error');
    return;
  }

  const { id, method, params } = req;

  // 通知消息没有 id，无需回包
  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === 'initialize') {
      sendResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      });
      return;
    }

    if (method === 'ping') {
      sendResult(id, {});
      return;
    }

    if (method === 'tools/list') {
      sendResult(id, { tools: TOOLS });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      try {
        const result = await handleToolCall(toolName, toolArgs);
        sendResult(id, result);
      } catch (err) {
        sendResult(id, {
          content: [{ type: 'text', text: `Tool error: ${err.message}` }],
          isError: true,
        });
      }
      return;
    }

    sendError(id, -32601, `Method not found: ${method}`);
  } catch (err) {
    sendError(id, -32603, err.message);
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  handleRequest(line);
});
process.stderr.write(`${SERVER_INFO.name} ${SERVER_INFO.version} MCP server ready on stdio\n`);
