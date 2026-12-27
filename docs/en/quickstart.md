# Quick start

You need Node.js 20+, `adb` on your `PATH`, a Chromium-based browser and an Android phone with USB debugging enabled — or an emulator already visible in `adb devices`.

## Install and run

```bash
# clone, build the web app and pack the CLI
git clone https://github.com/brandonxiang/openmob.git
cd openmob
vp install
vp run build
vp link

# start the local server and open the browser
openmob
```

> WebCodecs needs a secure context: use `http://localhost` or `http://127.0.0.1`, or put HTTPS in front of the server.

Or install from npm:

```bash
npm install -g openmob
openmob
```

## Useful commands

- `openmob doctor` — reports Node, web build, Pi models, adb devices, port and update state.
- `openmob update` — upgrades from git or your package manager and warns when you fall behind upstream.
- `openmob --port 4173 --host 127.0.0.1` — pick a port or bind host; serving also prints where the web app and agent API live.
- `VITE_AGENT_MODEL=…` — set the default model at build time; the sidebar picker overrides it per browser.

## Android emulator

OpenMob only talks to devices through `adb`, so an emulator works the same way as a phone. Start your AVD, confirm it shows up, then pick it in the top bar:

```bash
~/Library/Android/sdk/emulator/emulator -avd <name> &
adb devices -l
openmob
```
