package com.amorfood.store;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FastScannerPlugin.class);
        registerPlugin(PosPrinterPlugin.class);
        registerPlugin(StoreDatabasePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
