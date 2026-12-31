# Govee H6004 Power Aware — experimental v0.2

Independent experimental SignalRGB network add-on for the Govee H6004 bulb. Not affiliated with SignalRGB or Govee. It never issues a power-on command and only updates color after a fresh LAN status response confirms that the bulb is on. No API keys, account information, fixed local addresses, or cloud services are used.

The add-on is **not validated on physical hardware**. Status notification routing is a live compatibility question. If status is missing, color is deliberately paused. Maximum update rate is approximately 2 colors per second, and there is a short race window between a status read and a color write.

## Install for testing

- Put the JS and QML files in the root of a Git repository that SignalRGB can read.
- Disable the original Govee add-on before enabling this one. Both use UDP port 4002. This experimental replacement detects only H6004 bulbs; other Govee devices will not synchronize through it.
- Use SignalRGB's Add-ons interface to add the repository URL. Fully quit and relaunch SignalRGB.
- Keep LAN Control enabled in Govee Home. Verify the device console shows `[H6004 PA 0.2] Active`.
- Test Solid Color first. Turn the bulb off and on through Google Home; observe the status logs and test color changes.
- To roll back, disable the experimental add-on and re-enable the original, then restart SignalRGB.

## Protocol references

- Govee LAN control documentation: https://app-h5.govee.com/user-manual/wlan-guide
- SignalRGB developer documentation: https://docs.signalrgb.com/developer/plugins/
