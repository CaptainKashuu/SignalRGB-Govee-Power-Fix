# Govee Power Aware — experimental v0.7

Independent SignalRGB network add-on; not affiliated with SignalRGB or Govee.
Supports H6004 bulbs and H619Z (3 m RGBIC Pro) strips. No fixed local IPs,
MAC addresses, accounts, API keys, or explicit power-on commands.

## Changes from v0.6

- H6004: uses the newest Canvas color on a paced 125 ms output interval,
  rather than waiting for a separate power-status response for every
  changed color. This raises the software cap to 8 color updates/second
  during animations. It uses the existing LAN colorwc command.
- H6004: retains the 500 ms status polling and original 1,000 ms maximum
  ON-status age. No color writes are made on confirmed OFF, stale status or
  unknown power. Unchanged static colors are not continuously sent;
  unconfirmed static colors get at most three attempts, spaced 1.5 seconds
  apart and requiring a subsequent status response for a retry.
- H619Z: retains v0.6 streaming unchanged, including 12 independent RGB
  segments, up to 30 fps, 2-second ON-status freshness and no unnecessary
  re-entry into DreamView during brief stale intervals.
- No Logitech changes.

## Update and test

1. Extract this archive and replace the three corresponding files in the
   existing GitHub add-on repository. Commit the update.
2. Leave the stock Govee add-on disabled (shared UDP port 4002).
3. Completely quit and reopen SignalRGB. Keep Govee LAN Control enabled.
4. Look for `[H6004 PA 0.7]` in the bulb console.
5. Disable the desk strip temporarily and compare the bulb's response to
   a static color and a slow animated effect. Watch for flicker.
6. While animation is running, turn the bulb OFF with Google Home and
   confirm it stays OFF for at least ten seconds. Turn it back ON.
7. Enable the desk strip, verify both devices animate and test both OFF/ON
   controls again.

## Validation and limitations

JavaScript syntax and simulated tests pass: elevated bulb color cadence,
rate limiting, changed-solid-color responsiveness, static retry cap,
confirmed static deduplication, unknown/OFF/stale gating, fresh ON recovery,
and the v0.6 strip frame and power checks. The strip-rendering code is
unchanged. Hardware performance is not guaranteed; the bulb may apply LAN
commands more slowly than the software cap. The new independent color
cadence can send color writes between power polls, creating a longer race
than v0.6 if an external OFF command has not yet reached the renderer.
If the bulb wakes itself up or flickers, stop testing and roll back the
repository to v0.6, then completely restart SignalRGB.
