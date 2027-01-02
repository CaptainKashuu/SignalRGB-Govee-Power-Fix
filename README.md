# Govee Power Aware — experimental v0.9

Independent SignalRGB network add-on; not affiliated with SignalRGB or Govee.
Supports H6004 bulbs and H619Z RGBIC Pro strips. No fixed local IP addresses,
MAC addresses, API keys, accounts or explicit power-on commands.

## Changes from v0.8

The H6004 went dark when the PC shut down, but remained responsive to a Google
Home color command. A dark/black LAN color with a logically ON power state
is a plausible cause: v0.8 sent pure black to the bulb and had no bulb
shutdown color restoration.

- H6004: suppress pure-black canvas frames. The bulb holds its last visible
  color instead of going dark while logically ON. This also handles the
  possibility that SignalRGB renders a black frame immediately before exit.
- H6004: capture the existing visible RGB color or white color temperature
  from genuine ON status before the first SignalRGB color write in each
  ON session. Restore it on normal shutdown only if the bulb has been
  changed and a recent ON response still confirms power. Never send an
  explicit power-on command, adjust brightness, or issue a guessed scene.
- H619Z: v0.8 streaming, heartbeat, polling, layout, and shutdown behavior
  unchanged. No Logitech changes.

## Install and test

1. Extract the archive; replace the three files in your existing add-on
   repository and commit them. Keep your v0.8 commit for rollback.
2. Fully quit SignalRGB, then relaunch it. Keep the stock Govee integration
   disabled and LAN Control enabled.
3. Confirm the device console reports [H6004 PA 0.9] and [H619Z PA 0.9].
4. Set a distinct color on each light in Govee Home while SignalRGB is closed.
5. Launch SignalRGB, change the effect, and verify both lights sync.
6. Turn both lights OFF through Google while SignalRGB runs; verify they stay
   off. Turn them ON and verify synchronization.
7. Shut down the computer normally with both lights on. Check whether the
   bulb remains visible or restores its previous color, and the strip restores
   as before. Ask Google to turn both lights OFF and ON.
8. Repeat with the lights OFF before shutdown; they should remain off.
9. If the bulb still goes dark, repeat by fully quitting SignalRGB without
   shutting down Windows. Compare the physical bulb and device console logs,
   including "Restored pre-SignalRGB bulb color" or "no restore command sent."

## Validation and limitations

Eight offline simulated cases passed, including black suppression, RGB and
white-temperature restoration, no extra write if untouched, OFF/stale/no-scene
suppression, per-ON-session capture, and packet-for-packet parity with v0.8's
H619Z renderer during 60 seconds of animation and shutdown.

This patch is not hardware-tested. Actual shutdown may terminate the network
service before the final command arrives; black-frame protection still applies
during rendering. Pure-black effect frames intentionally hold the bulb's last
visible color; use Google Home/Govee Home for true OFF. Brightness is not
changed by the integration, and non-black color restoration is best-effort
rather than an exact restoration of a dynamic Govee scene. A stale reply
intentionally prevents any restore write. If the regression worsens, revert
to the v0.8 commit and fully restart SignalRGB.
