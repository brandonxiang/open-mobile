# OpenMobile

OpenMobile is a React + Vite+ workspace for casting an Android device over USB into a browser-style review surface. It can run in a normal Chromium browser or inside the Electron desktop shell.

## Requirements

- Android phone with USB debugging enabled
- Chromium browser or the Electron shell
- Vite+ `vp` CLI

## Development

```bash
vp install
vp dev
```

Open the Vite URL, connect the Android phone, then click `Connect Android`.

## Electron

Start Vite and the Electron shell together:

```bash
vp run electron:dev
```

### Agent Provider

The app starts with the local Codex provider, which uses the machine's Codex CLI/runtime and does not need an app-level API key. Codex returns AI events that can include phone tool calls, and OpenMobile executes those calls against the connected Android device. The default Codex model is `gpt-5.4-mini` for faster phone-control turns; you can switch the model in the UI when deeper reasoning is needed.

If `codex` is not on `PATH`, set `OPENMOBILE_CODEX_PATH` before starting Electron. You can also set `OPENMOBILE_CODEX_TIMEOUT_MS` to override the default 240 second runtime timeout.
Electron prints concise agent logs by default. Set `OPENMOBILE_AGENT_DEBUG=1` to include Codex prompt/stdout/stderr previews, or `OPENMOBILE_AGENT_LOGS=0` to disable agent logs.
OpenMobile attempts to warm the Codex runtime through `codex remote-control start --json` on startup when the local Codex standalone daemon is available. Set `OPENMOBILE_CODEX_WARM_RUNTIME=0` to skip this. Agent logs include per-stage timings and whether a response was parsed early from stdout before Codex process shutdown.

To use the OpenAI provider, configure the key in the Electron/Node environment before starting Electron:

```bash
OPENMOBILE_AI_API_KEY=sk-... OPENMOBILE_AI_MODEL=gpt-4.1-mini vp run electron:dev
```

To use the DeepSeek provider, select `DeepSeek` in the app and configure a DeepSeek key:

```bash
OPENMOBILE_DEEPSEEK_API_KEY=sk-... OPENMOBILE_DEEPSEEK_MODEL=deepseek-v4-flash vp run electron:dev
```

You can also put provider settings in the project root `.env` file:

```bash
OPENMOBILE_DEEPSEEK_API_KEY=sk-...
OPENMOBILE_DEEPSEEK_MODEL=deepseek-v4-flash
OPENMOBILE_DEEPSEEK_BASE_URL=https://api.deepseek.com
```

The OpenAI-compatible base URLs default to `https://api.openai.com/v1` and `https://api.deepseek.com`. Override them with `OPENMOBILE_AI_BASE_URL` or `OPENMOBILE_DEEPSEEK_BASE_URL` when needed.

The renderer only stores the selected provider and model. API keys are read by Electron main process and are never bundled into the React app.

Run a production-style Electron smoke test:

```bash
vp run electron:preview
```

The Electron shell serves built assets through `openmobile://app/` so WebUSB, WebCodecs, and the scrcpy server binary can be loaded from a secure local origin.

## Quality Gates

```bash
vp check
vp test
vp build
```
