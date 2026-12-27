Status: ready-for-agent

# 07 记忆编辑、录制清洗与录制确认页

## 目标

补齐 PRD 第一期里剩的编辑与清洗能力，降低定时任务误操作风险。

## 内容

- 步骤编辑：记忆详情页每一步可上移/下移/删除（同来源内编辑，不改变录制来源）；后端 `PUT /api/memories/:id/steps` 整体替换步骤列表。
- 记忆改名与删除：详情页标题旁提供重命名（弹窗）与删除（Popconfirm 确认）；后端 `PATCH /api/memories/:id`。
- 录制清洗：`server/recording-cleanup.ts` 的 `cleanRecordedSteps` 丢弃未命中任何控件节点的点击、合并相邻相同滑动（保留最后一次）；手动录制结束时由客户端调用替换接口落盘，Agent 录制由服务端在 stop / run 结束时清洗。
- 风险步骤提示：`detectRiskSteps` 按关键词（支付/下单/转账/删除/发送验证码等）标出可能有重复副作用的步骤；录制完成弹窗（`RecordingReviewModal`）展示步骤摘要与风险警告，可「确认保存」或「丢弃并删除」；记忆详情页同样展示风险提示。

## 未做

- 每步截图（录制时逐帧截图未做）。
- 回放进度流与取消运行、设备级互斥锁（另立 issue）。

## Comments

- 已完成上述内容与测试（`recording-cleanup.test.ts`、`memory-store`/`memory-routes`/`agent-recording`/`useMemoryRecorder`/`memoryApi`/`MemoryDetail`/`RecordingReviewModal` 用例）；全套 245 项通过，`vp check` / `vp build` 通过。
