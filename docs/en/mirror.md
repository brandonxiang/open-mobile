# Screen mirroring (Mirror)

A real Android screen in a browser tab, with two-way input. Works the same for a USB phone and an AVD already visible to `adb`.

The server bootstraps scrcpy through `adb forward` and streams H.264 to the page. WebCodecs decodes it in the browser; pointer, key and text events travel back over `/api/device/control` as real touch gestures and key events.

Pick a device from the header, or let OpenMob pick the first authorized one. Stream metadata carries the session id, codec and video size so coordinates map back to the device correctly.

## What this module gives you

- Live H.264 stream of a USB phone or Android emulator.
- Touch, swipe, long-press and text input forwarded from the browser canvas.
- Back / Home / Recents keys, plus a text box for ASCII input.
- A device UI endpoint that returns the parsed control tree, foreground package and screen size.

## Device API

```text
# list ready devices
GET  /api/device/devices

# open the H.264 stream (metadata + video frames)
GET  /api/device/stream?serial=emulator-5554

# current control tree + foreground app + screen size
POST /api/device/ui        { "serial": "emulator-5554" }
```
