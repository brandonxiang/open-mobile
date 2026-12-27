Status: needs-triage

# 03 Agent 录制（对话轮次）

## 目标

在对话中开启录制后，把该轮 run 内的工具调用（tap/swipe/type/key/app）记录为一份来源为 `agent` 的记忆。

## 要点

- 录制绑定到单个 run，不跨轮，不追加到已有记忆。
- 录制期间镜像回控不响应。
- 每步同样带锚点：tap/swipe 用步骤执行前最近一次 `ui` 缓存的控件树反解；`type`/`key` 无锚点。
- 复用 `appendSteps` 的来源锁定。

## Comments

- 已完成 Agent 录制：
  - 服务端：`server/agent-recording.ts`（会话级录制状态、单 run 绑定、自动收尾、丢弃、状态查询；按 `source: 'agent'` 走 `updateMemorySteps` 复用来源锁定）、`phone-tools.ts` 新增 `onToolExecuted` 旁路（仅在审批通过且工具成功后触发，附带最近一次 `ui` 的控件树）、`agent-runs.ts` 在 run 开始绑定并在结束/异常时自动收尾、`routes.ts` 新增 `GET /api/agent/recording` 与 `POST /api/agent/recording/{start,stop,discard}`。
  - 客户端：`memoryApi` 增加 Agent 录制接口、`useAgentRecording`（切换会话重置、录制中 1s 轮询、自动收尾感知）、`AgentConversation` 录制条、`App` 接线：Agent 录制期间镜像指针/导航键/文本输入不注入设备、两种录制入口互斥。
  - 测试：`agent-recording.test.ts`（模块 + HTTP 路由）、`phone-tools.test.ts` 新增旁路用例、`useAgentRecording.test.tsx`、`memoryApi`、`AgentConversation` 用例；全套 176 项通过，`vp check` / `vp build` 通过。
