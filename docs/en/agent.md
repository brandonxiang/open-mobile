# An agent that reads the screen and asks first (Agent)

The Agent module is a local Pi SDK loop that operates the connected Android device through `adb`. It reads the control tree before acting, streams its thinking and tool steps to the browser over SSE, pauses for approval on risky calls, and persists every conversation on disk so history can be rebuilt later.

## How a turn runs

1. **Resolve the device** — use the selected serial (or the first ready device) and take the device lock for this run.
2. **Inject device context** — screen size, Android version and foreground app are prepended to your message so the agent plans against the real device.
3. **Think** — the Pi agent runs with reasoning enabled and proposes the next tool call with a plain-language summary.
4. **Inspect, decide, act** — each tool call streams `tool-start` / `tool-end` events to the page; results go back into the loop until the task finishes or fails.
5. **Approve** — calls that need approval emit an `approval-request` and wait for your yes or no in the chat (10 minutes without an answer counts as rejected).
6. **Reply and persist** — the final answer streams as text deltas, and the whole turn is written to the session file under `~/.openmob/sessions`.

The system prompt asks the agent to observe first (`ui`, or `screenshot` for games and canvas UI), prefer control-tree nodes over raw coordinates, stop after two failed attempts at the same action, avoid irreversible operations unless you explicitly ask, and reply only with a short conclusion.

## The eight phone tools

| Tool         | Risk                      | What it does                                                                                                |
| ------------ | ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `ui`         | read                      | Dump the Android control tree (`uiautomator dump`) as indexed nodes with text, id, flags and bounds.        |
| `screenshot` | read                      | Capture the screen as a PNG; use it when the tree has no useful nodes.                                      |
| `tap`        | interactive               | Tap a node index from the latest `ui` result or x/y device pixels; `durationMs` turns it into a long press. |
| `swipe`      | interactive               | Swipe between two device-pixel points; `durationMs` defaults to 300 ms.                                     |
| `type`       | interactive               | Type ASCII text (up to 500 characters) into the focused field.                                              |
| `key`        | interactive               | Send `back`, `home`, `enter`, `recents`, `delete`, `power`, volume, D-pad keys, or any `KEYCODE_*`.         |
| `app`        | read / interactive        | `launch` starts an app by package or display name; `current` and `list` are read-only queries.              |
| `adbShell`   | read / interactive / high | Raw shell fallback, classified by the safety rules below.                                                   |

> `ui` caches the parsed nodes for the device, so a later `tap` can pass `node: 14` instead of pixel coordinates. Calling `screenshot` does not clear that cache; call `ui` again after the screen changes.

## Risk classes and approval modes

Every call is classified before it runs:

- **read** — `ui`, `screenshot`, `app` `current` / `list`, and safe `adbShell` probes such as `getprop`, `dumpsys`, `ls`, `cat`, `pidof`, `ps`, `df`, `uname`, `id`, `wm size`, `settings get`, `pm list`, `cmd package query-activities`.
- **interactive** — `tap`, `swipe`, `type`, `key`, `app` `launch`, and shell commands starting with `input …`, `am start` or `monkey`.
- **high** — any other `adbShell` command, and anything containing shell metacharacters such as `;`, `&`, `>`, `<`, a backtick or `$`.

| Mode                  | read | interactive | high |
| --------------------- | ---- | ----------- | ---- |
| `auto-safe` (default) | run  | run         | ask  |
| `always-ask`          | run  | ask         | ask  |
| `full-approve`        | run  | run         | run  |

When you reject a request, the tool call is not executed and an error message returns to the agent, which can pick a safer approach or explain why it stopped. The composer's stop button aborts the whole run instead.

> An agent run holds the device lock for its full duration. While it runs, replays or manual recordings on the same serial receive a busy error, and starting a manual recording from the mirror is rejected until the run finishes.

## Models and credentials

Credentials come from `~/.pi/auth.json` (owned by pi) or server environment variables:

```bash
OPENMOB_AI_API_KEY=sk-...          # OpenAI-compatible (fallback: OPENAI_API_KEY)
OPENMOB_DEEPSEEK_API_KEY=sk-...    # DeepSeek (fallback: DEEPSEEK_API_KEY)
OPENMOB_ANTHROPIC_API_KEY=sk-...   # Anthropic (fallback: ANTHROPIC_API_KEY)
```

`GET /api/agent/models` lists every `provider/model` pi has credentials for. Choose one in the settings dialog in the sidebar footer; the choice is stored in `localStorage`. `VITE_AGENT_MODEL` sets the build-time default (default `deepseek/deepseek-v4-flash`).

Changing the model mid-conversation starts a fresh Pi session for that conversation; the history on disk is kept, so switching back still shows earlier turns. Session compaction and automatic retries are disabled, so a long conversation keeps every turn.

## Sessions and history

- Each conversation persists its Pi session as JSONL under `~/.openmob/sessions/<conversation-id>/`; override the root with `OPENMOB_SESSIONS_DIR`.
- `GET /api/agent/history?conversationId=` rebuilds UI messages: user text, assistant thinking, final text, and tool steps with status and summary.
- `POST /api/agent/reset` closes the in-memory session and deletes the conversation files on disk.
- Conversations are created, renamed and switched in the browser sidebar; each carries its own device context and model selection.

## Using the chat

- **Approval cards** show the tool name, risk label and plain-language summary with Approve / Reject buttons.
- **Stop** in the composer aborts the current run: pending approvals are rejected and the device lock is released.
- **Slash commands**: `/new` starts a new conversation, `/clear` clears the composer, `/model …` and `/name …` prefill the input. Prompt templates configured for pi are offered as suggestions when you type `/`.
- **Settings** (sidebar footer) picks the model and approval mode for this browser.
- **Thinking and actions** — reasoning deltas and tool steps fold into one collapsible block per reply so the final answer stays readable.

## Recording an agent run as a memory

Start **开始 Agent 录制** above the composer before sending a message. The phone-tool calls of that run are captured with the same step shape as manual recordings — anchors are resolved from the control tree cached by `ui` — and saved as a `source: "agent"` memory when the run ends. While recording, the mirrored phone ignores pointer input, and the memory cannot be mixed with manual steps. See [Replay](#replay) for replaying it on demand or on a schedule.

## HTTP API

| Method and path                                        | Purpose                                                              |
| ------------------------------------------------------ | -------------------------------------------------------------------- |
| `GET /api/agent/health`                                | Liveness check.                                                      |
| `GET /api/agent/models`                                | Every `provider/model` pi can authenticate.                          |
| `GET /api/agent/prompts`                               | Built-in commands plus pi prompt templates.                          |
| `GET /api/agent/history?conversationId=`               | Rebuild chat messages from the persisted session.                    |
| `POST /api/agent/run`                                  | Start a turn; responds with an SSE stream of events.                 |
| `POST /api/agent/approval`                             | `{ conversationId, requestId, approved }` answer a pending approval. |
| `POST /api/agent/cancel`                               | `{ conversationId }` abort the active run.                           |
| `POST /api/agent/reset`                                | `{ conversationId }` drop the session and delete its files.          |
| `GET /api/agent/recording?conversationId=`             | Status of an agent recording.                                        |
| `POST /api/agent/recording/start` / `stop` / `discard` | Control an agent recording for the conversation.                     |

`POST /api/agent/run` streams these SSE event types: `run-start`, `thinking-delta`, `text-delta`, `tool-start`, `tool-end`, `approval-request`, `done`, `error`.

## Limits

- `type` uses `adb input text`, so it accepts ASCII only; Chinese input needs an input method such as ADBKeyboard.
- One active run per conversation: starting a new run closes the previous one.
- Pending approvals live in the sidecar process; restarting the server drops them.
- The device lock is in-process, so a standalone CLI replay is not coordinated with a running server.
