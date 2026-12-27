# 快速开始

需要 Node.js 20+、`PATH` 中的 `adb`、Chromium 内核浏览器，以及一台开启 USB 调试的 Android 手机；或者一台已出现在 `adb devices` 里的 Android 模拟器。

## 安装与启动

```bash
# 克隆、构建网页并打包 CLI
git clone https://github.com/brandonxiang/openmob.git
cd openmob
vp install
vp run build
vp link

# 启动本地服务并打开浏览器
openmob
```

> WebCodecs 需要安全上下文：请使用 `http://localhost` 或 `http://127.0.0.1`，或在服务前加一层 HTTPS。

或者从 npm 安装：

```bash
npm install -g openmob
openmob
```

## 常用命令

- `openmob doctor` — 检查 Node、网页构建、Pi 模型、adb 设备、端口占用和更新状态。
- `openmob update` — 从 git 或包管理器升级，落后上游时提醒。
- `openmob --port 4173 --host 127.0.0.1` — 自定义端口与监听地址；启动后同时打印网页与 Agent API 地址。
- `VITE_AGENT_MODEL=…` — 构建时设置默认模型；侧边栏选择器可按浏览器覆盖。

## Android 模拟器

OpenMob 只通过 `adb` 与设备通信，所以模拟器与真机用法完全一致。启动 AVD、确认它出现在设备列表里，然后在顶部选择它：

```bash
~/Library/Android/sdk/emulator/emulator -avd <name> &
adb devices -l
openmob
```
