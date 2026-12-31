# Govee Power Aware — experimental v0.5

Independent SignalRGB network add-on; not affiliated with SignalRGB or Govee.
Supports the H6004 bulb and H619Z (3 m RGBIC Pro) strip. No fixed local IPs, MAC addresses, accounts, API keys, or explicit power-on commands.

- **H6004:** Same colorwc renderer, retry policy, 500 ms status polling and fresh-ON gating as v0.4. Physical power and solid-color behavior confirmed on the previous release.
- **H619Z:** Restores the stock plugin's DreamView/Razer 12-segment frame format. Up to approximately 30 RGB frames/second while a fresh LAN reply confirms the strip is ON. Polls power every 150 ms; pauses frames when power is OFF, unknown or older than 400 ms. Enters stream mode only when confirmed ON. No direct power command. Sends occasional identical frames to keep a static stream alive.
- A short race between external power changes and status replies remains. Streaming-mode behavior, actual achievable FPS and Google Home power control must be verified on the real strip. If power control regresses, return to v0.4.
- No Logitech plugin changes.

## Update

1. Extract this archive and replace all three corresponding files in the existing GitHub add-on repository. Commit the update.
2. Leave the original stock Govee add-on disabled (shared UDP port 4002).
3. Completely quit and reopen SignalRGB. Keep Govee LAN Control enabled.
4. Look for `[H619Z PA 0.5]` and `ON: segmented stream allowed.` in the H619Z console.
5. Test Neon Shift or another animated effect; then turn the desk strip off via Google Home while the effect is running, wait at least 5 seconds, and turn it on.
6. Verify H6004 power control and the G203 mouse are still working. If needed, restore the previous v0.4 repository commit and fully restart SignalRGB.

## Validation

JavaScript syntax checked. Simulated tests verify 12 separate RGB segments, frame checksum, rate limiting (25 frames/second with simulated 10 ms render cadence), static keepalive, independent device handling, pausing on OFF/unknown/stale status, resuming on confirmed ON, shutdown release only when ON, and preservation of the bulb renderer. Physical hardware not tested by the author.
