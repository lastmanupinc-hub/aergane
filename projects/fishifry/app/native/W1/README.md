# W1 device side

- `ios/FishifryW1Plugin.swift`: the Capacitor plugin (jsName `FishifryW1`) that answers `src/ways/W1/protocol.ts`. UNBUILT until a macOS build host exists. Wiring: add the file to the App target; register it in a `CAPBridgeViewController` subclass (`bridge?.registerPluginInstance(FishifryW1Plugin())`) that Main.storyboard names; add `NSPhotoLibraryUsageDescription` to Info.plist. The bridge maps `platform.call('W1.<method>', args)` to `FishifryW1.<method>(args)` and must pass a rejection's `code` through.
- Android: no native code. The platform's media library keeps no pre-edit original (facts: W1), so the way answers on Android without asking the device.
