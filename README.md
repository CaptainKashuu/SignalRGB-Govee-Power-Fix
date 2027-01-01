# Govee Power Aware — experimental v0.8

Independent SignalRGB network add-on; not affiliated with SignalRGB or Govee.
Supports H6004 bulbs and H619Z RGBIC Pro strips. No fixed local IP addresses,
MAC addresses, API keys, accounts or explicit power-on commands.

## Changes from v0.7

- H619Z: restores the stock DreamView renderer's periodic `status` heartbeat
  (once per second), alongside the usual `devStatus` power query at 500 ms.
  Queries are staggered and continue during a stale-power pause to recover
  when a genuine reply resumes. This reduces status-query traffic from v0.7.
- H619Z: keeps 12 independent segments and up to about 30 FPS. Keeps the
  two-second maximum ON-status age. A confirmed OFF, missing, or stale
  response pauses color and mode writes; no successful UDP send is treated
  as an affirmation of power. Brief stale intervals preserve stream mode.
- H619Z: device console reports the age/source of the last actual power
  response, and discovery console logs received replies or stale ages. These
  diagnostics distinguish missing replies from a renderer update problem.
- H6004: v0.7 renderer and polling policy are unchanged. No Logitech changes.

## Update and test

1. Extract the archive and replace its three files in the existing GitHub
   add-on repository. Commit, fully quit SignalRGB, and relaunch it.
2. Keep the stock Govee integration disabled and LAN Control enabled.
3. Confirm the H619Z device console shows `[H619Z PA 0.8]`.
4. Run Rainbow for at least two minutes. Check whether it freezes or flickers.
5. Test Google Home OFF and ON while Rainbow runs; verify the strip stays
   off for at least ten seconds before switching it back on.
6. Confirm the bulb and mouse still work. If power control regresses, revert
   to the previous Git commit and fully restart SignalRGB.
7. If the strip freezes again, send the screenshot containing response age,
   source, and any "Waiting for genuine power response" messages.

## Validation and limitations

Syntax and simulated tests pass: 60 seconds of continuous animation with
only the heartbeat replying, 12-segment packet layout and checksum, bounded
query traffic, invalid status ignored, pause after full response loss,
recovery after a genuine ON response, OFF suppression, and unchanged H6004
rendering code. This is not hardware-tested. The stock heartbeat may not
return a usable power response on a specific firmware; in that case the
new diagnostics will help identify the next step. The existing short
race between an external OFF and its reported power status remains.
