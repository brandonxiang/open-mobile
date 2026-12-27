Status: ready-for-agent

# 08 回放进度查询与取消运行

## 目标

让回放不再是一个黑盒同步请求：运行中可看到当前步与已完成步骤，长流程可取消。

## 实现

- 引擎：`replay-engine` 支持 `signal` / `onProgress` / `runId`；`ReplayCancelledError`；`waitForStableUi` 在等待稳定期间响应取消；取消时结果状态为 `cancelled`（`ReplayRunResult.status` 增加 `cancelled`）。
- 运行管理器：`server/replay-runs.ts`
  - `startReplayRun({ memory, adb, serial, fromStep? })` 后台启动并立即返回快照；同一记忆运行中再次启动抛错。
  - `getReplayRunSnapshot(runId)` 返回实时/最近结束快照（保留最近 20 个结束快照，含最终 `result`）。
  - `cancelReplayRun(runId)` 触发 AbortSignal，返回是否接受了取消。
- 路由：`POST /api/memories/:id/runs`（异步启动，校验 `serial`/`fromStep`，同记忆运行中 409）、`GET /api/memories/:id/runs/:runId`（快照）、`POST /api/memories/:id/runs/:runId/cancel`（已结束返回 409）。
- 界面：`MemoryDetail` 改用异步运行接口并每 400ms 轮询；运行中标题按钮变为「取消运行」，显示「正在运行：第 N 步 · 已完成 M 步」，当前步高亮（`is-running`），完成后把结果并入运行历史（已取消显示「已取消」）；列表状态新增「上次已取消」。
- 测试：`replay-runs.test.ts`（启动/进度/重复启动拒绝/取消/从指定步继续/未知运行）、`replay-engine.test.ts`（取消与进度回调）、`memory-routes.test.ts`（异步运行的启动、轮询、404/409/400）、`memoryApi` 与 `MemoryDetail`（进度、取消、历史刷新）。

## 仍未做

- 设备级互斥锁：调度器、`立即运行`、手动/Agent 录制之间目前没有共享的设备占用锁。
