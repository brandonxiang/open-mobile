# Command line

The CLI starts the sidecar (web app + agent API + scheduler) or runs a single job against a connected device.

## Commands

| Command                    | Description                                                              |
| -------------------------- | ------------------------------------------------------------------------ |
| `openmob`, `openmob serve` | Start the local server (default) and open the browser.                   |
| `openmob replay <id>`      | Replay one memory now on the connected device.                           |
| `openmob memories`         | List memories with source, steps, last result and next run.              |
| `openmob doctor`           | Check Node.js, web build, Pi models, adb devices, port and update state. |
| `openmob update`           | Upgrade to the latest version from git or your package manager.          |
| `openmob help`             | Show usage.                                                              |

## Options

| Flag                | Env                    | Default               | Description                                    |
| ------------------- | ---------------------- | --------------------- | ---------------------------------------------- |
| `-p, --port <port>` | `PORT`                 | `4173`                | Port to listen on (auto-increments when busy). |
| `--host <host>`     | `HOST`                 | `127.0.0.1`           | Host to bind.                                  |
| `--dist <dir>`      | `OPENMOB_DIST`         | `./dist`              | Directory with the built web app.              |
| `--serial <id>`     |                        | first ready device    | Device serial for `replay`.                    |
| `--no-open`         | `OPENMOB_NO_OPEN=1`    | open browser          | Do not launch the browser.                     |
|                     | `OPENMOB_MEMORIES_DIR` | `~/.openmob/memories` | Where memories and run history are stored.     |

## Environment

- `OPENMOB_AI_API_KEY`, `OPENMOB_DEEPSEEK_API_KEY`, `ANTHROPIC_API_KEY` — model credentials (or use `~/.pi/auth.json`).
- `OPENMOB_SESSIONS_DIR` — where conversations are stored (default `~/.openmob/sessions`).
- `OPENMOB_MEMORIES_DIR` — where memories and run history are stored (default `~/.openmob/memories`).
- `OPENMOB_REGISTRY` — npm registry for update checks (npm is never queried implicitly).
- `OPENMOB_NO_UPDATE_CHECK=1` — disable the startup update notice.
