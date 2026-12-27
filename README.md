# OpenMob

[Website](https://openmob.brandonxiang.top/) · [Docs](docs/zh/overview.md) · [npm](https://www.npmjs.com/package/openmob)

Cast an Android phone over USB — or an Android emulator — into the browser, let an AI agent operate it with your approval, and record those operation paths as memories you can replay on a schedule. A local Node sidecar drives `adb`, `scrcpy` and the Pi SDK agent loop. No account, no cloud relay.

## Modules

- **Mirror** — H.264 screen stream over WebCodecs, with touch, keys and text sent back to the device.
- **Agent** — a local Pi agent with eight phone tools, risk classification and three approval modes.
- **Replay** — record a path by hand or from an agent run, store it as a memory with semantic anchors, then replay it on demand or on an interval / daily / weekly schedule.
- **CLI** — `openmob` serves the app, replays memories, lists them and checks the environment.

## Quick start

```bash
npm install -g openmob
openmob
```

Or from source:

```bash
git clone https://github.com/brandonxiang/openmob.git
cd openmob
vp install
vp run build
vp link
openmob
```

Requires Node.js 20+, `adb` on `PATH`, a Chromium-based browser, and an Android phone with USB debugging or an emulator visible in `adb devices`. WebCodecs needs a secure context: use `http://localhost` / `http://127.0.0.1` or HTTPS.

## Documentation

Docs live as Markdown under `docs/` (Chinese in `docs/zh/`, English in `docs/en/`) and are rendered on the website:

- [Overview](docs/zh/overview.md) · [Quick start](docs/zh/quickstart.md)
- [Mirror](docs/zh/mirror.md) · [Agent](docs/zh/agent.md) · [Replay](docs/zh/replay.md)
- [CLI](docs/zh/cli.md) · [Safety & limits](docs/zh/safety.md)

Website sources are in `site/`. After editing Markdown in `docs/`, run `vp run docs:build` (or `node scripts/build-docs.mjs`) to regenerate `site/docs-data.js`.

## Development

```bash
vp install
vp dev            # web app + device API + agent API + scheduler
vp check          # format, lint and type check
vp test
vp build
```
