import Capacitor

// The bridge view controller of fishifry: registers the ways' in-app plugins.
// Capacitor 9 (docs/ios/custom-code): "add a capacitorDidLoad() method override and register the plugin";
// (docs/updating/9-0): "If your app uses a CAPBridgeViewController subclass, return it from
// makeUIViewController(context:) instead." CapacitorView.swift returns this class.
//
// The plugin sources are not in this folder. project.pbxproj compiles them into the App target from where the
// ways keep them (one copy each):
//   app/native/W1/ios/FishifryW1Plugin.swift   jsName FishifryW1
//   app/native/W4/ios/W4CapturePlugin.swift    jsName FishifryW4
// The web side reaches them through src/platform/bridge.ts (PLUGINS).
class FishifryBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(FishifryW1Plugin())
        bridge?.registerPluginInstance(W4CapturePlugin())
    }
}
