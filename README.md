# Govee Power Aware — experimental v0.6

Independent SignalRGB network add-on; not affiliated with SignalRGB or Govee.
Supports H6004 bulbs and H619Z (3 m RGBIC Pro) strips. No fixed local IPs,
MAC addresses, accounts, API keys, or explicit power-on commands.

## Changes from v0.5

- H619Z: increases the ON-status freshness window from 400 ms to 2,000 ms.
  The v0.5 device console showed frequent stale-status pauses and DreamView
  reinitializations even while the strip was on.
- H619Z: pauses frames when ON status exceeds 2 seconds of age. A brief
  stale-ON interval (under 5 seconds) no longer clears the DreamView state;
  the next confirmed ON reply resumes frames without sending another mode
  command. An explicit OFF, invalid status, or a gap of 5 seconds or more
  invalidates the mode and requires a new confirmed ON before entering it.
- H619Z: retains v0.5's 12-segment DreamView frame format, frame pacing,
  status polling at 150 ms, and static-frame keepalive.
- H6004 renderer and 500 ms status polling are unchanged. No Logitech changes.

## Update

1. Extract this archive and replace the three corresponding files in the
   existing GitHub add-on repository. Commit the update.
2. Leave the original stock Govee add-on disabled (shared UDP port 4002).
3. Completely quit and reopen SignalRGB. Keep Govee LAN Control enabled.
4. Look for `[H619Z PA 0.6]` in the H619Z console.
5. Run Solid Color for two minutes. Watch for flicker and repeated mode
   requests. Then run an animated effect and verify smooth segmented color.
6. While the effect is running, turn the strip OFF with Google Home.
   Confirm it stays OFF for at least 10 seconds. Turn it back ON and
   confirm that SignalRGB resumes. Also verify the ceiling bulb.

## Validation and limitations

JavaScript syntax checked and simulated renderer tests exercise periodic
status replies, short stale gaps, prolonged outages, OFF/ON transitions,
frame checksums and 12 independent segments, and startup/shutdown gating.
Physical hardware has not been tested by the author. The underlying UDP
status delivery cadence is not known. Extending the ON freshness window
allows a longer race before an OFF reply is seen; confirm Google Home
power control on the real strip. If the strip turns itself back on, stop
testing and return to the v0.5 repository commit, then restart SignalRGB.
