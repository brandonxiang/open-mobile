Status: ready-for-agent

# 汽水音乐识别与打开

## What to build

Agent 通过 `listApps` 工具发现 Android 设备上已安装的所有应用，从列表中识别出「汽水音乐」(Qishui Music)，然后调用 `launchApp` 启动它，最后通过 `screenshot` 截图确认应用已成功打开并显示主页。

整个流程不依赖外部凭据，不需要登录，Agent 自主完成发现 → 识别 → 打开 → 验证。

## Acceptance criteria

- [ ] Agent 调用 `listApps` 列出已安装应用，成功从返回列表中找到汽水音乐
- [ ] Agent 调用 `launchApp("汽水音乐")` 成功启动应用
- [ ] Agent 调用 `screenshot` 截图，主页内容可见（非桌面/非错误页）
- [ ] 如果设备未安装汽水音乐，Agent 能清晰告知用户，不崩溃

## Blocked by

None - can start immediately.
