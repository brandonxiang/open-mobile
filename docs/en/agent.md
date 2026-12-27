# An agent that reads the screen and asks first

The Pi SDK drives the agent loop. Every tool call is classified by risk and gated by your approval policy; conversations are persisted locally under `~/.openmob/sessions`.

## One loop, five beats

1. **Connect** — plug in an Android phone with USB debugging on (or start an emulator), pick it from the device list, and the H.264 stream starts in the browser.
2. **Inspect** — the agent reads the control tree, captures a screenshot or checks the foreground app and device state.
3. **Decide** — the Pi agent thinks with reasoning enabled and proposes the next tool call, with a plain-language summary.
4. **Approve** — the risk classifier and approval policy decide whether the call runs immediately or waits for your yes or no.
5. **Act & record** — the tool runs through `adb`, its result feeds back into the loop, and the whole session is saved locally for history.

## The eight phone tools

| Tool         | Risk        | What it does                                                                  |
| ------------ | ----------- | ----------------------------------------------------------------------------- |
| `ui`         | read        | Dump the control tree; nodes can be tapped by index.                          |
| `screenshot` | read        | Capture the screen as a PNG.                                                  |
| `tap`        | interactive | Tap or long-press a node or coordinate.                                       |
| `swipe`      | interactive | Swipe between two points with a duration.                                     |
| `type`       | interactive | Type ASCII text into the focused field.                                       |
| `key`        | interactive | Send back, home, enter, recents and other keys.                               |
| `app`        | interactive | Launch, list or query the foreground app.                                     |
| `adbShell`   | high        | Raw shell fallback; read-only probes are cheap, metacharacters are high risk. |

## Three approval modes

- **always-ask** — every interactive or high-risk call waits for you.
- **auto-safe** (default) — only high-risk calls wait; read and interactive run.
- **full-approve** — everything runs without stopping; use with care.

## Models

Pick any model you have credentials for in `~/.pi/auth.json` or the server environment — OpenAI-compatible, DeepSeek or Anthropic. Reasoning and tool steps fold into a “thinking & actions” block per reply.
