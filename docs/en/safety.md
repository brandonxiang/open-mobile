# Guardrails, local data and honest limits

Automation that can touch a real phone needs approval gates, explicit locks and a clear boundary of what it does not do yet.

## Risk classes

- **read** — control tree, screenshot, current app, safe shell probes.
- **interactive** — tap, swipe, type, key, launch app, input shell commands.
- **high** — other shell commands and anything with shell metacharacters.

Each conversation run picks an approval mode; rejecting a request stops the run without touching the device. Source locking keeps manual and agent recordings apart, and the device mutex keeps replay, recording and agent runs from sharing a phone at once.

## Local by construction

- No account and no cloud relay; device traffic stays on USB or the emulator loopback.
- Conversations persist under `~/.openmob/sessions`, memories under `~/.openmob/memories`.
- Model keys stay in `~/.pi/auth.json` or your shell environment.

## Known limits

- `adb input text` supports ASCII only; Chinese input needs an input method such as ADBKeyboard.
- Manual recording thresholds (tap vs swipe, long press) are fixed constants.
- The device lock lives in the sidecar process; a standalone CLI replay is not coordinated with a running server.
- Memories cannot yet take variables, self-heal with the agent, export CI reports or push notifications.
