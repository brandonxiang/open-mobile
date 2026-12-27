# A real phone in the browser. An agent that asks first — and repeats your workflow.

OpenMob mirrors an Android phone or emulator into the browser, lets an AI agent operate it with approval gates, and records those operation paths as memories that can be replayed on a schedule. Everything runs locally through `adb`.

[Quick start](#quickstart) · [Source on GitHub](https://github.com/brandonxiang/openmob)

- **Stream**: H.264 → WebCodecs
- **Agent tools**: 8 adb actions
- **Modules**: Mirror · Agent · Replay
- **Cloud relays**: 0

## Modules

Five building blocks, one process. Pick a module to read how it works.

- **[Mirror](#mirror)** — USB phones and emulators streamed over H.264 to a WebCodecs canvas, with touch and keyboard input sent back to the device.
- **[Agent](#agent)** — a local Pi agent reads the control tree, taps and types through `adb`, and waits for your yes on anything risky.
- **[Replay](#replay)** — record an operation path by hand or from an agent run, store it as a memory with semantic anchors, then replay it on demand or on a schedule.
- **[CLI](#cli)** — serve the app, replay a memory, list memories, check the environment or upgrade.
- **[Safety & limits](#safety)** — risk classes, per-run approval, source locking and the device mutex.
