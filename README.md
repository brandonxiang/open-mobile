# OpenMob

[Website](https://openmob.brandonxiang.top/) · [npm](https://www.npmjs.com/package/openmob)

Cast an Android phone over USB — or an Android emulator (AVD) — into the browser, then let an AI agent operate it with your approval. A local Node sidecar drives `adb` and `scrcpy`, streams H.264 to the page over WebCodecs, and runs the agent loop with the Pi SDK.

## Requirements

- Android phone with USB debugging enabled, connected to the machine running the server, **or** an Android emulator visible in `adb devices`
- `adb` (Android platform-tools) on `PATH` (or set `ADB_PATH`)
- Chromium-based browser (WebCodecs)
- Node.js 20+

### Android emulator

OpenMob only talks to devices through `adb`, so an emulator works the same way as a phone — no extra configuration. Start your AVD, confirm it shows up, then pick it in the top bar:

```bash
~/Library/Android/sdk/emulator/emulator -avd <name> &
adb devices -l            # emulator-5554   device ...
openmob                   # select emulator-5554, then Connect Android
```

Notes:

- Needs Android 5.0+ (API 21+), the same requirement as the bundled scrcpy server.
- Unauthorized emulators behave like phones: confirm the debugging prompt inside the emulator.
- Software-rendered AVDs use Android's software H.264 encoder and look lower-resolution/slower; enable GPU acceleration in the AVD for smoother video.
- No AVD yet? Create one with `sdkmanager --install "system-images;android-35;google_apis;arm64-v8a"` and `avdmanager create avd -n openmob_test -k "system-images;android-35;google_apis;arm64-v8a"`.

## Install

```bash
npm install -g openmob
openmob
```

Or run from source:

```bash
git clone https://github.com/brandonxiang/openmob.git
cd openmob
vp install
vp run build
vp link          # optional: put `openmob` on your PATH
openmob
```

WebCodecs requires a secure context: use `http://localhost` / `http://127.0.0.1`, or put an HTTPS proxy in front of the server. Pick the connected phone in the top bar, then click `Connect Android`.

## CLI

| Command                    | Description                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------- |
| `openmob`, `openmob serve` | Start the local server (default) and open the browser                               |
| `openmob doctor`           | Check Node.js, web build, Pi models, ADB devices, port and update state             |
| `openmob update`           | Upgrade to the latest version (`git pull` in a checkout, package manager otherwise) |
| `openmob help`             | Show usage                                                                          |

| Flag                           | Env                 | Default      | Description                                   |
| ------------------------------ | ------------------- | ------------ | --------------------------------------------- |
| `-p, --port <port>`            | `PORT`              | `4173`       | Port to listen on (auto-increments when busy) |
| `--host <host>`                | `HOST`              | `127.0.0.1`  | Host to bind                                  |
| `--dist <dir>`                 | `OPENMOB_DIST`      | `./dist`     | Directory with the built web app              |
| `--no-open`                    | `OPENMOB_NO_OPEN=1` | open browser | Do not launch the browser                     |
| `-h, --help` / `-v, --version` |                     |              | Show help / version                           |

### Update checks

In a git checkout, `doctor` and `update` compare against the upstream branch (`git fetch`, then `origin/<branch>` `package.json` and the number of commits behind). Serving the app prints a one-line notice when a newer version or new commits exist.

Set `OPENMOB_REGISTRY` (for example `https://registry.npmjs.org`) to check and install from an npm registry instead. npm is never queried implicitly. Set `OPENMOB_NO_UPDATE_CHECK=1` to disable the startup notice.

## AI agent

The chat engine is [`@earendil-works/pi-coding-agent`](https://www.npmjs.com/package/@earendil-works/pi-coding-agent). Credentials come from `~/.pi/auth.json` or the server environment:

```bash
OPENMOB_AI_API_KEY=sk-...          # OpenAI-compatible
OPENMOB_DEEPSEEK_API_KEY=sk-...    # DeepSeek
ANTHROPIC_API_KEY=sk-ant-...       # Anthropic
```

The settings button in the sidebar footer picks the model from `GET /api/agent/models` (every `provider/model` that pi has credentials for). The selection is stored in `localStorage`; `VITE_AGENT_MODEL` in `.env` sets the build-time default. `.env` only feeds `VITE_*` values into the web build, so server credentials above must come from `~/.pi` or the shell environment.

Agent tools run on the server through `adb` (`ui`, `screenshot`, `tap`, `swipe`, `type`, `key`, `app`, `adbShell`) with risk classification and approval modes (`always-ask`, `auto-safe`, `full-approve`). Conversations persist under `~/.openmob/sessions/` and are rebuilt in the UI through `GET /api/agent/history?conversationId=`.

## Development

```bash
vp install
vp dev
```

`vp dev` mounts the page, the device API (`/api/device/*`) and the agent API (`/api/agent/*`) through Vite middleware. `vp run serve` runs the CLI from source, and `vp preview` also mounts the agent API for smoke tests.

Layout:

- `server/cli.ts`, `server/cli-args.ts`, `server/http-server.ts`: CLI and HTTP server
- `server/adb.ts`, `server/scrcpy.ts`, `server/device-routes.ts`: device transport and `/api/device/*` endpoints
- `server/pi-runtime.ts`, `server/agent-runs.ts`, `server/agent-history.ts`: Pi credentials, per-conversation SSE runs, session history
- `server/phone-tools.ts`, `server/ui-tree.ts`, `server/device-context.ts`, `server/app-launcher.ts`: agent tools, control-tree parsing, device state, app launch
- `src/agent/providers/pi.ts`: browser-side SSE stream and approval handling

## Quality gates

```bash
vp check
vp test
vp build
```
