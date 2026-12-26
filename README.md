# OpenMobile

OpenMobile is a React + Vite+ web app for casting an Android device over USB into a browser-style review surface. The page does the device work (WebUSB talks to the phone, WebCodecs decodes the screen stream) and a small local Node sidecar runs the AI agent loop with the Pi SDK, calling back into the page for every phone tool.

## Requirements

- Android phone with USB debugging enabled
- Chromium-based browser (WebUSB + WebCodecs)
- Node.js 20+ (runs the `open-mobile` CLI / Pi agent sidecar) and the Vite+ `vp` CLI

## Development

```bash
vp install
vp dev
```

`vp dev` serves both the page and the agent API (`/api/agent/*`) through Vite middleware, so one command is enough during development. Open the Vite URL (a secure context is required for WebUSB: `http://localhost` works, other hosts need HTTPS), connect the Android phone, then click `Connect Android`.

## CLI

`open-mobile` is the product entry point: it starts the local server (built web app + Pi agent API) and opens the browser.

```bash
vp run build     # build the web app (dist/) and pack the CLI (dist-server/)
vp link          # optional: put `open-mobile` on your PATH

open-mobile            # start the server (default command)
open-mobile doctor     # check the local environment
open-mobile update     # upgrade to the latest version
open-mobile help       # show help
```

```
  OpenMobile is running

  ➜  Web:       http://127.0.0.1:4173
  ➜  Agent API: http://127.0.0.1:4173/api/agent/models
  ➜  Press Ctrl+C to stop
```

Commands:

| Command                            | Description                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| `open-mobile`, `open-mobile serve` | Start the local server (default)                                                            |
| `open-mobile doctor`               | Report Node.js version, web build, Pi models, port availability and update state            |
| `open-mobile update`               | Upgrade to the latest version (`git pull` in a checkout, package-manager install otherwise) |
| `open-mobile help`                 | Show usage                                                                                  |

Options:

| Flag                           | Env                     | Default      | Description                                   |
| ------------------------------ | ----------------------- | ------------ | --------------------------------------------- |
| `-p, --port <port>`            | `PORT`                  | `4173`       | Port to listen on (auto-increments when busy) |
| `--host <host>`                | `HOST`                  | `127.0.0.1`  | Host to bind                                  |
| `--dist <dir>`                 | `OPEN_MOBILE_DIST`      | `./dist`     | Directory with the built web app              |
| `--no-open`                    | `OPEN_MOBILE_NO_OPEN=1` | open browser | Do not launch the browser                     |
| `-h, --help` / `-v, --version` |                         |              | Show help / version                           |

### Latest version

- In a git checkout, `doctor` / `update` compare against the upstream branch (`git fetch` + `origin/<branch>` `package.json`, plus how many commits you are behind). Serving the app also prints a one-line notice when a newer version or new commits are available.
- Set `OPEN_MOBILE_REGISTRY` (e.g. `https://registry.npmjs.org`) to check and install from an npm registry instead — the `openmobile` name on npm is an unrelated package, so npm is never queried implicitly.
- Set `OPEN_MOBILE_NO_UPDATE_CHECK=1` to disable the startup notice.

`vp run serve` runs the same CLI straight from source (`server/cli.ts`) without packing. `vp preview` also mounts the agent API for smoke tests.

WebUSB needs a secure context, so keep using `http://localhost` / `http://127.0.0.1` or put an HTTPS proxy in front of the server.

## AI agent (Pi SDK)

The chat engine is [`@earendil-works/pi-coding-agent`](https://www.npmjs.com/package/@earendil-works/pi-coding-agent):

- `server/cli.ts` + `server/cli-args.ts` + `server/http-server.ts` — the `open-mobile` CLI and its HTTP server
- `server/pi-runtime.ts` — `AuthStorage` + `ModelRegistry` credentials and model discovery
- `server/agent-runs.ts` — one in-memory Pi `AgentSession` per browser conversation (SSE run stream)
- `server/phone-tools.ts` — Pi custom tools (`tap`, `swipe`, `typeText`, `screenshot`, …) that forward the call to the page and wait for the result
- `src/agent/providers/pi.ts` — browser provider: reads the SSE stream, executes tools with WebUSB, posts results back

Credentials come from `~/.pi` (pi's own `auth.json`) or the server environment:

```bash
OPENMOBILE_AI_API_KEY=sk-...          # OpenAI-compatible
OPENMOBILE_DEEPSEEK_API_KEY=sk-...    # DeepSeek
ANTHROPIC_API_KEY=sk-ant-...          # Anthropic
```

The settings button in the sidebar footer only picks the model: a searchable list fed by `GET /api/agent/models` (every `provider/model` that pi has credentials for, e.g. `openai/gpt-4.1-mini`, `deepseek/deepseek-chat`). The selected model is stored in `localStorage`; `VITE_AGENT_MODEL` in `.env` acts as the build-time default.

## Quality Gates

```bash
vp check
vp test
vp build
```
