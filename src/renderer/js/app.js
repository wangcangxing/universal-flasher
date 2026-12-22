// 状态变量
let currentMode = 'c51';
let selectedFilePath = '';
let isFlashing = false;
let isMonitorRunning = false;

// DOM 元素
const tabBtns = document.querySelectorAll('.tab-btn');
const safetyBanner = document.getElementById('safetyBanner');
const portGroup = document.getElementById('portGroup');
const probeGroup = document.getElementById('probeGroup');
const baudGroup = document.getElementById('baudGroup');
const chipFamilyGroup = document.getElementById('chipFamilyGroup');
const chipFamilyLabel = document.getElementById('chipFamilyLabel');
const chipFamilySelect = document.getElementById('chipFamilySelect');
const extraSelectGroup = document.getElementById('extraSelectGroup');
const extraSelectLabel = document.getElementById('extraSelectLabel');
const extraSelect = document.getElementById('extraSelect');

const portSelect = document.getElementById('portSelect');
const refreshPortsBtn = document.getElementById('refreshPortsBtn');
const probeSelect = document.getElementById('probeSelect');
const refreshProbesBtn = document.getElementById('refreshProbesBtn');
const baudSelect = document.getElementById('baudSelect');

const fileDropzone = document.getElementById('fileDropzone');
const selectedFileInfo = document.getElementById('selectedFileInfo');

const statusMessage = document.getElementById('statusMessage');
const progressPercent = document.getElementById('progressPercent');
const progressBar = document.getElementById('progressBar');
const headerStatusText = document.getElementById('headerStatusText');
const statusDot = document.querySelector('.status-dot');

const startFlashBtn = document.getElementById('startFlashBtn');
const probeInfoBtn = document.getElementById('probeInfoBtn');
const eraseFlashBtn = document.getElementById('eraseFlashBtn');
const readFlashBtn = document.getElementById('readFlashBtn');
const cancelFlashBtn = document.getElementById('cancelFlashBtn');
const clearLogBtn = document.getElementById('clearLogBtn');
let lastPortSignature = null;
let portPollTimer = null;
let isScanningPorts = false;
const logTerminal = document.getElementById('logTerminal');
const autoScrollCheck = document.getElementById('autoScrollCheck');
const tabConsoleBtn = document.getElementById('tabConsoleBtn');
const tabMonitorBtn = document.getElementById('tabMonitorBtn');
const serialMonitorPane = document.getElementById('serialMonitorPane');
const monitorBaudSelect = document.getElementById('monitorBaudSelect');
const monitorToggleBtn = document.getElementById('monitorToggleBtn');
const monitorClearBtn = document.getElementById('monitorClearBtn');
const monitorStatusBadge = document.getElementById('monitorStatusBadge');
const monitorTerminal = document.getElementById('monitorTerminal');
const monitorInput = document.getElementById('monitorInput');
const monitorLineEnding = document.getElementById('monitorLineEnding');
const monitorSendBtn = document.getElementById('monitorSendBtn');

// STM32 高级参数（仅在 stm32 模式显示）
const advancedGroup = document.getElementById('advancedGroup');
const baseAddressGroup = document.getElementById('baseAddressGroup');
const ispOptionsGroup = document.getElementById('ispOptionsGroup');
const baseAddressInput = document.getElementById('baseAddressInput');
const swapRtsDtrCheck = document.getElementById('swapRtsDtrCheck');
const resetActiveHighCheck = document.getElementById('resetActiveHighCheck');
const boot0ActiveLowCheck = document.getElementById('boot0ActiveLowCheck');

// C51 高级参数（参照 PZ-ISP / STC-ISP：握手波特率、IRC 频率、EEPROM）
const c51AdvancedGroup = document.getElementById('c51AdvancedGroup');
const handshakeSelect = document.getElementById('handshakeSelect');
const trimInput = document.getElementById('trimInput');
const selectEepromBtn = document.getElementById('selectEepromBtn');
const eepromFileInfo = document.getElementById('eepromFileInfo');
const clearEepromBtn = document.getElementById('clearEepromBtn');
let selectedEepromFile = '';

// 模式预设定义
const MODE_CONFIGS = {
  'c51': {
    bannerClass: 'tip',
    bannerIcon: '💡',
    bannerText: '<strong>冷启动提示：</strong>点击烧录后，若单片机已开机通电，请关闭单片机电源后重新打开（冷启动），以触发 ISP 握手通信。',
    familyLabel: 'STC 芯片协议版本',
    families: [
      { value: 'auto', text: 'auto (自动识别全系列 STC)' },
      { value: 'stc89', text: 'stc89 (STC89C51/52RC, 89LE, 90C系列)' },
      { value: 'stc12', text: 'stc12 (STC12C5A60S2, 12C2052系列)' },
      { value: 'stc15', text: 'stc15 (STC15W408AS, 15F2K60S2系列)' },
      { value: 'stc8', text: 'stc8 (STC8A8K, 8F, 8G, 8H系列)' },
    ],
    showPort: true,
    showProbe: false,
    showBaud: true,
    defaultBaud: '115200'
  },
  'stm32-swd': {
    bannerClass: 'tip',
    bannerIcon: '💡',
    bannerText: '<strong>SWD 连线提示：</strong>请用 CMSIS-DAP 或 ST-Link 仿真器连接 <strong>SWDIO、SWCLK、GND、3.3V</strong>，免拨动 BOOT 引脚直接烧录。',
    familyLabel: '目标 STM32 芯片型号',
    families: [
      { value: 'stm32f103rc', text: 'STM32F103RC (256KB)' },
      { value: 'stm32f412xe', text: 'STM32F412XE' },
      { value: 'stm32f412xg', text: 'STM32F412XG' },
      { value: 'stm32f429xi', text: 'STM32F429XI' },
      { value: 'cortex_m', text: 'Generic Cortex-M' },
    ],
    showPort: false,
    showProbe: true,
    showBaud: false,
  },
  'stm32-isp': {
    bannerClass: 'warn',
    bannerIcon: '⚠️',
    bannerText: '<strong>硬件电平与BOOT引脚警告：</strong>STM32 严格为 3.3V 芯片，<strong>请务必确认 USB 串口模块跳线帽已拨至 3.3V</strong>！并将 <strong>BOOT0 置 1，BOOT1 置 0</strong> 后按一次复位键。',
    familyLabel: 'STM32 系列 (Family)',
    families: [
      { value: 'F1', text: 'STM32F1 系列 (F103, F101, F105, F107)' },
      { value: 'F4', text: 'STM32F4 系列 (F401, F407, F411)' },
      { value: 'G0', text: 'STM32G0 系列' },
      { value: 'L0', text: 'STM32L0 系列 (超低功耗)' },
    ],
    showPort: true,
    showProbe: false,
    showBaud: true,
    defaultBaud: '115200'
  },
  'esp': {
    bannerClass: 'tip',
    bannerIcon: '📡',
    bannerText: '<strong>ESP 下载提示：</strong>大多数开发板支持自动进入下载模式；若一直卡在 Connecting...，请<strong>按住 BOOT(IO0) 键不放，短按一次 EN(RST)</strong> 后松开。3.3V 供电芯片切勿接 5V TTL！',
    familyLabel: 'ESP 芯片型号',
    families: [
      { value: 'auto', text: 'auto (自动识别 ESP 系列)' },
      { value: 'esp32', text: 'ESP32 (经典双核)' },
      { value: 'esp32s3', text: 'ESP32-S3' },
      { value: 'esp32c3', text: 'ESP32-C3 (RISC-V)' },
      { value: 'esp32c6', text: 'ESP32-C6' },
      { value: 'esp32s2', text: 'ESP32-S2' },
      { value: 'esp8266', text: 'ESP8266' },
    ],
    showPort: true,
    showProbe: false,
    showBaud: true,
    defaultBaud: '460800'
  },
  'wch': {
    bannerClass: 'tip',
    bannerIcon: '🦀',
    bannerText: '<strong>沁恒 ISP 提示：</strong>USB ISP 模式请先<strong>按住 BOOT 键再插入 USB</strong>（需 WinUSB 或 CH375 驱动）；串口 ISP 模式请接串口并确保 BOOT 引脚有效。',
    familyLabel: '目标芯片家族 (自动识别)',
    families: [
      { value: 'ch32', text: 'CH32V / CH32F / CH5xx 全系 (wchisp 自动识别)' },
    ],
    extraLabel: '传输方式 (Transport)',
    extras: [
      { value: 'usb', text: 'USB ISP (直连芯片原生 USB，推荐)' },
      { value: 'serial', text: '串口 ISP (通过 USB-TTL 模块)' },
    ],
    showPort: false,
    showProbe: false,
    showBaud: false,
    defaultBaud: '115200'
  },
  'avr': {
    bannerClass: 'tip',
    bannerIcon: '♾️',
    bannerText: '<strong>AVR / Arduino 提示：</strong>Arduino UNO 选 <code>arduino</code> + 115200；老款 Nano Bootloader 请切至 <code>57600</code>；使用 USBasp 编程器无需选择 COM 口。',
    familyLabel: 'AVR 芯片型号 (Part)',
    families: [
      { value: 'm328p', text: 'ATmega328P (Arduino UNO / Nano)' },
      { value: 'm2560', text: 'ATmega2560 (Arduino Mega 2560)' },
      { value: 'm32u4', text: 'ATmega32U4 (Leonardo / Pro Micro)' },
      { value: 'm16', text: 'ATmega16' },
      { value: 'm8', text: 'ATmega8' },
      { value: 't85', text: 'ATtiny85' },
    ],
    extraLabel: '编程器协议 (Programmer)',
    extras: [
      { value: 'arduino', text: 'arduino (UNO / Nano 串口 Bootloader)' },
      { value: 'wiring', text: 'wiring (Mega 2560 串口 Bootloader)' },
      { value: 'usbasp', text: 'usbasp (USBasp 硬件编程器，免串口)' },
      { value: 'stk500v1', text: 'stk500v1 (通用串口 ISP)' },
    ],
    showPort: true,
    showProbe: false,
    showBaud: true,
    defaultBaud: '115200'
  }
};

let savedConfig = { lastMode: 'c51', modeSettings: {}, recentFiles: [] };

const recentFilesBar = document.getElementById('recentFilesBar');
const recentFilesSelect = document.getElementById('recentFilesSelect');
const openDoctorBtn = document.getElementById('openDoctorBtn');
const doctorModal = document.getElementById('doctorModal');
const closeDoctorBtn = document.getElementById('closeDoctorBtn');
const recheckDoctorBtn = document.getElementById('recheckDoctorBtn');
const doctorBody = document.getElementById('doctorBody');
const doctorSummary = document.getElementById('doctorSummary');

function renderRecentFiles(files = []) {
  if (!recentFilesBar || !recentFilesSelect) return;
  if (!files || files.length === 0) {
    recentFilesBar.classList.add('hidden');
    recentFilesSelect.innerHTML = '';
    return;
  }
  recentFilesBar.classList.remove('hidden');
  recentFilesSelect.innerHTML = '<option value="">-- 选择历史固件 --</option>';
  for (const f of files) {
    const opt = document.createElement('option');
    opt.value = f;
    opt.textContent = f;
    recentFilesSelect.appendChild(opt);
  }
}

function persistCurrentModeState(extraPatch = {}) {
  if (!window.flasherApi?.saveConfig) return;
  const modeSettings = {
    [currentMode]: {
      chipFamily: chipFamilySelect.value,
      baud: baudSelect.value,
      extra: extraSelect.value,
      baseAddress: baseAddressInput?.value || '',
    },
  };
  window.flasherApi.saveConfig({ lastMode: currentMode, modeSettings, ...extraPatch }).then((next) => {
    if (next) {
      savedConfig = next;
      renderRecentFiles(next.recentFiles);
    }
  }).catch(() => {});
}

async function runDoctorModal() {
  if (!doctorModal || !window.flasherApi?.checkEnvironment) return;
  doctorModal.classList.remove('hidden');
  doctorBody.innerHTML = '<div class="doctor-loading">正在探测本机 Python 与各芯片烧录引擎...</div>';
  doctorSummary.textContent = '';
  try {
    const report = await window.flasherApi.checkEnvironment();
    doctorBody.innerHTML = '';
    for (const tool of report.tools) {
      const item = document.createElement('div');
      item.className = 'doctor-item';

      const info = document.createElement('div');
      const nameEl = document.createElement('div');
      nameEl.className = 'doctor-item-name';
      nameEl.textContent = tool.name || '';
      const pathEl = document.createElement('div');
      pathEl.className = 'doctor-item-path';
      pathEl.textContent = tool.path || '';
      info.appendChild(nameEl);
      info.appendChild(pathEl);

      const badge = document.createElement('span');
      badge.className = `doctor-badge ${tool.ok ? 'ok' : 'fail'}`;
      badge.textContent = tool.ok ? `✔ ${tool.detail || 'OK'}` : '✘ 不可用';

      item.appendChild(info);
      item.appendChild(badge);
      doctorBody.appendChild(item);
    }
    doctorSummary.textContent = `检测完成：${report.readyCount} / ${report.totalCount} 项烧录引擎已就绪`;
  } catch (err) {
    doctorBody.innerHTML = '';
    const errDiv = document.createElement('div');
    errDiv.className = 'log-line error';
    errDiv.textContent = `检测失败: ${err.message}`;
    doctorBody.appendChild(errDiv);
  }
}

// 切换模式
function switchMode(mode) {
  currentMode = mode;
  const cfg = MODE_CONFIGS[mode];

  // 更新标签样式
  tabBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });

  // 更新横幅
  safetyBanner.className = `safety-banner ${cfg.bannerClass}`;
  safetyBanner.innerHTML = `<span class="banner-icon">${cfg.bannerIcon}</span><div class="banner-content">${cfg.bannerText}</div>`;

  // 显隐控件
  portGroup.classList.toggle('hidden', !cfg.showPort);
  probeGroup.classList.toggle('hidden', !cfg.showProbe);
  baudGroup.classList.toggle('hidden', !cfg.showBaud);

  // STM32 / ESP 高级参数：按模式显示对应子项
  const showAdvanced = mode === 'stm32-swd' || mode === 'stm32-isp' || mode === 'esp';
  advancedGroup.classList.toggle('hidden', !showAdvanced);
  baseAddressGroup.classList.toggle('hidden', mode !== 'stm32-swd' && mode !== 'esp');
  ispOptionsGroup.classList.toggle('hidden', mode !== 'stm32-isp');
  baseAddressInput.placeholder = mode === 'esp'
    ? '默认 0x0 (App 单镜像常用 0x10000)'
    : '留空则使用 Flash 起始地址 (如 0x08000000)';

  // 附加选择框 (WCH 传输层 / AVR 编程器)
  if (cfg.extras) {
    extraSelectGroup.classList.remove('hidden');
    extraSelectLabel.textContent = cfg.extraLabel;
    extraSelect.innerHTML = '';
    cfg.extras.forEach(item => {
      const opt = document.createElement('option');
      opt.value = item.value;
      opt.textContent = item.text;
      extraSelect.appendChild(opt);
    });
  } else {
    extraSelectGroup.classList.add('hidden');
    extraSelect.innerHTML = '';
  }

  // C51 高级参数：仅 c51 模式显示
  if (c51AdvancedGroup) c51AdvancedGroup.classList.toggle('hidden', mode !== 'c51');

  // 芯片型号下拉框
  chipFamilyLabel.textContent = cfg.familyLabel;
  chipFamilySelect.innerHTML = '';
  cfg.families.forEach(item => {
    const opt = document.createElement('option');
    opt.value = item.value;
    opt.textContent = item.text;
    chipFamilySelect.appendChild(opt);
  });

  if (cfg.showBaud && cfg.defaultBaud) {
    baudSelect.value = cfg.defaultBaud;
  }

  // 恢复该模式上次保存的参数
  const remembered = savedConfig.modeSettings?.[mode];
  if (remembered) {
    if (remembered.chipFamily && [...chipFamilySelect.options].some(o => o.value === remembered.chipFamily)) {
      chipFamilySelect.value = remembered.chipFamily;
    }
    if (remembered.baud && cfg.showBaud && [...baudSelect.options].some(o => o.value === remembered.baud)) {
      baudSelect.value = remembered.baud;
    }
    if (remembered.extra && cfg.extras && [...extraSelect.options].some(o => o.value === remembered.extra)) {
      extraSelect.value = remembered.extra;
    }
    if (remembered.baseAddress && baseAddressInput) {
      baseAddressInput.value = remembered.baseAddress;
    }
  }

  // 扫描对应外设
  if (cfg.showPort) {
    scanPorts();
  }
  if (cfg.showProbe) {
    scanProbes();
  }

  updateReadFlashButtonState(isFlashing);

  appendLog(`已切换至: ${tabBtns.length ? document.querySelector(`.tab-btn[data-mode="${mode}"]`).textContent.trim() : mode}`, 'info');
}

// 扫描串口（quiet=true 时用于后台热插拔轮询，仅在端口列表变化时刷新 DOM）
function renderPortOptions(ports, preferredPort = '') {
  portSelect.innerHTML = '';
  if (!ports || ports.length === 0) {
    portSelect.innerHTML = '<option value="">未检测到串口设备 (请插入 USB 转串口模块)</option>';
    return;
  }

  ports.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.port;
    opt.textContent = `${p.port} - ${p.name}`;
    portSelect.appendChild(opt);
  });

  if (preferredPort && ports.some(p => p.port === preferredPort)) {
    portSelect.value = preferredPort;
    return;
  }

  // 优先匹配 CH340 / CP2102 / FTDI 等下载器常见特征
  const preferred = ports.find(p => /ch340|cp210|ftdi|usb-serial|uart/i.test(p.name));
  if (preferred) {
    portSelect.value = preferred.port;
  }
}

function isPortVisibleForCurrentMode() {
  const cfg = MODE_CONFIGS[currentMode];
  if (!cfg) return false;
  if (currentMode === 'wch') return extraSelect.value === 'serial';
  if (currentMode === 'avr') return extraSelect.value !== 'usbasp';
  return Boolean(cfg.showPort);
}

async function scanPorts({ quiet = false } = {}) {
  if (quiet && isScanningPorts) return;
  isScanningPorts = true;
  const previousPort = portSelect.value;
  if (!quiet) {
    portSelect.innerHTML = '<option value="">正在扫描可用 COM 端口...</option>';
  }
  try {
    const ports = await window.flasherApi.scanPorts();
    const signature = (ports || []).map(p => `${p.port}:${p.name}`).join('|');
    if (quiet && signature === lastPortSignature) {
      return;
    }
    const hadPreviousSignature = lastPortSignature !== null;
    lastPortSignature = signature;
    renderPortOptions(ports, previousPort);
    if (quiet && hadPreviousSignature) {
      const summary = ports && ports.length > 0 ? ports.map(p => p.port).join(', ') : '无可用串口';
      appendLog(`检测到串口热插拔变化，已自动刷新: ${summary}`, 'info');
    }
  } catch (err) {
    if (!quiet) {
      portSelect.innerHTML = `<option value="">端口扫描失败: ${err.message}</option>`;
    }
  } finally {
    isScanningPorts = false;
  }
}

function startPortHotPlugPolling() {
  if (portPollTimer) clearInterval(portPollTimer);
  portPollTimer = setInterval(() => {
    if (isFlashing || isMonitorRunning || document.hidden || !isPortVisibleForCurrentMode()) return;
    scanPorts({ quiet: true });
  }, 3000);
}

// 扫描 SWD 探针
async function scanProbes() {
  probeSelect.innerHTML = '<option value="">正在检测 CMSIS-DAP / ST-Link 探针...</option>';
  try {
    const probes = await window.flasherApi.scanSwdProbes();
    probeSelect.innerHTML = '<option value="">自动检测默认探针</option>';

    if (probes && probes.length > 0) {
      probes.forEach(probe => {
        const opt = document.createElement('option');
        opt.value = probe.uid || probe.name;
        opt.textContent = `${probe.name} (${probe.uid || probe.id})`;
        probeSelect.appendChild(opt);
      });
      probeSelect.selectedIndex = 1;
    }
  } catch (err) {
    probeSelect.innerHTML = `<option value="">探针检测出错: ${err.message}</option>`;
  }
}

// 选择固件文件
async function pickFile() {
  const file = await window.flasherApi.selectFirmwareFile();
  if (file) {
    setFirmwareFile(file);
  }
}

function setFirmwareFile(filePath) {
  selectedFilePath = filePath;
  selectedFileInfo.textContent = filePath;
  selectedFileInfo.title = filePath;
  appendLog(`已装载固件文件: ${filePath}`, 'info');
  persistCurrentModeState({ addRecentFile: filePath });
}

// 选择/清除 EEPROM 数据文件（STC 可与固件同时烧录，对应 stcgal 第二个位置参数）
async function pickEepromFile() {
  if (!window.flasherApi || typeof window.flasherApi.selectEepromFile !== 'function') {
    alert('当前环境不支持选择 EEPROM 文件。');
    return;
  }
  const file = await window.flasherApi.selectEepromFile();
  if (file) {
    selectedEepromFile = file;
    eepromFileInfo.textContent = file;
    eepromFileInfo.title = file;
    appendLog(`已装载 EEPROM 文件: ${file}`, 'info');
  }
}

function clearEepromFile() {
  selectedEepromFile = '';
  eepromFileInfo.textContent = '未选择（不烧录 EEPROM）';
  eepromFileInfo.title = '';
  appendLog('已清除 EEPROM 文件。', 'info');
}

// 添加日志
function appendLog(text, level = 'info') {
  const line = document.createElement('div');
  line.className = `log-line ${level}`;

  const timeStr = new Date().toLocaleTimeString();
  line.textContent = `[${timeStr}] ${text}`;

  logTerminal.appendChild(line);

  if (autoScrollCheck.checked) {
    logTerminal.scrollTop = logTerminal.scrollHeight;
  }
}

// 更新进度
function updateProgress(percent, text = '') {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  progressBar.style.width = `${p}%`;
  progressPercent.textContent = `${p}%`;
  if (text) {
    statusMessage.textContent = text;
  }
}

function updateReadFlashButtonState(busy = isFlashing) {
  if (!readFlashBtn) return;
  const unsupported = currentMode === 'c51' || currentMode === 'wch';
  readFlashBtn.disabled = busy || unsupported;
  readFlashBtn.title = unsupported
    ? 'STC 8051 / 沁恒 WCH ISP 协议不支持读取/备份 Flash'
    : '读取/备份目标芯片 Flash 到 .bin 文件';
}

// 状态切换 (就绪 / 烧录中 / 完成)
function setFlashingState(busy) {
  isFlashing = busy;
  startFlashBtn.disabled = busy;
  if (probeInfoBtn) probeInfoBtn.disabled = busy;
  if (eraseFlashBtn) eraseFlashBtn.disabled = busy;
  updateReadFlashButtonState(busy);
  cancelFlashBtn.disabled = !busy;

  if (busy) {
    statusDot.className = 'status-dot busy';
    headerStatusText.textContent = '操作执行中';
  } else {
    statusDot.className = 'status-dot ready';
    headerStatusText.textContent = '系统就绪';
  }
}

function buildActionConfig({ requireFile = true } = {}) {
  if (requireFile && !selectedFilePath) {
    alert('请先选择待烧录的 .hex 或 .bin 固件文件！');
    return null;
  }

  const config = {
    mode: currentMode,
    filePath: selectedFilePath,
    chipFamily: chipFamilySelect.value,
  };

  if (currentMode === 'c51') {
    if (!portSelect.value) {
      alert('未检测到有效串口，请先插入 USB 串口模块！');
      return null;
    }
    config.port = portSelect.value;
    config.baud = parseInt(baudSelect.value, 10) || 115200;
    config.protocol = chipFamilySelect.value;
    if (handshakeSelect && handshakeSelect.value) {
      config.handshake = parseInt(handshakeSelect.value, 10);
    }
    if (trimInput && trimInput.value.trim()) {
      config.trim = parseFloat(trimInput.value.trim());
    }
    if (selectedEepromFile) {
      config.eepromFile = selectedEepromFile;
    }
  } else if (currentMode === 'stm32-swd') {
    config.target = chipFamilySelect.value;
    config.probeId = probeSelect.value;
    const baseAddress = baseAddressInput.value.trim();
    if (baseAddress) {
      config.baseAddress = baseAddress;
    }
  } else if (currentMode === 'stm32-isp') {
    if (!portSelect.value) {
      alert('未检测到有效串口，请先插入 USB 串口模块！');
      return null;
    }
    config.port = portSelect.value;
    config.baud = parseInt(baudSelect.value, 10) || 115200;
    config.family = chipFamilySelect.value;
    config.swapRtsDtr = swapRtsDtrCheck.checked;
    config.resetActiveHigh = resetActiveHighCheck.checked;
    config.boot0ActiveLow = boot0ActiveLowCheck.checked;
  } else if (currentMode === 'esp') {
    if (!portSelect.value) {
      alert('未检测到有效串口，请先插入 USB 串口模块！');
      return null;
    }
    config.chip = chipFamilySelect.value;
    config.port = portSelect.value;
    config.baud = parseInt(baudSelect.value, 10) || 460800;
    config.address = baseAddressInput.value.trim() || '0x0';
  } else if (currentMode === 'wch') {
    const transport = extraSelect.value || 'usb';
    config.transport = transport;
    if (transport === 'serial') {
      if (!portSelect.value) {
        alert('WCH 串口 ISP 模式需要选择串口（COM口）！');
        return null;
      }
      config.port = portSelect.value;
      config.baud = baudSelect.value || '115200';
    }
  } else if (currentMode === 'avr') {
    const programmer = extraSelect.value || 'arduino';
    config.part = chipFamilySelect.value;
    config.programmer = programmer;
    if (programmer !== 'usbasp') {
      if (!portSelect.value) {
        alert('当前 AVR 编程器需要选择串口（COM口）！');
        return null;
      }
      config.port = portSelect.value;
      config.baud = parseInt(baudSelect.value, 10) || 115200;
    }
  }

  return config;
}

async function runDeviceAction(actionName, apiFn, initMessage, failMessage) {
  if (isFlashing) return;
  const config = buildActionConfig({ requireFile: actionName === 'flash' });
  if (!config) return;

  updateProgress(0, initMessage);
  setFlashingState(true);

  try {
    persistCurrentModeState();
    await apiFn(config);
  } catch (err) {
    statusDot.className = 'status-dot error';
    statusMessage.textContent = failMessage;
  } finally {
    setFlashingState(false);
  }
}

// 开始烧录
async function handleStartFlash() {
  return runDeviceAction('flash', (cfg) => window.flasherApi.startFlash(cfg), '正在初始化烧录任务...', '烧录失败');
}

// 探测芯片信息
async function handleProbeInfo() {
  return runDeviceAction('info', (cfg) => window.flasherApi.probeChipInfo(cfg), '正在探测芯片信息...', '探测失败');
}

// 擦除 Flash
async function handleEraseFlash() {
  if (isFlashing) return;
  if (!confirm('确认要擦除目标芯片 Flash 吗？此操作将清空芯片内现有程序！')) return;
  return runDeviceAction('erase', (cfg) => window.flasherApi.eraseFlash(cfg), '正在准备擦除 Flash...', '擦除失败');
}

// 备份 / 读取 Flash
async function handleReadFlash() {
  if (isFlashing || currentMode === 'c51' || currentMode === 'wch') return;
  const config = buildActionConfig({ requireFile: false });
  if (!config) return;

  const outFile = await window.flasherApi.selectBackupFile?.();
  if (!outFile) return;

  config.outFile = outFile;
  config.length = currentMode === 'avr' ? 32768 : 65536;

  updateProgress(0, '正在备份芯片 Flash...');
  setFlashingState(true);

  try {
    persistCurrentModeState();
    await window.flasherApi.readChipFlash(config);
  } catch (err) {
    statusDot.className = 'status-dot error';
    statusMessage.textContent = '备份失败';
  } finally {
    setFlashingState(false);
  }
}

// ---------- 双标签终端 & 轻量串口监视器 ----------
const MAX_MONITOR_LINES = 2000;
const LINE_ENDING_MAP = {
  crlf: '\r\n',
  lf: '\n',
  cr: '\r',
  none: '',
};

function switchTerminalTab(tab) {
  const showMonitor = tab === 'monitor';
  if (tabConsoleBtn) tabConsoleBtn.classList.toggle('active', !showMonitor);
  if (tabMonitorBtn) tabMonitorBtn.classList.toggle('active', showMonitor);
  if (logTerminal) logTerminal.classList.toggle('hidden', showMonitor);
  if (serialMonitorPane) serialMonitorPane.classList.toggle('hidden', !showMonitor);
}

function setMonitorUiState({ running, port = '', baud = '' } = {}) {
  isMonitorRunning = Boolean(running);
  if (monitorToggleBtn) {
    monitorToggleBtn.textContent = isMonitorRunning ? '⏹ 断开串口' : '🔌 连接串口';
    monitorToggleBtn.classList.toggle('connected', isMonitorRunning);
  }
  if (monitorBaudSelect) monitorBaudSelect.disabled = isMonitorRunning;
  if (monitorSendBtn) monitorSendBtn.disabled = !isMonitorRunning;
  if (monitorStatusBadge) {
    monitorStatusBadge.textContent = isMonitorRunning
      ? `已连接 ${port || ''} @ ${baud || ''}`.trim()
      : '未连接';
    monitorStatusBadge.classList.toggle('connected', isMonitorRunning);
  }
}

function appendMonitorLine(data) {
  if (!monitorTerminal) return;
  const lineEl = document.createElement('div');
  const level = data?.kind === 'error' ? 'error' : (data?.kind === 'warn' ? 'warn' : 'info');
  lineEl.className = `log-line ${level}`;
  const text = typeof data === 'string' ? data : (data?.line ?? data?.text ?? '');
  lineEl.textContent = text;
  monitorTerminal.appendChild(lineEl);

  while (monitorTerminal.childElementCount > MAX_MONITOR_LINES) {
    monitorTerminal.removeChild(monitorTerminal.firstElementChild);
  }

  if (autoScrollCheck?.checked) {
    monitorTerminal.scrollTop = monitorTerminal.scrollHeight;
  }
}

async function handleToggleMonitor() {
  if (!window.flasherApi?.startSerialMonitor) return;
  if (isMonitorRunning) {
    await window.flasherApi.stopSerialMonitor();
    setMonitorUiState({ running: false });
    appendMonitorLine({ text: '[串口监视器] 已手动断开连接。', kind: 'info' });
    return;
  }

  if (isFlashing) {
    appendMonitorLine({ text: '[串口监视器] 正在烧录或执行芯片操作，请稍候再连接。', kind: 'warn' });
    return;
  }

  const port = portSelect?.value?.trim();
  if (!port) {
    alert('请先在上方选择有效的通讯端口 (COM口)！');
    return;
  }
  const baud = parseInt(monitorBaudSelect?.value, 10) || 115200;
  const res = await window.flasherApi.startSerialMonitor({ port, baud });
  if (res && res.success === false) {
    setMonitorUiState({ running: false });
    appendMonitorLine({ text: `[串口监视器] 连接失败: ${res.error}`, kind: 'error' });
    return;
  }
  setMonitorUiState({ running: true, port: res?.port || port, baud: res?.baud || baud });
  appendMonitorLine({ text: `[串口监视器] 已连接 ${port} (${baud} bps)`, kind: 'info' });
}

async function handleSendSerial() {
  if (!isMonitorRunning || !window.flasherApi?.sendSerialData) return;
  const text = monitorInput?.value ?? '';
  const lineEndingKey = monitorLineEnding?.value ?? 'crlf';
  const lineEnding = Object.prototype.hasOwnProperty.call(LINE_ENDING_MAP, lineEndingKey)
    ? LINE_ENDING_MAP[lineEndingKey]
    : '\r\n';
  const res = await window.flasherApi.sendSerialData(text, { lineEnding });
  if (res && res.success === false) {
    appendMonitorLine({ text: `[发送失败] ${res.error}`, kind: 'error' });
    return;
  }
  if (monitorInput) {
    monitorInput.value = '';
    monitorInput.focus();
  }
}

// 中止烧录
async function handleCancelFlash() {
  if (!isFlashing) return;
  cancelFlashBtn.disabled = true;
  await window.flasherApi.cancelFlash();
}

// ---------- 批量烧录 / 固件校验 ----------

function batchOut(text) {
  const box = document.getElementById('batchResultOutput');
  if (box) box.textContent = String(text ?? '');
}

function openBatchModal() {
  document.getElementById('batchModal')?.classList.remove('hidden');
}

function closeBatchModal() {
  document.getElementById('batchModal')?.classList.add('hidden');
}

async function pickBatchRecipe() {
  try {
    const picked = await window.flasherApi.selectBatchRecipeFile();
    if (!picked) return;
    const input = document.getElementById('batchRecipeInput');
    if (input) input.value = picked.text;
    const label = document.getElementById('batchRecipePath');
    if (label) label.textContent = picked.path;
  } catch (err) {
    batchOut(`读取配方失败: ${err.message}`);
  }
}

async function handleStartBatch() {
  if (isFlashing) return;
  const input = document.getElementById('batchRecipeInput');
  const raw = (input?.value || '').trim();
  if (!raw) {
    batchOut('请先粘贴或选择 JSON 配方内容。');
    return;
  }
  let recipe;
  try {
    recipe = JSON.parse(raw);
  } catch (err) {
    batchOut(`配方不是合法 JSON: ${err.message}`);
    return;
  }
  const dryRun = document.getElementById('batchDryRunCheck')?.checked !== false;
  const summary = document.getElementById('batchSummary');
  const btn = document.getElementById('startBatchBtn');
  if (btn) btn.disabled = true;
  if (summary) summary.textContent = dryRun ? '预演中…' : '烧录中…';
  batchOut('执行中…');
  setFlashingState(true);
  try {
    const result = await window.flasherApi.startBatchFlash({ recipe, dryRun });
    const lines = [
      `名称: ${result.name ?? recipe.name ?? '-'}`,
      `结果: ${result.ok ? '成功' : '存在失败步骤'} ｜ 完成 ${result.completedSteps ?? 0}/${result.totalSteps ?? '-'} ｜ dryRun=${result.dryRun}`,
    ];
    for (const step of result.results ?? []) {
      const suffix = step.error ? ` 错误: ${step.error}` : (step.command ? ` 命令: ${step.command}` : '');
      lines.push(`- [${step.index + 1}] ${step.label ?? step.mode ?? ''} → ${step.ok ? 'OK' : 'FAIL'}${step.sha256 ? ` sha256=${step.sha256.slice(0, 12)}…` : ''}${suffix}`);
    }
    batchOut(lines.join('\n'));
    if (summary) summary.textContent = result.ok ? '全部完成' : '有步骤失败';
  } catch (err) {
    batchOut(`批量烧录失败: ${err.message}`);
    if (summary) summary.textContent = '执行失败';
  } finally {
    setFlashingState(false);
    if (btn) btn.disabled = false;
  }
}

async function handleInspectFirmware() {
  if (!selectedFilePath) {
    alert('请先选择待校验的 .hex 或 .bin 固件文件！');
    return;
  }
  try {
    const info = await window.flasherApi.inspectFirmwareFile(selectedFilePath);
    appendLog(`固件校验 [${info.format}] ${info.fileSize} 字节 ｜ 地址 ${info.minAddress ?? '—'} ~ ${info.maxAddress ?? '—'} ｜ SHA-256 ${info.sha256}`, 'info');
  } catch (err) {
    appendLog(`固件校验失败: ${err.message}`, 'error');
  }
}

// 事件监听与初始化
function init() {
  // Tab 按钮点击
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      if (isFlashing) {
        alert('当前正在烧录中，无法切换芯片模式！');
        return;
      }
      switchMode(btn.dataset.mode);
    });
  });

  // 刷新按钮
  refreshPortsBtn.addEventListener('click', scanPorts);
  refreshProbesBtn.addEventListener('click', scanProbes);

  // 动态切换 WCH 串口/USB 或 AVR 编程器串口显隐
  extraSelect.addEventListener('change', () => {
    if (currentMode === 'wch') {
      const isSerial = extraSelect.value === 'serial';
      portGroup.classList.toggle('hidden', !isSerial);
      baudGroup.classList.toggle('hidden', !isSerial);
      if (isSerial) scanPorts();
    } else if (currentMode === 'avr') {
      const needPort = extraSelect.value !== 'usbasp';
      portGroup.classList.toggle('hidden', !needPort);
      baudGroup.classList.toggle('hidden', !needPort);
      if (extraSelect.value === 'wiring') baudSelect.value = '115200';
      if (needPort) scanPorts();
    }
  });

  // C51 高级参数：EEPROM 选择与清除
  if (selectEepromBtn) selectEepromBtn.addEventListener('click', pickEepromFile);
  if (clearEepromBtn) clearEepromBtn.addEventListener('click', clearEepromFile);

  // 文件选择与拖拽
  fileDropzone.addEventListener('click', pickFile);

  fileDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    fileDropzone.classList.add('dragover');
  });

  fileDropzone.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    fileDropzone.classList.remove('dragover');
  });

  fileDropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    fileDropzone.classList.remove('dragover');

    if (e.dataTransfer && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      const ext = file.name.split('.').pop().toLowerCase();
      if (!['hex', 'bin'].includes(ext)) {
        alert('仅支持 .hex 与 .bin 格式的固件文件！');
        return;
      }

      let filePath;
      if (window.flasherApi && typeof window.flasherApi.getPathForFile === 'function') {
        filePath = await window.flasherApi.getPathForFile(file);
      } else {
        filePath = file.name;
        appendLog('警告：当前环境不支持获取拖放文件的完整路径 (getPathForFile 不可用)，已回退为仅使用文件名 ' + file.name + '。若烧录失败，请改用“点击浏览”选择固件。', 'warn');
      }
      setFirmwareFile(filePath);
    }
  });

  // 烧录与芯片操作控制按钮
  startFlashBtn.addEventListener('click', handleStartFlash);
  probeInfoBtn?.addEventListener('click', handleProbeInfo);
  eraseFlashBtn?.addEventListener('click', handleEraseFlash);
  readFlashBtn?.addEventListener('click', handleReadFlash);
  cancelFlashBtn.addEventListener('click', handleCancelFlash);
  clearLogBtn.addEventListener('click', () => {
    logTerminal.innerHTML = '';
    appendLog('日志已清空。', 'info');
  });

  // 双标签终端与串口监视器控制
  tabConsoleBtn?.addEventListener('click', () => switchTerminalTab('console'));
  tabMonitorBtn?.addEventListener('click', () => switchTerminalTab('monitor'));
  monitorToggleBtn?.addEventListener('click', handleToggleMonitor);
  monitorClearBtn?.addEventListener('click', () => {
    if (monitorTerminal) monitorTerminal.innerHTML = '';
  });
  monitorSendBtn?.addEventListener('click', handleSendSerial);
  monitorInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSendSerial();
    }
  });

  document.getElementById('openBatchBtn')?.addEventListener('click', openBatchModal);
  document.getElementById('inspectFirmwareBtn')?.addEventListener('click', handleInspectFirmware);
  document.getElementById('pickBatchRecipeBtn')?.addEventListener('click', pickBatchRecipe);
  document.getElementById('startBatchBtn')?.addEventListener('click', handleStartBatch);
  document.getElementById('closeBatchBtn')?.addEventListener('click', closeBatchModal);
  document.getElementById('closeBatchBtn2')?.addEventListener('click', closeBatchModal);
  document.getElementById('batchModal')?.addEventListener('click', (e) => {
    if (e.target === document.getElementById('batchModal')) closeBatchModal();
  });

  startPortHotPlugPolling();

  // 绑定来自主进程的事件
  window.flasherApi.onLog(({ text, level }) => {
    appendLog(text, level);
  });

  window.flasherApi.onStatus((text) => {
    statusMessage.textContent = text;
  });

  window.flasherApi.onProgress(({ percent, detail }) => {
    updateProgress(percent, detail);
  });

  window.flasherApi.onSerialData?.((data) => {
    appendMonitorLine(data);
  });

  window.flasherApi.onSerialStatus?.((status) => {
    if (!status?.running) {
      const wasRunning = isMonitorRunning;
      setMonitorUiState({ running: false });
      if (wasRunning) {
        if (status?.reason === 'released-for-flash') {
          appendMonitorLine({ text: '[串口监视器] 烧录/设备操作前已自动释放串口', kind: 'warn' });
        } else if (status?.reason && status.reason !== 'user-stopped') {
          appendMonitorLine({ text: `[串口监视器] 连接已断开 (${status.reason})`, kind: 'warn' });
        }
      }
    } else {
      setMonitorUiState({ running: true, port: status.port, baud: status.baud });
    }
  });

  window.flasherApi.getSerialMonitorStatus?.().then((status) => {
    if (status?.running) {
      setMonitorUiState({ running: true, port: status.port, baud: status.baud });
    }
  }).catch(() => {});

  // 自定义标题栏控制
  const winMinBtn = document.getElementById('winMinBtn');
  const winMaxBtn = document.getElementById('winMaxBtn');
  const winCloseBtn = document.getElementById('winCloseBtn');
  const winMaxIcon = document.getElementById('winMaxIcon');

  if (winMinBtn && window.flasherApi.windowMinimize) {
    winMinBtn.addEventListener('click', () => window.flasherApi.windowMinimize());
    winMaxBtn.addEventListener('click', () => window.flasherApi.windowToggleMaximize());
    winCloseBtn.addEventListener('click', () => window.flasherApi.windowClose());

    window.flasherApi.onWindowMaximized?.((isMax) => {
      document.body.classList.toggle('is-maximized', isMax);
      winMaxBtn.title = isMax ? '向下还原' : '最大化';
      if (winMaxIcon) {
        winMaxIcon.innerHTML = isMax
          ? '<path d="M3.2 3.2V1.8A.6.6 0 0 1 3.8 1.2h6.4a.6.6 0 0 1 .6.6v6.4a.6.6 0 0 1-.6.6H8.8M1.8 3.6h6.4a.6.6 0 0 1 .6.6v6.4a.6.6 0 0 1-.6.6H1.8a.6.6 0 0 1-.6-.6V4.2a.6.6 0 0 1 .6-.6Z" fill="none" stroke="currentColor" stroke-width="1.15"/>'
          : '<rect x="1.6" y="1.6" width="8.8" height="8.8" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.2"/>';
      }
    });
  }

  // 默认启动模式：先加载持久化配置再切换
  if (window.flasherApi.loadConfig) {
    window.flasherApi.loadConfig().then((cfg) => {
      if (cfg) {
        savedConfig = cfg;
        renderRecentFiles(cfg.recentFiles);
        if (cfg.recentFiles?.[0]) {
          selectedFilePath = cfg.recentFiles[0];
          selectedFileInfo.textContent = selectedFilePath;
          selectedFileInfo.title = selectedFilePath;
        }
      }
      const startMode = MODE_CONFIGS[savedConfig.lastMode] ? savedConfig.lastMode : 'c51';
      switchMode(startMode);
    }).catch(() => switchMode('c51'));
  } else {
    switchMode('c51');
  }

  recentFilesSelect?.addEventListener('change', () => {
    if (recentFilesSelect.value) {
      setFirmwareFile(recentFilesSelect.value);
    }
  });
  chipFamilySelect.addEventListener('change', () => persistCurrentModeState());
  baudSelect.addEventListener('change', () => persistCurrentModeState());
  openDoctorBtn?.addEventListener('click', runDoctorModal);
  recheckDoctorBtn?.addEventListener('click', runDoctorModal);
  closeDoctorBtn?.addEventListener('click', () => doctorModal?.classList.add('hidden'));
  doctorModal?.addEventListener('click', (e) => {
    if (e.target === doctorModal) doctorModal.classList.add('hidden');
  });
}

document.addEventListener('DOMContentLoaded', init);
