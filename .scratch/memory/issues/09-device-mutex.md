Status: ready-for-agent

# 09 设备级互斥锁

## 目标

调度、立即运行、手动录制、Agent 操作之间不再同时抢同一台手机。

## 实现

- `server/device-lock.ts`：按 serial 记录持有者（`holderId` / `kind` / `memoryId` / `acquiredAt`），`acquireDeviceLock`（同持有者幂等，否则返回当前占用者）、`releaseDeviceLock`（仅持有者可释放）、`getDeviceLock`、`formatDeviceBusyError`；遗留的手动录制锁 60 分钟后视为过期可被接管。
- 接入点：
  - 异步回放 `replay-runs.startReplayRun`：持有 `replay:<runId>` 直到运行结束（含取消）；被占用时抛错，路由映射为 409。
  - 同步回放 `POST /api/memories/:id/run`：`replay:<id>:<uuid>`，冲突返回 409，finally 释放。
  - 定时调度 `scheduler.runMemory`：`scheduled:<memoryId>:<uuid>`；设备被占用时本次跳过且不推进 `nextRunAt`，下个 tick 重试。
  - 手动录制：`POST /api/memories/:id/record/lock` / `record/unlock`（`manual-recording:<id>`）；录制器 start 时加锁、锁失败则删除新建记忆并报错，stop/discard 时解锁。
  - Agent 运行：`agent-runs.startAgentRun` 在解析出设备后持 `agent-run:<runId>` 直到 run 结束/异常，被占用时该轮直接报错结束。
- 测试：`device-lock.test.ts`、`replay-runs`、`scheduler`、`memory-routes`、`memoryApi`、`useMemoryRecorder` 用例；全套 268 项通过。

## 已知限制

- 锁在 sidecar 进程内存中：单独运行的 `openmob replay` CLI 属于另一进程，不会与正在运行的 server 互斥。
- 浏览器关闭遗留的手动录制锁依赖 60 分钟 TTL 回收，或重启 server。
