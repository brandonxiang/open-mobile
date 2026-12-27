# 屏幕镜像（投屏 Mirror）

在浏览器标签页里看到真实 Android 画面，并且双向操控。USB 手机与 `adb` 可见的模拟器用法完全一致。

服务端通过 `adb forward` 启动 scrcpy，把 H.264 流推到页面，浏览器用 WebCodecs 解码；指针、按键和文本事件经 `/api/device/control` 作为真实触摸与按键回传。

在顶部选择设备，或让 OpenMob 自动挑第一台已授权设备。流元数据带有会话 id、编码格式和画面尺寸，坐标能准确映射回设备。

## 这个模块提供什么

- USB 手机或 Android 模拟器的实时 H.264 画面。
- 从浏览器画布回传的点击、滑动、长按与文本输入。
- 返回 / 主屏 / 最近任务按键，以及用于 ASCII 输入的文本框。
- 一个设备 UI 接口，返回解析后的控件树、前台包名与屏幕尺寸。

## 设备接口

```text
# 列出可用设备
GET  /api/device/devices

# 打开 H.264 视频流（元数据 + 视频帧）
GET  /api/device/stream?serial=emulator-5554

# 当前控件树 + 前台应用 + 屏幕尺寸
POST /api/device/ui        { "serial": "emulator-5554" }
```
