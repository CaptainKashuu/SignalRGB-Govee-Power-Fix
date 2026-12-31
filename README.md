# Govee Power Aware — experimental v0.4

Independent SignalRGB network add-on. Not affiliated with SignalRGB or Govee.
Supports the Govee H6004 bulb and H619Z strip using the documented uniform-color LAN protocol. It never sends a power-on command; a fresh confirmed-on LAN status is required before a color update. There are no fixed local IP addresses, MAC addresses, API keys or account details in the code.

- H6004: power and Solid Color synchronization physically confirmed on v0.3.
- H619Z: new v0.4 uniform-color support; simulated tests only. Live device behavior remains to be tested.
- Both devices are single-color only (no individually addressable RGBIC segments); approximately two color updates per second.
- Unknown or stale status prevents color output. A short race window between a status response and a color write remains.

## Install / update

1. Disable the stock Govee add-on, which also uses UDP port 4002.
2. Enable this add-on and fully restart SignalRGB.
3. Keep LAN Control enabled for each device in Govee Home.
4. Look for "Govee H6004 (Power Aware)" and "Govee H619Z (Power Aware)".
5. Test Solid Color and turn each device off and on independently through Google Home.
6. If needed, revert to v0.3 through the repository's commit history or disable this add-on and restore the stock integration.

Other Govee models are intentionally excluded. The strip's 12-pixel layout footprint samples its center to produce a uniform RGB color; it does not activate DreamView/Razer streaming.

## Protocol references

- Govee LAN API: https://app-h5.govee.com/user-manual/wlan-guide
- SignalRGB developer documentation: https://docs.signalrgb.com/developer/plugins/
