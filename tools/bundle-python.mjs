#!/usr/bin/env node
/**
 * 便携 Windows Python Embeddable 打包脚本：
 * 将官方 Python Embeddable + 烧录依赖安装到 runtime/python/，
 * 或通过 --from <dir> 离线复制既有便携 Python 目录。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const DEFAULT_VERSION = '3.12.7';
const REQUIRED_PACKAGES = ['pyserial', 'intelhex', 'pyusb', 'libusb-package', 'stcgal', 'pyocd'];
const OPTIONAL_PACKAGES = ['esptool'];

function printHelp() {
  console.log(`Usage: node tools/bundle-python.mjs [options]

Options:
  -h, --help          Show this help message and exit
      --dry-run       Print installation plan as JSON without network or disk writes
      --from <dir>    Copy an existing local Python directory into target output (offline mode)
      --version <ver> Python embeddable version (default: ${DEFAULT_VERSION})
      --with-esptool  Include optional esptool package in installation plan
      --out <dir>     Target directory (default: runtime/python)
`);
}

function getPthFileName(version) {
  const match = String(version).match(/^(\d+)\.(\d+)/);
  if (!match) return 'python312._pth';
  return `python${match[1]}${match[2]}._pth`;
}

export function patchPthContent(rawContent) {
  const lines = rawContent.split(/\r?\n/);
  let changed = false;
  const updated = lines.map((line) => {
    if (/^\s*#\s*import\s+site\s*$/.test(line)) {
      changed = true;
      return 'import site';
    }
    return line;
  });
  if (!changed && !updated.some((line) => /^\s*import\s+site\s*$/.test(line))) {
    updated.push('import site');
  }
  return `${updated.join('\r\n').replace(/(\r\n)+$/, '')}\r\n`;
}

async function downloadToFile(url, destPath) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`下载失败 (${res.status} ${res.statusText}): ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(destPath, buf);
}

async function patchPthInDir(targetDir, version) {
  const entries = await readdir(targetDir);
  const pthFiles = entries.filter((name) => /^python\d+\._pth$/i.test(name));
  const candidates = pthFiles.length > 0 ? pthFiles : [getPthFileName(version)];

  for (const name of candidates) {
    const fullPath = path.join(targetDir, name);
    if (!fs.existsSync(fullPath)) continue;
    const raw = await readFile(fullPath, 'utf8');
    await writeFile(fullPath, patchPthContent(raw), 'utf8');
  }
}

async function run() {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      'dry-run': { type: 'boolean', default: false },
      from: { type: 'string' },
      version: { type: 'string', default: DEFAULT_VERSION },
      'with-esptool': { type: 'boolean', default: false },
      out: { type: 'string', default: 'runtime/python' },
    },
    allowPositionals: false,
  });

  if (values.help) {
    printHelp();
    return 0;
  }

  const version = values.version || DEFAULT_VERSION;
  const targetDir = path.resolve(ROOT, values.out || 'runtime/python');
  const pthFile = getPthFileName(version);
  const packages = values['with-esptool']
    ? [...REQUIRED_PACKAGES, ...OPTIONAL_PACKAGES]
    : [...REQUIRED_PACKAGES];
  const embedZipUrl = `https://www.python.org/ftp/python/${version}/python-${version}-embed-amd64.zip`;

  const plan = {
    ok: true,
    dryRun: Boolean(values['dry-run']),
    mode: values.from ? 'offline-copy' : 'embeddable-download',
    version,
    targetDir,
    relativeTarget: path.relative(ROOT, targetDir).replace(/\\/g, '/'),
    sourceDir: values.from ? path.resolve(values.from) : null,
    embedZipUrl: values.from ? null : embedZipUrl,
    requiredPackages: REQUIRED_PACKAGES,
    optionalPackages: OPTIONAL_PACKAGES,
    selectedPackages: packages,
    withEsptool: Boolean(values['with-esptool']),
    pthPatch: {
      file: pthFile,
      action: 'uncomment "import site"',
    },
  };

  if (values['dry-run']) {
    console.log(JSON.stringify(plan, null, 2));
    return 0;
  }

  if (values.from) {
    const srcDir = path.resolve(values.from);
    if (!fs.existsSync(srcDir)) {
      throw new Error(`源 Python 目录不存在: ${srcDir}`);
    }
    const srcExe = path.join(srcDir, 'python.exe');
    if (!fs.existsSync(srcExe)) {
      throw new Error(`源目录缺少 python.exe: ${srcExe}`);
    }
    await rm(targetDir, { recursive: true, force: true });
    await mkdir(targetDir, { recursive: true });
    await cp(srcDir, targetDir, { recursive: true });
    await patchPthInDir(targetDir, version);
    console.log(JSON.stringify({ ...plan, copied: true }, null, 2));
    return 0;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'uf-bundle-py-'));
  try {
    const zipPath = path.join(tmpDir, `python-${version}-embed-amd64.zip`);
    const getPipPath = path.join(tmpDir, 'get-pip.py');

    await downloadToFile(embedZipUrl, zipPath);
    await rm(targetDir, { recursive: true, force: true });
    await mkdir(targetDir, { recursive: true });

    execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${targetDir.replace(/'/g, "''")}' -Force`,
      ],
      { stdio: 'inherit', windowsHide: true }
    );

    await patchPthInDir(targetDir, version);

    const pythonExe = path.join(targetDir, 'python.exe');
    await downloadToFile('https://bootstrap.pypa.io/get-pip.py', getPipPath);
    execFileSync(pythonExe, [getPipPath, '--no-warn-script-location'], {
      stdio: 'inherit',
      windowsHide: true,
    });
    execFileSync(
      pythonExe,
      ['-m', 'pip', 'install', '--no-warn-script-location', ...packages],
      { stdio: 'inherit', windowsHide: true }
    );

    console.log(JSON.stringify({ ...plan, installed: true, pythonExe }, null, 2));
    return 0;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  run()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(err.message || err);
      process.exitCode = 1;
    });
}
