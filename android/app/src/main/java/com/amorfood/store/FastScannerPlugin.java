package com.amorfood.store;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
        name = "FastScanner",
        permissions = {
                @Permission(strings = { Manifest.permission.CAMERA }, alias = "camera")
        }
)
public class FastScannerPlugin extends Plugin {

    @PluginMethod
    public void openScanner(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermissionCallback");
            return;
        }
        launchScanner(call);
    }

    @PermissionCallback
    private void cameraPermissionCallback(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            launchScanner(call);
        } else {
            call.reject("ক্যামেরার অনুমতি পাওয়া যায়নি।");
        }
    }

    private void launchScanner(PluginCall call) {
        boolean beepEnabled = call.getBoolean("beepEnabled", true);
        boolean vibrateEnabled = call.getBoolean("vibrateEnabled", true);

        Intent intent = new Intent(getContext(), BarcodeScannerActivity.class);
        intent.putExtra(BarcodeScannerActivity.EXTRA_BEEP, beepEnabled);
        intent.putExtra(BarcodeScannerActivity.EXTRA_VIBRATE, vibrateEnabled);
        startActivityForResult(call, intent, "handleScanResult");
    }

    @ActivityCallback
    private void handleScanResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        JSObject ret = new JSObject();
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            String code = result.getData().getStringExtra(BarcodeScannerActivity.EXTRA_RESULT_BARCODE);
            if (code != null && !code.trim().isEmpty()) {
                ret.put("barcode", code.trim());
                ret.put("cancelled", false);
                call.resolve(ret);
                return;
            }
        }
        ret.put("barcode", "");
        ret.put("cancelled", true);
        call.resolve(ret);
    }
}
