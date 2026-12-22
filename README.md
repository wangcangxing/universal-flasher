# Universal MCU Flasher (通用多合一单片机烧录器)

基于 **Electron + Web 现代化前端 + 插件化驱动适配层** 打造的跨芯片多合一单片机桌面烧录工具，告别各个芯片厂商零散割裂、老旧庞大的烧录软件。

---

## 🌟 功能特性

- **一站式多芯片支持**：
  - **STC 8051 全系列**：支持 STC89C51/52RC、STC12、STC15、STC8 等全系列芯片，具备自动冷启动捕获、两阶段波特率握手（低波特率握手→自动测晶振→切高速传输）与平滑进度条显示；可配置握手波特率、IRC 目标频率（STC15+），并随固件一并烧录 EEPROM。
  - **STM32 (SWD 模式)**：通过标准 CMSIS-DAP、DAPLink、ST-Link 等硬件探针高速烧录。内置通用 `cortex_m` 目标可适配多数 Cortex-M 芯片；带内置目标的型号（如 `stm32f103rc`、`stm32f412xe/xg`、`stm32f429xi`）可直接使用，其他型号可通过 CMSIS Pack 支持（详见下文「SWD 目标芯片说明」）。
  - **STM32 (串口 ISP 模式)**：无需任何硬件仿真器，仅通过一根 USB 转串口线即可完成 STM32 的擦除、写入与数据校验。
  - **ESP32 / ESP8266 全系列**：基于乐鑫官方 `esptool`，支持自动复位进下载模式、默认 `0x0` 及自定义基址烧录与 MD5/Hash 校验。
  - **沁恒 CH32 / CH5xx**：基于 `wchisp`，支持原生 USB ISP 直连烧录与串口 ISP 烧录（115200 / 1M / 2M）。
  - **AVR / Arduino**：基于 `avrdude`，支持 Arduino UNO/Nano (`arduino`)、Mega 2560 (`wiring`)、USBasp 硬件编程器等。
- **现代化科技感交互与实用工具链**：
  - 专属科技感应用图标（`tools/make-icon.py` 生成 `assets/icon.png` 与多尺寸 `assets/icon.ico`，已接入主窗口与 `pack:exe` 打包流程）；
  - 串口免编译自动扫描与热插拔自动轮询（基于系统底层 WMI，零 C++ 原生模块编译依赖；每 **3 秒**静默检测热插拔变化，并在烧录或串口监视器运行期间自动暂停轮询）；
  - 支持「探测芯片 (`info`)」、「擦除 Flash (`erase`)」与「备份 Flash (`read`)」全链路操作（`c51` / `wch` 因硬件 ISP 协议不支持读回，界面「💾 备份 Flash」按钮自动禁用并给出提示）；
  - 内置轻量双标签终端（**「🖥 烧录控制台」/「📡 串口监视器」**），烧录/擦除/探测/备份及批量烧录前自动释放被监视器占用的 COM 口；
  - 支持 `.hex` 和 `.bin` 固件文件**直接拖拽**进入窗口，支持固件校验与 JSON 配方批量烧录；
  - 动态硬件安全防护横幅，防止 5V/3.3V 电平错接烧板；
  - 实时控制台彩色日志输出与百分比进度条。

---

## ⚡ 硬件连线与使用指南

### 1. STC 8051 单片机（串口 ISP 模式）
* **连线**：
  * USB 串口模块 `TXD` ➔ 51 单片机 `P3.0 (RXD)`
  * USB 串口模块 `RXD` ➔ 51 单片机 `P3.1 (TXD)`
  * 串口模块 `GND` ➔ 单片机 `GND`
  * 串口模块 `5V/VCC` ➔ 单片机 `VCC`
* **操作要点**：
  1. 选择对应的 COM 端口，选择固件文件；
  2. 点击「开始一键烧录」，软件会提示 `⏳ 等待单片机冷启动...`；
  3. **将单片机电源关闭，然后重新打开**，软件将自动捕获握手信号并推进烧录。
* **高级参数（可选，参照 PZ-ISP / STC-ISP 官方工具）**：
  展开「高级参数」可设置：
  - **握手波特率**（默认 2400，对应 stcgal `-l`）：底层采用与官方工具一致的**两阶段握手**——先用低波特率握手、测出芯片晶振频率，再自动切换到设定的高传输波特率。一般无需改动。
  - **IRC 目标频率 MHz**（仅 STC15+，对应 stcgal `-t`）：留空则由芯片自行测频。注意界面单位是 **MHz**（如 `11.0592`）。
  - **EEPROM 文件**（可选，对应 stcgal 第二个位置参数）：可与代码固件一并烧录芯片 EEPROM，不选择则只烧代码。

### 2. STM32 单片机（SWD 仿真器模式）
* **SWD 目标芯片说明（重要）**：
  * pyOCD 0.46.1 内置的 STM32 目标**并不包含** `stm32f103c8`（BluePill）、`stm32f401cc`、`stm32f411ce`（BlackPill）这些具体型号，也不存在名为 `auto` 的目标；请勿在界面上按旧说法误以为它们是内置目标。
  * 当前 pyOCD 0.46.1 **内置可用**的目标包括：`stm32f103rc`、`stm32f412xe`、`stm32f412xg`、`stm32f429xi`，以及**通用目标 `cortex_m`**。
  * 对大多数 Cortex-M 芯片，可直接使用通用目标 `cortex_m`（配合下面的接线）进行烧录；若需要芯片专属的 Flash 算法 / 内存映射，请安装对应的 **CMSIS Pack**，并在启动时通过 `pyocd --pack <pack文件>` 指定（也可在 `FLASHER_PYTHON` 指向的 Python 环境中用 `pyocd pack install <厂商>` 下载）。
* **连线**：
  * CMSIS-DAP / ST-Link `SWDIO` ➔ 目标芯片 `SWDIO (PA13，多数 STM32 F1/F4)`
  * CMSIS-DAP / ST-Link `SWCLK` ➔ 目标芯片 `SWCLK (PA14，多数 STM32 F1/F4)`
  * 仿真器 `GND` ➔ 目标芯片 `GND`（**必须共地**）
  * 仿真器 `VTref / 3.3V` ➔ 目标芯片 `VDD / 3.3V`（给探针提供参考电压；若目标板已自供电，通常只接 VTref 即可，**勿与外部电源冲突**）
* **操作要点**：
  * 选择内置目标（如 `stm32f103rc`）或通用目标 `cortex_m`，直接点击「开始一键烧录」，免拨动任何 BOOT 引脚，烧录后自动复位运行。
  * 具体 SWDIO/SWCLK 引脚以所用芯片的数据手册为准；部分型号复用其他引脚，请按实际板卡调整接线。

### 3. STM32 单片机（串口 ISP 模式）
* **硬件安全警告**：
  > ⚠️ **STM32 严格工作在 3.3V 电平！请务必将 USB-TTL 串口模块的跳线帽切换至 3.3V 档位，严禁将 5V 直连 STM32 引脚！**
* **连线与配置**：
  * 串口模块 `TXD` ➔ STM32 `PA10 (USART1_RX)`
  * 串口模块 `RXD` ➔ STM32 `PA9 (USART1_TX)`
  * 串口模块 `GND` ➔ STM32 `GND`
  * **BOOT 引脚设置**：将 `BOOT0` 拨至 `1` (3.3V)，`BOOT1` 拨至 `0` (GND)；
  * **按一下单片机上的 RESET 复位按键**进入系统存储器 Bootloader；
  * 点击上位机「开始一键烧录」，完成后将 `BOOT0` 拨回 `0` 并复位即可正常运行。

---

## 🛠️ 技术底座与开源协议

本项目遵循分层适配器架构，底层复用业界验证过的成熟开源项目：

| 模块 / 驱动 | 项目来源 | 语言 | 开源许可证 |
|---|---|---|---|
| **桌面客户端外壳** | [Electron](https://github.com/electron/electron) | JS/C++ | MIT |
| **STC 8051 驱动** | [stcgal](https://github.com/grigorig/stcgal) | Python | **MIT** |
| **STM32 SWD 驱动** | [pyOCD](https://github.com/pyocd/pyOCD) | Python | **Apache-2.0** |
| **STM32 串口 ISP 驱动** | 内置清洁室实现 (`stm32_isp.py`, 基于 ST AN3155) | Python | **PolyForm-Noncommercial-1.0.0** |
| **ESP32 / ESP8266 驱动** | [esptool](https://github.com/espressif/esptool) | Python | **GPL-2.0-or-later**（外部可选子进程） |
| **沁恒 CH32 / CH5xx 驱动** | 内置清洁室实现 (`wch_isp.py`, 基于 WCH ISP 协议) | Python | **PolyForm-Noncommercial-1.0.0** |
| **AVR / Arduino 驱动** | 内置清洁室实现 (`avr_stk500.py`, 基于 Microchip AVR061) | Python | **PolyForm-Noncommercial-1.0.0** |
| **轻量串口监视器引擎** | 内置清洁室实现 (`serial_monitor.py`, 基于 pyserial) | Python | **PolyForm-Noncommercial-1.0.0** |

> ⚠️ **许可证说明**：本项目自身代码及内置四大自研引擎（`stm32_isp.py`、`wch_isp.py`、`avr_stk500.py`、`serial_monitor.py`）采用 **[PolyForm Noncommercial License 1.0.0](LICENSE)**（仅限非商业/个人研究用途）。`stcgal` (MIT) 与 `pyocd` (Apache-2.0) 为宽松许可；仅 `esptool`（GPL-2.0-or-later）保持为外部独立子进程调用，本仓库及打包产物均**不捆绑**任何 GPL 二进制或源码。

---

## 🚀 启动方式

- **方式一（双击启动）**：双击工程根目录下的 `启动烧录器.cmd`。
- **方式二（命令行启动）**：
  ```bash
  cd D:\program\universal-flasher
  npm start
  ```

---

## 🧑‍💻 开发 / 测试 (Development / 测试)

**安装依赖（含 Electron 44.7.2 开发依赖，版本已由 `package-lock.json` 锁定）：**
```bash
cd D:\program\universal-flasher
npm install
```

**运行测试（无需硬件，纯函数 / `--dry-run` / `--version` 验证与 pyOCD 目标清单核对）：**
```bash
npm test
# 等价于：
node --test tests/*.test.mjs
```

**Python 运行时解析顺序与便携 Python Embeddable 支持：**

底层烧录引擎与串口监视器以 Python 子进程方式调用。`src/main/flasher/base-flasher.js` 中的 `findPython()` 按以下优先级自动解析解释器：
1. `FLASHER_PYTHON` 环境变量显式覆盖（若可执行则优先采用）；
2. 随包便携 Python：`BUNDLED_PYTHON_PATH`（即 `runtime/python/python.exe`）及打包 EXE 同级 `runtime/python/python.exe`；
3. Windows `py -3` 启动器；
4. 系统 `PATH` 中的 `python` / `python3` 与旧兜底路径 `D:\Python312\python.exe`。

如需将官方 Windows Python Embeddable 打包进 `runtime/python/`（该目录已在 `.gitignore` 中忽略，不会入库），可使用 `tools/bundle-python.mjs`：
```powershell
# 预演安装计划（不联网、不写盘，输出 JSON）
node tools/bundle-python.mjs --dry-run

# 联网下载 Python 3.12.7 Embeddable 并安装必需依赖（可选加 --with-esptool）
node tools/bundle-python.mjs
node tools/bundle-python.mjs --with-esptool

# 离线模式：从本机已有 Python 目录复制到 runtime/python/ 并修补 python3xx._pth
node tools/bundle-python.mjs --from D:\Python312
```

如需临时指定其他 Python 解释器（例如虚拟环境），可在启动前设置 `FLASHER_PYTHON`：

```powershell
# PowerShell（临时生效，仅当前终端会话）
$env:FLASHER_PYTHON = "C:\path\to\your\python.exe"
npm start
```
```cmd
:: CMD
set FLASHER_PYTHON=C:\path\to\your\python.exe
npm start
```

该变量由主进程的 `findPython()` 读取；须指向已安装 `pyserial`、`intelhex`、`pyusb`、`stcgal`、`pyocd`（以及可选 `esptool`）的 Python 解释器。

**生成应用图标（`assets/icon.png` 与多尺寸 `assets/icon.ico`）：**
```powershell
python tools/make-icon.py
# 可选输出到指定目录：
python tools/make-icon.py --out-dir .\tmp-icons
```
依赖 `Pillow`，生成后 `src/main/main.js` 会自动加载窗口图标，`tools/pack-exe.mjs` 会自动打包 `assets/`。

---

## 📡 轻量串口监视器与热插拔检测

- **双线程转发引擎**：`src/main/engines/serial_monitor.py` 基于 `pyserial` 实现独立 RX/TX 双线程实时转发（支持 `--version`、`-p/--port`、`-b/--baud`、`--encoding`）；主进程 `src/main/serial-monitor.js`（`SerialMonitorManager`）在 `stop()` 时关闭 stdin 并等待子进程 `'close'` 事件，确保 Windows 彻底释放 COM 句柄。
- **双标签终端**：桌面端底部面板提供 **「🖥 烧录控制台」** 与 **「📡 串口监视器」** 双标签，支持波特率选择、连接/断开、清空接收、发送输入及 `CRLF`/`LF`/`CR`/无换行结束符选择。
- **串口互斥与自动释放**：在执行烧录、`info` / `erase` / `read` 或批量烧录前，主进程会先自动停止正在运行的串口监视器并推送 `released-for-flash` 状态；烧录或辅助操作执行期间也会阻止启动串口监视器。
- **3 秒静默热插拔轮询**：串口模式下每 3 秒静默扫描端口变化并仅在列表变更时刷新下拉框；当正在烧录、串口监视器已连接、窗口隐藏或当前模式不使用串口时自动暂停轮询。

---

## 🤖 CLI 与 MCP 接口（供 Codex / AI Agent / 脚本调用）

本项目将底层烧录注册表解耦为独立端口，**除了桌面 GUI 外，还提供标准 CLI 与零依赖 stdio MCP Server**：

### 1. CLI 命令行接口
`src/cli/flasher-cli.js` 与注册表 `flasher-registry.js`（`previewAuxCommand(action, config)` / `runAuxAction(action, config)`）完整支持全 6 种模式的辅助操作及 `read` 备份链路（`c51` / `wch` 的 `read` 会按协议限制明确拒绝）：
```powershell
# 源码运行
node src/cli/flasher-cli.js list-modes --json
node src/cli/flasher-cli.js doctor --json
node src/cli/flasher-cli.js scan-ports --json
node src/cli/flasher-cli.js info --mode stm32-swd --target stm32f103rc --dry-run --json
node src/cli/flasher-cli.js erase --mode wch --transport usb --dry-run --json
node src/cli/flasher-cli.js read --mode stm32-isp --port COM3 --address 0x08000000 --length 65536 --out backup.bin --dry-run --json
node src/cli/flasher-cli.js flash --mode esp --port COM4 --file app.bin --target esp32s3 --address 0x10000 --dry-run --json

# 或使用打包产物内置免 Node 入口
.\dist\Universal-MCU-Flasher-win32-x64\flasher-cli.cmd doctor --json
```

### 2. MCP Server（接入 Codex / Claude Code / Antigravity）
暴露 10 个工具：`list_flasher_modes`、`check_environment`、`scan_serial_ports`、`scan_swd_probes`、`flash_firmware`、`probe_chip_info`、`erase_flash`、`chip_action`（统一支持 `action: "info" | "erase" | "read"` 与 `outFile` / `length` / `address`）、`run_flash_recipe`、`inspect_firmware`（涉及硬件操作的工具均支持 `dryRun: true` 预演）。

**Codex (`~/.codex/config.toml`) 配置示例：**
```toml
[mcp_servers.universal_mcu_flasher]
command = "D:\\program\\universal-flasher\\dist\\Universal-MCU-Flasher-win32-x64\\flasher-mcp.cmd"
```

**标准 JSON (`mcpServers`) 配置示例：**
```json
{
  "mcpServers": {
    "universal-mcu-flasher": {
      "command": "node",
      "args": ["D:\\program\\universal-flasher\\src\\mcp\\mcp-server.js"]
    }
  }
}
```

---

## 📦 打包为 Windows 可执行程序 (.exe) 与 CI/Release

```powershell
npm run pack:exe
```
`tools/pack-exe.mjs` 会自动检测并拷贝 `assets/`（以及本地存在时的 `runtime/python/`）到打包目录 `resources/app/`，若检测到本地 `rcedit` 工具还会为 EXE 嵌入 `assets/icon.ico`。产物输出至 `dist/Universal-MCU-Flasher-win32-x64/`：
- `Universal-MCU-Flasher.exe`：独立桌面端烧录器
- `flasher-cli.cmd`：免 Node 环境 CLI 入口
- `flasher-mcp.cmd`：免 Node 环境 MCP Server 入口

### GitHub Actions CI + 自动 Release 工作流
- 配置文件：`.github/workflows/ci-release.yml`
- **CI 测试 (`test` job, `windows-latest`)**：在 `main`/`master` 的 `push`、`pull_request` 以及 `v*` 标签推送时自动安装 Node 22、Python 3.12 与必需 Python 包，遍历 `src`/`tests`/`tools` 执行 `node --check` 并运行 `npm test`。
- **自动发布 (`release` job, `windows-latest`)**：仅在推送 `v*` 标签且 `test` 通过后触发，自动执行 `python tools/make-icon.py`、`npm run pack:exe`，生成 `dist/Universal-MCU-Flasher-<tag>-win32-x64.zip` 与 `dist/SHA256SUMS.txt` 并发布到 GitHub Release。

---

## 🙏 致谢与推荐外部烧录工具 (Acknowledgments & Recommended Tools)

### 推荐外部烧录工具
- **[esptool](https://github.com/espressif/esptool)**（乐鑫官方开源工具，GPL-2.0-or-later）：
  - 本项目在 **ESP32 / ESP8266** 模式下通过外部子进程无缝调用用户本机安装的 `esptool`，强烈推荐乐鑫芯片开发者使用以下官方命令单独安装：
    ```bash
    pip install esptool
    ```
  - 安装后，本软件的 GUI、CLI、MCP Server 与 Fixpoint 联动接口均会自动探测并支持 ESP32 全系芯片（含 `esp32` / `esp32s3` / `esp32c3` / `esp32c6` / `esp8266`）的高速烧录与校验。

### 开源致谢
感谢以下优秀开源项目、协议文档与社区贡献者提供的灵感与技术底座：
- **[stcgal](https://github.com/grigorig/stcgal)**（MIT）：简洁可靠的 STC 8051 开源烧录引擎；
- **[pyOCD](https://github.com/pyocd/pyOCD)**（Apache-2.0）：强大的 ARM Cortex-M SWD/JTAG 调试与烧录生态；
- **[Electron](https://github.com/electron/electron)**（MIT）与 **[pyserial](https://github.com/pyserial/pyserial) / [intelhex](https://github.com/python-intelhex/intelhex) / [pyusb](https://github.com/pyusb/pyusb)**（BSD）：为跨平台桌面外壳与底层通信提供了坚实基础；
- **公开协议规范与社区先驱**：感谢 STMicroelectronics **AN3155**、Microchip **AVR061 (STK500)**、WCH ISP 公开帧协议，以及 **[wchisp](https://github.com/ch32-rs/wchisp)**、**[avrdude](https://github.com/avrdudes/avrdude)**、**[stm32loader](https://github.com/florisla/stm32loader)** 等开源项目对嵌入式社区的长期贡献。
