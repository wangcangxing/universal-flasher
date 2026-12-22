#!/usr/bin/env node
/**
 * 将 Universal MCU Flasher 打包为绿色免安装 Windows 可执行程序：
 * 输出目录: dist/Universal-MCU-Flasher-win32-x64/Universal-MCU-Flasher.exe
 * 并同时附带 flasher-cli.cmd 与 flasher-mcp.cmd（基于 ELECTRON_RUN_AS_NODE=1，零 Node 依赖）。
 */
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ELECTRON_DIST = path.join(ROOT, 'node_modules', 'electron', 'dist');
const OUT_DIR = path.join(ROOT, 'dist', 'Universal-MCU-Flasher-win32-x64');
const APP_DIR = path.join(OUT_DIR, 'resources', 'app');

if (!fs.existsSync(ELECTRON_DIST)) {
  console.error(`未找到 Electron dist 目录: ${ELECTRON_DIST}`);
  process.exit(1);
}

await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });

// 1. 复制 Electron 运行时并重命名主 exe
await cp(ELECTRON_DIST, OUT_DIR, { recursive: true });
const oldExe = path.join(OUT_DIR, 'electron.exe');
const newExe = path.join(OUT_DIR, 'Universal-MCU-Flasher.exe');
await rename(oldExe, newExe);

// 2. 移除默认占位 default_app.asar
const defaultAsar = path.join(OUT_DIR, 'resources', 'default_app.asar');
await rm(defaultAsar, { force: true });

// 3. 复制应用源码与清单（不捆绑任何 GPL 第三方二进制，内置自研纯脚本引擎）
await mkdir(APP_DIR, { recursive: true });
await cp(path.join(ROOT, 'src'), path.join(APP_DIR, 'src'), { recursive: true });
await cp(path.join(ROOT, 'README.md'), path.join(APP_DIR, 'README.md'));
await cp(path.join(ROOT, 'LICENSE'), path.join(APP_DIR, 'LICENSE'));

// 3a. 复制应用图标资源 assets/（若存在）
const srcAssets = path.join(ROOT, 'assets');
let assetsCopied = false;
if (fs.existsSync(srcAssets)) {
  await cp(srcAssets, path.join(APP_DIR, 'assets'), { recursive: true });
  assetsCopied = true;
}

// 3b. 自动检测并复制便携 Python runtime/python/（若存在）
const srcRuntimePython = path.join(ROOT, 'runtime', 'python');
let bundledPython = false;
if (fs.existsSync(srcRuntimePython)) {
  await cp(srcRuntimePython, path.join(APP_DIR, 'runtime', 'python'), { recursive: true });
  bundledPython = true;
}

// 3c. 可选：若本地存在 rcedit 与 assets/icon.ico，则内嵌 EXE 图标（不存在则静默跳过）
const iconIcoPath = path.join(srcAssets, 'icon.ico');
const rceditCandidates = [
  path.join(ROOT, 'tools', 'bin', 'rcedit-x64.exe'),
  path.join(ROOT, 'tools', 'bin', 'rcedit.exe'),
  path.join(ROOT, 'node_modules', '.bin', 'rcedit.exe'),
  path.join(ROOT, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe'),
  path.join(ROOT, 'node_modules', 'rcedit', 'bin', 'rcedit.exe'),
];
const rceditBin = rceditCandidates.find((p) => fs.existsSync(p)) || null;
let iconEmbedded = false;
if (rceditBin && fs.existsSync(iconIcoPath)) {
  execFileSync(rceditBin, [newExe, '--set-icon', iconIcoPath], {
    windowsHide: true,
    stdio: 'ignore',
  });
  iconEmbedded = true;
}

const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
delete pkg.devDependencies;
await writeFile(path.join(APP_DIR, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

// 4. 生成免 Node 环境的 CLI / MCP 包装脚本（利用 ELECTRON_RUN_AS_NODE=1）
const cliCmd = [
  '@echo off',
  'setlocal',
  'set ELECTRON_RUN_AS_NODE=1',
  '"%~dp0Universal-MCU-Flasher.exe" "%~dp0resources\\app\\src\\cli\\flasher-cli.js" %*',
  '',
].join('\r\n');

const mcpCmd = [
  '@echo off',
  'setlocal',
  'set ELECTRON_RUN_AS_NODE=1',
  '"%~dp0Universal-MCU-Flasher.exe" "%~dp0resources\\app\\src\\mcp\\mcp-server.js" %*',
  '',
].join('\r\n');

await writeFile(path.join(OUT_DIR, 'flasher-cli.cmd'), cliCmd, 'utf8');
await writeFile(path.join(OUT_DIR, 'flasher-mcp.cmd'), mcpCmd, 'utf8');

console.log(JSON.stringify({
  ok: true,
  outputDir: OUT_DIR,
  exe: newExe,
  assetsCopied,
  bundledPython,
  iconEmbedded,
  cliWrapper: path.join(OUT_DIR, 'flasher-cli.cmd'),
  mcpWrapper: path.join(OUT_DIR, 'flasher-mcp.cmd'),
}, null, 2));
