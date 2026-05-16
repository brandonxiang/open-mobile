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
