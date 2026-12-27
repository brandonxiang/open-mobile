Status: needs-triage

# 06 记忆界面（列表、详情、录制条、计划）

## 目标

在现有侧边栏会话列表上加「对话 / 记忆」切换；记忆详情页承载动作列表、立即运行与实时画面、计划配置、运行历史。

## 要点

- 侧边栏 tab：`对话` / `记忆`；记忆行显示名称、来源标签、步骤数、上次结果、下次运行时间。
- 新建记忆弹窗：名称 + 包名（默认取当前前台应用）。
- 录制条悬浮在 PhoneStage 顶部：录制中计时、步数、结束/丢弃；录制期间对话输入框禁用。
- 记忆详情页：步骤列表（聚焦当前步，成功/失败着色）、`立即运行`、计划开关与频率选择、运行历史表。
- 失败步骤展示截图与期望锚点，提供「重试此步」「重录」。

## Comments

- 已完成记忆界面：
  - 侧边栏新增「对话 / 记忆」tab；记忆列表（`src/components/MemoryList`）显示名称、来源标签、步数、上次结果、下次运行时间，折叠侧栏时显示图标栏。
  - 中间主区域在记忆 tab 下切换为记忆详情页（`src/components/MemoryDetail`）：动作列表（带上次运行状态与失败错误）、立即运行、失败面板（错误 + 截图 + 重新运行）、计划配置（启用开关 / 类型 / 间隔分钟 / HH:mm / 星期多选 / 保存计划 / 当前计划与下次时间）、运行历史。
  - `memoryApi` 增加 `updateMemorySchedule` / `runMemory` / `listMemoryRuns`；新增 `src/services/memoryFormat.ts`（时间与耗时格式化）。
  - 测试：`MemoryList`、`MemoryDetail`、`memoryApi` 用例；全套 217 项通过，`vp check` / `vp build` 通过。
- 偏差：失败面板目前提供「重新运行」（整条重跑），未做「重试此步」与「重录」按钮（需后端支持从指定步开始并依赖当时界面状态），留待后续。

## Comments

- 补充完成（opencli 实测后）：
  - 失败面板新增「重试此步」（`POST /api/memories/:id/run` 支持 `fromStep`，`replay-engine` 从指定步继续并保留原步骤序号，路由校验非负且不越界）与「重录」（触发一次新的手动录制）。
  - `app-launcher` 的启动失败改为友好摘要（「设备上没有可启动的应用 X（未安装或没有启动入口）」/ 去除 `bash arg:` 噪声并截断），不再直接暴露 monkey 原始输出。
  - 测试：新增 `app-launcher.test.ts`，补充 `replay-engine`、`memory-routes`、`memoryApi`、`MemoryDetail` 用例；全套 226 项通过。
