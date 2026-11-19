# Universal MCU Flasher (通用多合一单片机烧录器)

基于 **Electron + Web 现代化前端 + 插件化驱动适配层** 打造的跨芯片多合一单片机桌面烧录工具，告别各个芯片厂商零散割裂、老旧庞大的烧录软件。

---

## 🌟 功能特性

- **一站式多芯片支持**：
  - **STC 8051 全系列**：支持 STC89C51/52RC、STC12、STC15、STC8 等全系列芯片，具备自动冷启动捕获与平滑进度条显示。
  - **STM32 (SWD 模式)**：通过标准 CMSIS-DAP、DAPLink、ST-Link 等硬件探针高速烧录，支持 STM32F103、F401 等常见芯片。
  - **STM32 (串口 ISP 模式)**：无需任何硬件仿真器，仅通过一根 USB 转串口线即可完成 STM32 的擦除、写入与数据校验。
- **现代化科技感交互**：
  - 串口免编译自动扫描（基于系统底层 WMI，零 C++ 原生模块编译依赖，开箱即用）；
  - 支持 `.hex` 和 `.bin` 固件文件**直接拖拽**进入窗口；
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

### 2. STM32 单片机（SWD 仿真器模式）
* **连线**：
  * CMSIS-DAP / ST-Link `SWDIO` ➔ STM32 `SWDIO (PA13)`
  * CMSIS-DAP / ST-Link `SWCLK` ➔ STM32 `SWCLK (PA14)`
  * 仿真器 `GND` ➔ STM32 `GND`
  * 仿真器 `3.3V` ➔ STM32 `3.3V`
* **操作要点**：
  * 直接点击「开始一键烧录」，免拨动任何 BOOT 引脚，烧录后自动复位运行。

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
| **STM32 串口 ISP 驱动** | [stm32loader](https://github.com/florisla/stm32loader) | Python | **GPL-3.0** |

---

## 🚀 启动方式

- **方式一（双击启动）**：双击工程根目录下的 `启动烧录器.cmd`。
- **方式二（命令行启动）**：
  ```bash
  cd D:\program\universal-flasher
  npm start
  ```
