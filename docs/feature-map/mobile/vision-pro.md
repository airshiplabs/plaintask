# Apple Vision Pro

The iPad app runs on Apple Vision Pro as a compatible app, in one window with the sidebar layout. It has no visionOS code of its own.

## Sub-features

- `vision-runs` — the app built for the iOS Simulator installs on a Vision Pro simulator, starts, and shows the tasks in its folder. No test: the recipe below.

  ```sh
  V="$(xcrun simctl create plaintask-verify-vision com.apple.CoreSimulator.SimDeviceType.Apple-Vision-Pro-4K com.apple.CoreSimulator.SimRuntime.xrOS-27-2)"
  xcrun simctl boot "$V" && xcrun simctl bootstatus "$V"
  xcrun simctl install "$V" <the Plaintask.app that control-mobile build made>
  G="$(xcrun simctl get_app_container "$V" com.airshiplabs.plaintask group.com.airshiplabs.plaintask)"
  mkdir -p "$G/Tasks" && cp .verify/mobile/Inbox.md .verify/mobile/Tasks.md .verify/mobile/Trash.md "$G/Tasks/"
  xcrun simctl launch "$V" com.airshiplabs.plaintask
  sleep 40 && xcrun simctl io "$V" screenshot vision.png
  xcrun simctl delete "$V"
  ```

  The screenshot shows the window with the sidebar, `Inbox 3`, `Today 1` and the rows `Buy milk`, `Call mum`, `Water plants`.

## Gotchas

- The window stays white for up to 40 s after a boot while the simulator starts its web view.
- `control-mobile` does not drive a Vision Pro simulator: no tap or key is sent there. Taps and keys are proved on the iPad.
- Offering the app on Vision Pro in the App Store is a setting in App Store Connect, on by default for an iPad app.
