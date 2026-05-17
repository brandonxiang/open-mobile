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

The app starts with the local command provider, which does not need an AI key. It parses chat text into phone controls directly.

To use the OpenAI provider, configure the key in the Electron/Node environment before starting Electron:

```bash
OPENMOBILE_AI_API_KEY=sk-... OPENMOBILE_AI_MODEL=gpt-4.1-mini vp run electron:dev
```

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
