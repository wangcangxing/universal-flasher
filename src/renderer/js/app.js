// 状态变量
let currentMode = 'c51';
let selectedFilePath = '';
let isFlashing = false;

// DOM 元素
const tabBtns = document.querySelectorAll('.tab-btn');
const safetyBanner = document.getElementById('safetyBanner');
const portGroup = document.getElementById('portGroup');
const probeGroup = document.getElementById('probeGroup');
const baudGroup = document.getElementById('baudGroup');
const chipFamilyGroup = document.getElementById('chipFamilyGroup');
const chipFamilyLabel = document.getElementById('chipFamilyLabel');
const chipFamilySelect = document.getElementById('chipFamilySelect');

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
const cancelFlashBtn = document.getElementById('cancelFlashBtn');
const clearLogBtn = document.getElementById('clearLogBtn');
const logTerminal = document.getElementById('logTerminal');
const autoScrollCheck = document.getElementById('autoScrollCheck');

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
  }
};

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

  // STM32 高级参数：仅 stm32 模式显示，且按模式显示对应子项
  const isStm32 = mode === 'stm32-swd' || mode === 'stm32-isp';
  advancedGroup.classList.toggle('hidden', !isStm32);
  baseAddressGroup.classList.toggle('hidden', mode !== 'stm32-swd');
  ispOptionsGroup.classList.toggle('hidden', mode !== 'stm32-isp');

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

  // 扫描对应外设
  if (cfg.showPort) {
    scanPorts();
  }
  if (cfg.showProbe) {
    scanProbes();
  }

  appendLog(`已切换至: ${tabBtns.length ? document.querySelector(`.tab-btn[data-mode="${mode}"]`).textContent.trim() : mode}`, 'info');
}

// 扫描串口
async function scanPorts() {
  portSelect.innerHTML = '<option value="">正在扫描可用 COM 端口...</option>';
  try {
    const ports = await window.flasherApi.scanPorts();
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

    // 优先匹配 CH340 / CP2102 / FTDI 等下载器常见特征
    const preferred = ports.find(p => /ch340|cp210|ftdi|usb-serial|uart/i.test(p.name));
    if (preferred) {
      portSelect.value = preferred.port;
    }
  } catch (err) {
    portSelect.innerHTML = `<option value="">端口扫描失败: ${err.message}</option>`;
  }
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

// 状态切换 (就绪 / 烧录中 / 完成)
function setFlashingState(busy) {
  isFlashing = busy;
  startFlashBtn.disabled = busy;
  cancelFlashBtn.disabled = !busy;

  if (busy) {
    statusDot.className = 'status-dot busy';
    headerStatusText.textContent = '烧录执行中';
  } else {
    statusDot.className = 'status-dot ready';
    headerStatusText.textContent = '系统就绪';
  }
}

// 开始烧录
async function handleStartFlash() {
  if (isFlashing) return;

  if (!selectedFilePath) {
    alert('请先选择待烧录的 .hex 或 .bin 固件文件！');
    return;
  }

  const config = {
    mode: currentMode,
    filePath: selectedFilePath,
    chipFamily: chipFamilySelect.value,
  };

  if (currentMode === 'c51') {
    if (!portSelect.value) {
      alert('未检测到有效串口，请先插入 USB 串口模块！');
      return;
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
      return;
    }
    config.port = portSelect.value;
    config.baud = parseInt(baudSelect.value, 10) || 115200;
    config.family = chipFamilySelect.value;
    config.swapRtsDtr = swapRtsDtrCheck.checked;
    config.resetActiveHigh = resetActiveHighCheck.checked;
    config.boot0ActiveLow = boot0ActiveLowCheck.checked;
  }

  updateProgress(0, '正在初始化烧录任务...');
  setFlashingState(true);

  try {
    await window.flasherApi.startFlash(config);
  } catch (err) {
    statusDot.className = 'status-dot error';
    statusMessage.textContent = '烧录失败';
  } finally {
    setFlashingState(false);
  }
}

// 中止烧录
async function handleCancelFlash() {
  if (!isFlashing) return;
  cancelFlashBtn.disabled = true;
  await window.flasherApi.cancelFlash();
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

  // 烧录控制按钮
  startFlashBtn.addEventListener('click', handleStartFlash);
  cancelFlashBtn.addEventListener('click', handleCancelFlash);
  clearLogBtn.addEventListener('click', () => {
    logTerminal.innerHTML = '';
    appendLog('日志已清空。', 'info');
  });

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

  // 默认启动模式为 C51
  switchMode('c51');
}

document.addEventListener('DOMContentLoaded', init);
