# OpenMobile

OpenMobile is a React + Vite+ web app for casting an Android device over USB into a browser-style review surface. Everything runs in the browser: WebUSB talks to the device, WebCodecs decodes the screen stream, and the AI agent drives the phone through tool calls.

## Requirements

- Android phone with USB debugging enabled
- Chromium-based browser (WebUSB + WebCodecs)
- Vite+ `vp` CLI

## Development

```bash
vp install
vp dev
```

Open the Vite URL (a secure context is required for WebUSB: `http://localhost` works, other hosts need HTTPS), connect the Android phone, then click `Connect Android`.

## Production build

```bash
vp build
vp preview
```

The built `dist/` folder is a static site. Serve it over HTTPS (or `localhost`) so WebUSB, WebCodecs, and the scrcpy server binary load from a secure origin.

## Agent Provider

The AI agent calls an OpenAI-compatible `/chat/completions` endpoint directly from the browser with function calling. Phone tools (tap, swipe, type, screenshot, launch app …) are executed in the page against the connected device.

Click the settings button in the sidebar footer to set:

- **Base URL** — default `https://api.openai.com/v1`; for DeepSeek use `https://api.deepseek.com/v1`
- **Model** — default `gpt-4.1-mini`; for DeepSeek use `deepseek-chat`
- **API Key** — your key

Settings are kept in `localStorage`, so the API key stays in this browser. They can also be provided as build-time defaults in `.env`:

```bash
VITE_AGENT_BASE_URL=https://api.openai.com/v1
VITE_AGENT_MODEL=gpt-4.1-mini
VITE_AGENT_API_KEY=sk-...
```

Values saved in the settings dialog take precedence over the `.env` defaults.

## Quality Gates

```bash
vp check
vp test
vp build
```
