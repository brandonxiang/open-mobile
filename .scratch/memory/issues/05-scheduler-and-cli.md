Status: needs-triage

# 05 调度器与 CLI

## 目标

到点在本地 sidecar 触发回放，无需浏览器在线；并提供 `openmob replay <id>`。

## 要点

- `server/scheduler.ts`：轮询检查每条已启用记忆的 `nextRunAt`，到点调用回放引擎；设备不在线记「设备未连接」失败。
- 计划类型：每 N 分钟、每天 HH:mm、每周若干天 HH:mm；`nextRunAt` 纯函数计算并单测。
- 结果写回记忆文件的 `runs[]`（保留最近若干条）。
- CLI：`openmob replay <memory-id>` 立即运行一次并打印步骤结果；`openmob memories` 列出记忆。

## Comments

- 已完成：
  - `server/schedule.ts`：`normalizeSchedule`（校验 interval/daily/weekly）、`computeNextRunAt`、`formatSchedule`。
  - `Memory` 增加 `schedule` 与 `nextRunAt`；`memory-store` 新增 `updateMemorySchedule`（重算 nextRunAt）；`POST /api/memories/:id/schedule`。
  - `server/scheduler.ts`：`createScheduler`（`tick` 只跑到期记忆、设备不在线记「设备未连接」失败、记录 serial 不在时回退到任一在线设备、运行后重算 nextRunAt、同一记忆进行中不重复触发、`start/stop`），已接入 `server/http-server.ts` 与 `vite.config.ts` dev/preview 中间件。
  - CLI：`openmob replay <memory-id> [--serial <id>]`、`openmob memories`，README 命令表已更新。
  - 测试：`schedule.test.ts`、`scheduler.test.ts`、`memory-routes.test.ts` 新增调度用例、`cli-args.test.ts` 新增 replay/memories/serial 用例；全套 205 项通过，`vp check` / `vp build` 通过。
