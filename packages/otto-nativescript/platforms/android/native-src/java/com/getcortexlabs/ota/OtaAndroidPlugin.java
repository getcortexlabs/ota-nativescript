package com.getcortexlabs.ota;

import android.content.Context;
import android.util.Log;

import com.tns.internal.Plugin;

/**
 * Invoked by com.tns.RuntimeHelper via com.tns.Util.runPlugin before APK asset
 * extraction and before V8 initializes.
 */
public final class OtaAndroidPlugin implements Plugin {
    private static final String TAG = "CortexOta";

    public OtaAndroidPlugin() {
    }

    @Override
    public boolean execute(Context context) {
        try {
            return OtaBootstrapper.prepareBoot(context);
        } catch (Throwable t) {
            Log.e(TAG, "OTA boot preparation failed; falling back to default NativeScript extraction", t);
            return false;
        }
    }
}
