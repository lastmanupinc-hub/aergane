package com.fishifry.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.fishifry.app.ways.w4.W4CapturePlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // In-app plugins are registered before super.onCreate builds the bridge (Capacitor: Custom Native Android Code).
        // Way W4's capture plugin (source: app/native/W4/android, see app/build.gradle sourceSets).
        registerPlugin(W4CapturePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
