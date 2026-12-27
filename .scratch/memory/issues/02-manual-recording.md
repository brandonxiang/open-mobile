Status: needs-triage

# 02 手动录制（镜像操作）

## 目标

用户在 `PhoneStage` 上直接点击/滑动/输入，被旁路录成一份来源为 `manual` 的记忆。

## 备注

镜像回控在当前版本已可用：`AndroidCastSession.injectPointerEvent / injectText / injectKey` 通过 scrcpy 控制通道发送。
本 issue 实际要补的是：

- 录制态开关（开始/结束/丢弃），录制期间禁止 Agent 对话输入。
- 每次指针抬起 / 按键 / 输入文本时，先抓取一次 `uiautomator dump` 得到控件树，用 `anchorFromPoint` 反解锚点，写入步骤。
- 服务端接口：新建记忆、追加步骤、保存完整记忆（走 `memory-store`）。
- 清洗：合并连续重复滑动、丢弃无锚点的空步、生成可读标题、每步截图（可选，后续）。

## Comments

- 已完成手动录制主链路：
  - 服务端：`server/memory-routes.ts`（`/api/memories` CRUD + `POST /:id/steps`，来源混合返回 409）、`server/ui-state.ts`（dump + 前台包名 + 屏幕尺寸）、`POST /api/device/ui`。
  - 客户端：`src/services/memoryApi.ts`、`src/hooks/useMemoryRecorder.ts`（pointerdown 时预抓控件树反解锚点；点击/长按 500ms/滑动/按键/文本）、`PhoneStage` 录制条、录制期间 `AgentConversation` 输入框禁用、断连时自动停止。
  - 测试：`memory-routes` / `device-routes` / `useMemoryRecorder` / `memoryApi` / `PhoneStage` / `AgentConversation`，全套 157 项通过，`vp check` 与 `vp build` 均通过。
- 清洗（合并连续滑动、丢弃空步）与每步截图暂未做，随回放/界面 issue 再处理。
