# 会读屏，动手前先问你的 Agent

Agent 模块是一个跑在本地的 Pi SDK 循环：它通过 `adb` 操作已连接的 Android 设备，动手前先读控件树，把思考过程和工具步骤经 SSE 流式推给浏览器，遇到有风险的动作停下来等审批，并把每轮会话写到磁盘，随时可以重建历史。

## 一轮对话怎么跑

1. **确定设备** —— 使用当前选中的 serial（没有就取第一台可用设备），并为这一轮运行拿住设备锁。
2. **注入设备上下文** —— 把你的消息拼上屏幕尺寸、Android 版本与前台应用，让 Agent 依据真实设备状态规划。
3. **思考** —— Pi Agent 打开推理后决定下一步，并给出用日常语言写成的操作摘要。
4. **观察、决策、执行** —— 每次工具调用都会向页面推送 `tool-start` / `tool-end` 事件，结果回流进循环，直到任务结束或失败。
5. **审批** —— 需要确认的调用会发出 `approval-request`，在对话里等你说行或不行（10 分钟无人应答按拒绝处理）。
6. **答复与落盘** —— 最终答复以文本增量流出，整轮对话写入 `~/.openmob/sessions` 下的会话文件。

系统提示词要求 Agent：先观察再动手（文字界面用 `ui`，游戏、Canvas 用 `screenshot`）；优先点控件节点而不是裸坐标；同一个动作连续失败两次就停下来说明原因；除非你明确要求，否则不做不可逆操作；最后只给与用户同语言的简短结论。

## 八个手机工具

| 工具         | 风险                 | 作用                                                                                           |
| ------------ | -------------------- | ---------------------------------------------------------------------------------------------- |
| `ui`         | 只读                 | 导出 Android 控件树（`uiautomator dump`），返回带序号的节点：文本、id、可点击标记与 bounds。   |
| `screenshot` | 只读                 | 截取当前屏幕并返回 PNG；控件树里没有可用节点时使用。                                           |
| `tap`        | 交互                 | 点击最近一次 `ui` 结果里的节点序号，或设备原生像素 x/y；`durationMs` 表示长按。                |
| `swipe`      | 交互                 | 在两个设备像素点之间滑动；`durationMs` 默认 300 毫秒。                                         |
| `type`       | 交互                 | 向聚焦输入框输入 ASCII 文本（最多 500 字符）。                                                 |
| `key`        | 交互                 | 发送 `back`、`home`、`enter`、`recents`、`delete`、`power`、音量、方向键，或任意 `KEYCODE_*`。 |
| `app`        | 只读 / 交互          | `launch` 按包名或显示名启动应用；`current`、`list` 是只读查询。                                |
| `adbShell`   | 只读 / 交互 / 高风险 | 原始 shell 兜底，按下面的安全规则分类。                                                        |

> `ui` 会把解析后的节点缓存下来，所以后续 `tap` 可以直接传 `node: 14` 而不用像素坐标。`screenshot` 不会清空缓存；界面变了请重新调用 `ui`。

## 风险分级与审批模式

每次调用执行前都会先分类：

- **只读** —— `ui`、`screenshot`、`app` 的 `current` / `list`，以及安全的 `adbShell` 探测：`getprop`、`dumpsys`、`ls`、`cat`、`pidof`、`ps`、`df`、`uname`、`id`、`wm size`、`settings get`、`pm list`、`cmd package query-activities` 等。
- **交互** —— `tap`、`swipe`、`type`、`key`、`app` 的 `launch`，以及以 `input …`、`am start`、`monkey` 开头的 shell 命令。
- **高风险** —— 其他 `adbShell` 命令，以及带 shell 元字符（`;`、`&`、`>`、`<`、反引号、`$` 等）的命令。

| 审批模式            | 只读     | 交互     | 高风险   |
| ------------------- | -------- | -------- | -------- |
| `auto-safe`（默认） | 直接执行 | 直接执行 | 询问     |
| `always-ask`        | 直接执行 | 询问     | 询问     |
| `full-approve`      | 直接执行 | 直接执行 | 直接执行 |

拒绝一次请求时，该工具调用不会执行，错误会回到 Agent，让它换一种更安全的方式或向你说明；想中止整轮运行请用输入框的停止按钮。

> 一轮 Agent 运行会在整个过程中持有设备锁：运行期间对同一 serial 的回放或手动录制会得到「正在被 Agent 操作占用」的提示，镜像上的手动录制也无法开始。

## 模型与凭据

凭据来自 pi 管理的 `~/.pi/auth.json`，或服务端环境变量：

```bash
OPENMOB_AI_API_KEY=sk-...          # OpenAI 兼容接口（回退：OPENAI_API_KEY）
OPENMOB_DEEPSEEK_API_KEY=sk-...    # DeepSeek（回退：DEEPSEEK_API_KEY）
OPENMOB_ANTHROPIC_API_KEY=sk-...   # Anthropic（回退：ANTHROPIC_API_KEY）
```

`GET /api/agent/models` 会列出 pi 拥有凭据的全部 `provider/model`。在侧边栏底部的设置弹窗里选择模型，选择保存在 `localStorage`；`VITE_AGENT_MODEL` 设置构建时的默认模型（默认 `deepseek/deepseek-v4-flash`）。

对话中途切换模型会为这个会话新建一个 Pi 会话；磁盘上的历史仍然保留，切回原模型还能看到之前的对话。会话压缩与自动重试均已关闭，长对话会保留每一轮。

## 会话与历史

- 每个会话把 Pi 会话以 JSONL 存在 `~/.openmob/sessions/<conversation-id>/`；可用 `OPENMOB_SESSIONS_DIR` 覆盖根目录。
- `GET /api/agent/history?conversationId=` 重建界面消息：用户文本、助手思考、最终答复，以及带状态与摘要的工具步骤。
- `POST /api/agent/reset` 关闭内存会话并删除磁盘上的会话文件。
- 会话的新建、重命名和切换都在浏览器侧边栏完成，每个会话独立携带设备上下文与模型选择。

## 对话界面

- **审批卡片** —— 展示工具名、风险标签和通俗摘要，提供「允许 / 拒绝」。
- **停止按钮** —— 中止当前运行：挂起的审批按拒绝处理，并释放设备锁。
- **斜杠命令** —— `/new` 新建会话，`/clear` 清空输入框，`/model …` 与 `/name …` 预填输入；输入 `/` 时还会列出为 pi 配置的提示词模板。
- **设置**（侧边栏底部）—— 按浏览器选择模型与审批模式。
- **思考与操作** —— 思考增量与工具步骤折叠在每条回复的折叠块里，最终答复保持清爽。

## 把一轮 Agent 操作录成记忆

发送消息前点击输入框上方的**开始 Agent 录制**，这一轮 run 里的手机工具调用就会以与手动录制相同的步骤结构被记下来（锚点来自 `ui` 缓存的控件树），并在 run 结束时保存为 `source: "agent"` 的记忆。录制期间镜像不接受指针输入，且这份记忆不能混入手动步骤。如何立即回放或按计划回放，见 [记忆回放](#replay)。

## HTTP 接口

| 方法与路径                                             | 用途                                                      |
| ------------------------------------------------------ | --------------------------------------------------------- |
| `GET /api/agent/health`                                | 健康检查。                                                |
| `GET /api/agent/models`                                | pi 拥有凭据的全部 `provider/model`。                      |
| `GET /api/agent/prompts`                               | 内置命令与 pi 提示词模板。                                |
| `GET /api/agent/history?conversationId=`               | 从持久化会话重建聊天消息。                                |
| `POST /api/agent/run`                                  | 发起一轮对话，返回 SSE 事件流。                           |
| `POST /api/agent/approval`                             | 提交 `{ conversationId, requestId, approved }` 回应审批。 |
| `POST /api/agent/cancel`                               | `{ conversationId }` 中止当前运行。                       |
| `POST /api/agent/reset`                                | `{ conversationId }` 关闭会话并删除文件。                 |
| `GET /api/agent/recording?conversationId=`             | 查询 Agent 录制状态。                                     |
| `POST /api/agent/recording/start` / `stop` / `discard` | 开始 / 结束 / 丢弃该会话的 Agent 录制。                   |

`POST /api/agent/run` 会流出这些 SSE 事件：`run-start`、`thinking-delta`、`text-delta`、`tool-start`、`tool-end`、`approval-request`、`done`、`error`。

## 限制

- `type` 走 `adb input text`，只支持 ASCII；中文输入需要 ADBKeyboard 之类的输入法。
- 每个会话同一时刻只有一轮运行：发起新运行会关闭上一轮。
- 挂起的审批保存在 sidecar 进程内，重启服务后会丢失。
- 设备锁保存在 sidecar 进程内，单独运行的 CLI 回放不会与正在运行的 server 互斥。
