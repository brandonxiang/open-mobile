# Record once, replay on schedule (Replay)

A memory is a sequence of actions with semantic anchors. Record a path by hand on the mirror or straight from an agent run, clean it up, then replay it on demand or on a plan — for regression checks or unattended routines.

## What a memory is

Every memory stores steps in one shared shape, regardless of how it was recorded. Each step carries the action (`tap`, `swipe`, `type`, `key`, launch app), the control-tree node it targeted, and the raw coordinates as a last-resort fallback.

- Stored as JSON under `~/.openmob/memories/<id>.json`, with the recent 20 runs in `<id>.runs.json`.
- Anchors keep the id, text, content-desc and bounds as screen fractions, so a resolution change does not break replay.
- Runs stop at the first failing step and keep the screenshot plus the expected step.

## Two recording sources, never mixed

| Source | How you record                                                                                                                                     |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manual | Tap, swipe and type directly on the mirrored phone. Each gesture resolves its anchor from a control-tree dump taken before the touch lands.        |
| Agent  | Start an agent recording in the conversation; the phone-tool calls of that one run are captured as steps and stop automatically when the run ends. |

> A memory keeps exactly one source, fixed at creation. While a manual recording runs the chat composer is disabled; while an agent recording runs the mirror does not accept input. Steps of the same source can be reordered or deleted later, but steps from the other source can never be appended.

## How replay finds the target

1. **resource-id** match; if several nodes share it, the closest one wins.
2. **text** match, then **content-desc**.
3. **relative bounds** — stored as fractions of the recording screen and remapped to the current resolution.
4. **last resort:** the recorded absolute point, scaled to the current screen.

Before any gesture the replayer polls the control tree until two consecutive dumps are identical (4 s timeout), so a slow screen or a pop-up does not make it tap thin air.

## A memory file

```json
{
  "id": "…",
  "name": "Daily check-in",
  "source": "manual",
  "packageName": "com.demo",
  "screen": { "width": 1080, "height": 2400 },
  "schedule": { "enabled": true, "rule": { "kind": "daily", "at": "09:00" } },
  "nextRunAt": "…",
  "steps": [
    {
      "title": "点击 签到",
      "action": { "tool": "tap", "x": 540, "y": 600 },
      "anchor": {
        "id": "com.demo:id/checkin",
        "text": "签到",
        "relBounds": { "left": 0.09, "top": 0.21, "right": 0.91, "bottom": 0.29 }
      },
      "point": { "x": 540, "y": 600 }
    }
  ]
}
```

## Cleanup and side-effect warnings

- Taps that hit no control node are dropped; adjacent identical swipes are merged.
- When recording ends a review dialog lists the steps and warns about risky targets (pay, order, transfer, delete, send code); you can keep or discard the recording.
- The memory detail page shows the same warning, and lets you reorder or delete steps, rename or delete the whole memory.

## Running a replay

1. Check the foreground app; launch the recorded package if it is not in front.
2. Wait for the screen to settle, then resolve the anchor and scale coordinates.
3. Execute the action and record its duration and matched point.
4. Stop on the first failure, capture a screenshot, keep the failed step index.
5. Append the run to the history (up to 20 runs, newest first).

- Runs made from the UI poll progress every 400 ms: the current step lights up, the button turns into Cancel, and cancelled runs are recorded as `cancelled`.
- A failed run offers **Retry this step** (`POST /api/memories/:id/run` with `fromStep`), **Run again** and **Record again** (starts a new manual recording).

## Schedules and the local scheduler

Enable a plan on the memory detail page. Pick an interval in minutes, a daily `HH:mm`, or weekly days + `HH:mm`. `nextRunAt` is stored on the memory and recomputed after every run.

- The scheduler runs inside the local sidecar — no browser tab has to be open.
- No device connected? The run is recorded as failed (“device offline”) and the plan advances.
- Device busy (recording, agent run, another replay)? The tick is deferred without advancing `nextRunAt` and retried on the next tick.

## Device mutex

One holder at a time per device serial. Holders are replay, scheduled run, manual recording and agent run. A conflict surfaces as a clear busy message (HTTP 409 for the API, an error card in the UI); an abandoned manual recording lock expires after 60 minutes. The lock lives in the sidecar process, so a separate CLI process is not coordinated with a running server.

## Storage and command line

```bash
# list memories with schedule and last result
openmob memories

# replay now on a specific device
openmob replay <memory-id> --serial emulator-5554

# memory files on disk
~/.openmob/memories/<id>.json        # steps, schedule, nextRunAt
~/.openmob/memories/<id>.runs.json   # last 20 runs + failure screenshots
```

> **Not in this phase:** parameterized variables (accounts, codes, amounts), agent self-healing on failure, JUnit/CI reports, push notifications, per-step screenshots.
