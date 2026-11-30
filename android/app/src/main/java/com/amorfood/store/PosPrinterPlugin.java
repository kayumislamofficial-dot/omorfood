package com.amorfood.store;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Base64;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(
        name = "PosPrinter",
        permissions = {
                @Permission(
                        strings = {
                                Manifest.permission.BLUETOOTH_CONNECT,
                                Manifest.permission.BLUETOOTH_SCAN
                        },
                        alias = "bluetooth"
                )
        }
)
public class PosPrinterPlugin extends Plugin {

    private static final String PREFS_NAME = "omar_pos_printer";
    private static final String KEY_TYPE = "printer_type";
    private static final String KEY_NAME = "printer_name";
    private static final String KEY_ADDRESS = "printer_address";
    private static final String KEY_PORT = "printer_port";
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private BluetoothSocket btSocket;
    private String connectedBtAddress;

    private boolean hasBluetoothPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT)
                    == PackageManager.PERMISSION_GRANTED
                    && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_SCAN)
                    == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    private BluetoothAdapter getBluetoothAdapter() {
        BluetoothManager bm = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        if (bm != null && bm.getAdapter() != null) {
            return bm.getAdapter();
        }
        return BluetoothAdapter.getDefaultAdapter();
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private void savePrinterPrefs(String type, String name, String address, int port) {
        prefs().edit()
                .putString(KEY_TYPE, type)
                .putString(KEY_NAME, name)
                .putString(KEY_ADDRESS, address)
                .putInt(KEY_PORT, port)
                .apply();
    }

    private JSObject getSavedPrinterObject() {
        String type = prefs().getString(KEY_TYPE, null);
        String name = prefs().getString(KEY_NAME, null);
        String address = prefs().getString(KEY_ADDRESS, null);
        int port = prefs().getInt(KEY_PORT, 9100);
        if (type == null || address == null) {
            return null;
        }
        // Ignore legacy USB entries cleanly if present from older builds
        if (!"bluetooth".equals(type) && !"wifi".equals(type)) {
            return null;
        }
        JSObject obj = new JSObject();
        obj.put("type", type);
        obj.put("name", name != null ? name : address);
        obj.put("address", address);
        if ("wifi".equals(type)) {
            obj.put("port", port);
        }
        return obj;
    }

    @PluginMethod
    public void getSavedPrinter(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("printer", getSavedPrinterObject());
        call.resolve(ret);
    }

    @PluginMethod
    public void disconnectPrinter(PluginCall call) {
        closeBtSocket();
        prefs().edit().clear().apply();
        JSObject ret = new JSObject();
        ret.put("disconnected", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openBluetoothSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Bluetooth সেটিংস খোলা যায়নি।");
        }
    }

    @PluginMethod
    public void listBluetoothPrinters(PluginCall call) {
        if (!hasBluetoothPermissions()) {
            requestPermissionForAlias("bluetooth", call, "btListCallback");
            return;
        }
        performListBluetooth(call);
    }

    @PermissionCallback
    private void btListCallback(PluginCall call) {
        if (!hasBluetoothPermissions()) {
            call.reject("Bluetooth প্রিন্টার ব্যবহারের অনুমতি পাওয়া যায়নি।");
            return;
        }
        performListBluetooth(call);
    }

    @SuppressLint("MissingPermission")
    private void performListBluetooth(PluginCall call) {
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null) {
            call.reject("এই ডিভাইসে Bluetooth সাপোর্ট নেই।");
            return;
        }
        if (!adapter.isEnabled()) {
            call.reject("Bluetooth বন্ধ আছে। দয়া করে ফোনের Bluetooth চালু করুন।");
            return;
        }
        JSArray printers = new JSArray();
        Set<BluetoothDevice> bonded = adapter.getBondedDevices();
        if (bonded != null) {
            for (BluetoothDevice dev : bonded) {
                JSObject item = new JSObject();
                item.put("type", "bluetooth");
                item.put("name", dev.getName() != null ? dev.getName() : "Bluetooth Printer");
                item.put("address", dev.getAddress());
                printers.put(item);
            }
        }
        JSObject ret = new JSObject();
        ret.put("printers", printers);
        call.resolve(ret);
    }

    @PluginMethod
    public void scanBluetoothPrinters(PluginCall call) {
        if (!hasBluetoothPermissions()) {
            requestPermissionForAlias("bluetooth", call, "btScanCallback");
            return;
        }
        performScanBluetooth(call);
    }

    @PermissionCallback
    private void btScanCallback(PluginCall call) {
        if (!hasBluetoothPermissions()) {
            call.reject("Bluetooth স্ক্যান করার অনুমতি পাওয়া যায়নি।");
            return;
        }
        performScanBluetooth(call);
    }

    @SuppressLint("MissingPermission")
    private void performScanBluetooth(PluginCall call) {
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null) {
            call.reject("এই ডিভাইসে Bluetooth সাপোর্ট নেই।");
            return;
        }
        if (!adapter.isEnabled()) {
            call.reject("Bluetooth বন্ধ আছে। দয়া করে ফোনের Bluetooth চালু করুন।");
            return;
        }

        final Map<String, JSObject> foundMap = Collections.synchronizedMap(new LinkedHashMap<>());
        Set<BluetoothDevice> bonded = adapter.getBondedDevices();
        if (bonded != null) {
            for (BluetoothDevice dev : bonded) {
                JSObject item = new JSObject();
                item.put("type", "bluetooth");
                item.put("name", dev.getName() != null ? dev.getName() : "Paired Printer");
                item.put("address", dev.getAddress());
                foundMap.put(dev.getAddress(), item);
            }
        }

        final Handler handler = new Handler(Looper.getMainLooper());
        final BroadcastReceiver[] receiverHolder = new BroadcastReceiver[1];
        final boolean[] completed = { false };

        Runnable finishScan = () -> {
            if (completed[0]) return;
            completed[0] = true;
            try {
                adapter.cancelDiscovery();
            } catch (Exception ignored) {
            }
            if (receiverHolder[0] != null) {
                try {
                    getContext().unregisterReceiver(receiverHolder[0]);
                } catch (Exception ignored) {
                }
            }
            JSArray arr = new JSArray();
            synchronized (foundMap) {
                for (JSObject item : foundMap.values()) {
                    arr.put(item);
                }
            }
            JSObject ret = new JSObject();
            ret.put("printers", arr);
            call.resolve(ret);
        };

        receiverHolder[0] = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                String action = intent.getAction();
                if (BluetoothDevice.ACTION_FOUND.equals(action)) {
                    BluetoothDevice dev = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                            ? intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice.class)
                            : intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                    if (dev != null && dev.getAddress() != null) {
                        String dName = dev.getName();
                        JSObject item = new JSObject();
                        item.put("type", "bluetooth");
                        item.put("name", (dName != null && !dName.trim().isEmpty()) ? dName : dev.getAddress());
                        item.put("address", dev.getAddress());
                        foundMap.put(dev.getAddress(), item);
                    }
                } else if (BluetoothAdapter.ACTION_DISCOVERY_FINISHED.equals(action)) {
                    handler.removeCallbacks(finishScan);
                    finishScan.run();
                }
            }
        };

        IntentFilter filter = new IntentFilter();
        filter.addAction(BluetoothDevice.ACTION_FOUND);
        filter.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
        ContextCompat.registerReceiver(getContext(), receiverHolder[0], filter, ContextCompat.RECEIVER_EXPORTED);

        try {
            if (adapter.isDiscovering()) {
                adapter.cancelDiscovery();
            }
            adapter.startDiscovery();
        } catch (Exception ignored) {
        }

        // Complete within ~6 seconds max so UI feels responsive
        handler.postDelayed(finishScan, 6000);
    }

    @PluginMethod
    public void connectBluetooth(PluginCall call) {
        if (!hasBluetoothPermissions()) {
            requestPermissionForAlias("bluetooth", call, "btConnectCallback");
            return;
        }
        performConnectBluetooth(call);
    }

    @PermissionCallback
    private void btConnectCallback(PluginCall call) {
        if (!hasBluetoothPermissions()) {
            call.reject("Bluetooth সংযোগের অনুমতি পাওয়া যায়নি।");
            return;
        }
        performConnectBluetooth(call);
    }

    private void performConnectBluetooth(PluginCall call) {
        String address = call.getString("address");
        String name = call.getString("name", "Bluetooth POS Printer");
        if (address == null || address.trim().isEmpty()) {
            call.reject("প্রিন্টারের Bluetooth ঠিকানা পাওয়া যায়নি।");
            return;
        }

        executor.execute(() -> {
            try {
                openBluetoothSocket(address.trim());
                savePrinterPrefs("bluetooth", name, address.trim(), 0);
                JSObject ret = new JSObject();
                ret.put("connected", true);
                ret.put("type", "bluetooth");
                ret.put("name", name);
                ret.put("address", address.trim());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Bluetooth প্রিন্টারে সংযোগ ব্যর্থ: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void discoverWifiPrinters(PluginCall call) {
        int port = call.getInt("port", 9100);
        executor.execute(() -> {
            Map<String, JSObject> found = Collections.synchronizedMap(new LinkedHashMap<>());

            // 1. NSD / mDNS check for network thermal printers advertising ESC/POS raw TCP
            CountDownLatch nsdLatch = new CountDownLatch(1);
            try {
                NsdManager nsdManager = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
                if (nsdManager != null) {
                    NsdManager.DiscoveryListener listener = new NsdManager.DiscoveryListener() {
                        @Override public void onDiscoveryStarted(String regType) {}
                        @Override public void onServiceFound(NsdServiceInfo serviceInfo) {
                            nsdManager.resolveService(serviceInfo, new NsdManager.ResolveListener() {
                                @Override public void onResolveFailed(NsdServiceInfo si, int err) {}
                                @Override public void onServiceResolved(NsdServiceInfo si) {
                                    InetAddress host = si.getHost();
                                    if (host != null && host.getHostAddress() != null) {
                                        int p = si.getPort() > 0 ? si.getPort() : port;
                                        String addr = host.getHostAddress() + ":" + p;
                                        JSObject item = new JSObject();
                                        item.put("type", "wifi");
                                        item.put("name", si.getServiceName() != null ? si.getServiceName() : ("Wi-Fi Printer (" + host.getHostAddress() + ")"));
                                        item.put("address", addr);
                                        item.put("port", p);
                                        found.put(addr, item);
                                    }
                                }
                            });
                        }
                        @Override public void onServiceLost(NsdServiceInfo si) {}
                        @Override public void onDiscoveryStopped(String serviceType) { nsdLatch.countDown(); }
                        @Override public void onStartDiscoveryFailed(String st, int err) { nsdLatch.countDown(); }
                        @Override public void onStopDiscoveryFailed(String st, int err) { nsdLatch.countDown(); }
                    };
                    nsdManager.discoverServices("_pdl-datastream._tcp.", NsdManager.PROTOCOL_DNS_SD, listener);
                    new Handler(Looper.getMainLooper()).postDelayed(() -> {
                        try {
                            nsdManager.stopServiceDiscovery(listener);
                        } catch (Exception ignored) {
                            nsdLatch.countDown();
                        }
                    }, 1800);
                } else {
                    nsdLatch.countDown();
                }
            } catch (Exception ignored) {
                nsdLatch.countDown();
            }

            // 2. Parallel fast /24 subnet TCP port scan (catches all non-mDNS Wi-Fi POS printers!)
            String localIp = getLocalIpv4Address();
            if (localIp != null) {
                int lastDot = localIp.lastIndexOf('.');
                if (lastDot > 0) {
                    String prefix = localIp.substring(0, lastDot + 1);
                    ExecutorService pool = Executors.newFixedThreadPool(36);
                    for (int i = 1; i <= 254; i++) {
                        final String candidateIp = prefix + i;
                        if (candidateIp.equals(localIp)) continue;
                        pool.execute(() -> {
                            try (Socket s = new Socket()) {
                                s.connect(new InetSocketAddress(candidateIp, port), 260);
                                String addr = candidateIp + ":" + port;
                                JSObject item = new JSObject();
                                item.put("type", "wifi");
                                item.put("name", "Wi-Fi POS Printer (" + candidateIp + ")");
                                item.put("address", addr);
                                item.put("port", port);
                                found.put(addr, item);
                            } catch (Exception ignored) {
                            }
                        });
                    }
                    pool.shutdown();
                    try {
                        pool.awaitTermination(2800, TimeUnit.MILLISECONDS);
                    } catch (InterruptedException ignored) {
                    }
                }
            }

            try {
                nsdLatch.await(2000, TimeUnit.MILLISECONDS);
            } catch (InterruptedException ignored) {
            }

            JSArray arr = new JSArray();
            synchronized (found) {
                for (JSObject item : found.values()) {
                    arr.put(item);
                }
            }
            JSObject ret = new JSObject();
            ret.put("printers", arr);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void connectWifi(PluginCall call) {
        String host = call.getString("host", "").trim();
        int port = call.getInt("port", 9100);
        String name = call.getString("name", "").trim();
        if (host.isEmpty()) {
            call.reject("Wi-Fi প্রিন্টারের IP ঠিকানা দিন।");
            return;
        }
        int safePort = (port >= 1 && port <= 65535) ? port : 9100;
        String finalName = name.isEmpty() ? ("Wi-Fi Printer (" + host + ")") : name;
        String address = host + ":" + safePort;

        executor.execute(() -> {
            try (Socket s = new Socket()) {
                s.connect(new InetSocketAddress(host, safePort), 3200);
                savePrinterPrefs("wifi", finalName, address, safePort);
                JSObject ret = new JSObject();
                ret.put("connected", true);
                ret.put("type", "wifi");
                ret.put("name", finalName);
                ret.put("address", address);
                ret.put("port", safePort);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Wi-Fi প্রিন্টারে (" + address + ") সংযোগ পাওয়া যায়নি: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void printBitmapBase64(PluginCall call) {
        String base64Png = call.getString("base64Png");
        int paperWidthMm = call.getInt("paperWidthMm", 80);
        if (base64Png == null || base64Png.trim().isEmpty()) {
            call.reject("প্রিন্ট করার ছবি তৈরি করা যায়নি।");
            return;
        }

        String savedType = prefs().getString(KEY_TYPE, null);
        String savedAddress = prefs().getString(KEY_ADDRESS, null);
        if (savedType == null || savedAddress == null || (!"bluetooth".equals(savedType) && !"wifi".equals(savedType))) {
            call.reject("কোনো Bluetooth বা Wi-Fi POS প্রিন্টার সংযুক্ত নেই। সেটিংস থেকে প্রিন্টার সংযুক্ত করুন।");
            return;
        }

        if ("bluetooth".equals(savedType) && !hasBluetoothPermissions()) {
            requestPermissionForAlias("bluetooth", call, "btPrintPermCallback");
            return;
        }

        executeBitmapPrint(call, base64Png, paperWidthMm, savedType, savedAddress);
    }

    @PermissionCallback
    private void btPrintPermCallback(PluginCall call) {
        if (!hasBluetoothPermissions()) {
            call.reject("Bluetooth প্রিন্ট করার অনুমতি পাওয়া যায়নি।");
            return;
        }
        String base64Png = call.getString("base64Png");
        int paperWidthMm = call.getInt("paperWidthMm", 80);
        String savedType = prefs().getString(KEY_TYPE, null);
        String savedAddress = prefs().getString(KEY_ADDRESS, null);
        if (savedType == null || savedAddress == null || base64Png == null) {
            call.reject("প্রিন্টার তথ্য অসম্পূর্ণ।");
            return;
        }
        executeBitmapPrint(call, base64Png, paperWidthMm, savedType, savedAddress);
    }

    private void executeBitmapPrint(
            PluginCall call,
            String base64Png,
            int paperWidthMm,
            String savedType,
            String savedAddress
    ) {
        executor.execute(() -> {
            try {
                String cleanBase64 = base64Png.contains(",")
                        ? base64Png.substring(base64Png.indexOf(',') + 1)
                        : base64Png;
                byte[] decoded = Base64.decode(cleanBase64, Base64.DEFAULT);
                Bitmap raw = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
                if (raw == null) {
                    call.reject("মেমো ইমেজ ডিকোড করা যায়নি।");
                    return;
                }
                int targetWidthPx = paperWidthMm <= 60 ? 384 : 576;
                byte[] escPosBytes = buildEscPosRasterPayload(raw, targetWidthPx);
                raw.recycle();

                sendPayloadToSavedPrinter(savedType, savedAddress, escPosBytes);

                JSObject ret = new JSObject();
                ret.put("printed", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("প্রিন্ট ব্যর্থ হয়েছে: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void printTestReceipt(PluginCall call) {
        int paperWidthMm = call.getInt("paperWidthMm", 80);
        String storeName = call.getString("storeName", "OMAR FOOD");

        String savedType = prefs().getString(KEY_TYPE, null);
        String savedAddress = prefs().getString(KEY_ADDRESS, null);
        String savedName = prefs().getString(KEY_NAME, savedAddress);
        if (savedType == null || savedAddress == null || (!"bluetooth".equals(savedType) && !"wifi".equals(savedType))) {
            call.reject("কোনো Bluetooth বা Wi-Fi প্রিন্টার সংযুক্ত নেই। আগে সেটিংস থেকে সংযুক্ত করুন।");
            return;
        }

        if ("bluetooth".equals(savedType) && !hasBluetoothPermissions()) {
            requestPermissionForAlias("bluetooth", call, "btTestPermCallback");
            return;
        }

        executeTestPrint(call, paperWidthMm, storeName, savedType, savedAddress, savedName);
    }

    @PermissionCallback
    private void btTestPermCallback(PluginCall call) {
        if (!hasBluetoothPermissions()) {
            call.reject("Bluetooth প্রিন্ট করার অনুমতি পাওয়া যায়নি।");
            return;
        }
        int paperWidthMm = call.getInt("paperWidthMm", 80);
        String storeName = call.getString("storeName", "OMAR FOOD");
        String savedType = prefs().getString(KEY_TYPE, null);
        String savedAddress = prefs().getString(KEY_ADDRESS, null);
        String savedName = prefs().getString(KEY_NAME, savedAddress);
        if (savedType == null || savedAddress == null) {
            call.reject("প্রিন্টার পাওয়া যায়নি।");
            return;
        }
        executeTestPrint(call, paperWidthMm, storeName, savedType, savedAddress, savedName);
    }

    private void executeTestPrint(
            PluginCall call,
            int paperWidthMm,
            String storeName,
            String savedType,
            String savedAddress,
            String savedName
    ) {
        executor.execute(() -> {
            try {
                int width = paperWidthMm <= 60 ? 384 : 576;
                Bitmap bmp = renderTestBitmap(width, paperWidthMm, storeName, savedName, savedType, savedAddress);
                byte[] escPosBytes = buildEscPosRasterPayload(bmp, width);
                bmp.recycle();

                sendPayloadToSavedPrinter(savedType, savedAddress, escPosBytes);

                JSObject ret = new JSObject();
                ret.put("printed", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("টেস্ট প্রিন্ট ব্যর্থ: " + e.getMessage());
            }
        });
    }

    private Bitmap renderTestBitmap(
            int width,
            int paperWidthMm,
            String storeName,
            String printerName,
            String printerType,
            String printerAddress
    ) {
        int height = 360;
        Bitmap bmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        canvas.drawColor(Color.WHITE);

        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(Color.BLACK);
        paint.setTextAlign(Paint.Align.CENTER);
        paint.setTypeface(Typeface.DEFAULT_BOLD);
        paint.setTextSize(width <= 384 ? 26f : 32f);
        canvas.drawText(storeName + " · ওমর ফুড", width / 2f, 46f, paint);

        paint.setTypeface(Typeface.DEFAULT);
        paint.setTextSize(width <= 384 ? 19f : 23f);
        canvas.drawText("ওয়্যারলেস POS প্রিন্টার টেস্ট সফল", width / 2f, 84f, paint);

        paint.setStrokeWidth(2f);
        canvas.drawLine(12f, 104f, width - 12f, 104f, paint);

        paint.setTextAlign(Paint.Align.LEFT);
        paint.setTextSize(width <= 384 ? 18f : 21f);
        canvas.drawText("প্রিন্টার: " + (printerName != null ? printerName : "-"), 16f, 140f, paint);
        canvas.drawText("সংযোগ: " + ("bluetooth".equals(printerType) ? "Bluetooth" : "Wi-Fi (" + printerAddress + ")"), 16f, 174f, paint);
        canvas.drawText("কাগজের মাপ: " + paperWidthMm + "mm (" + width + " px)", 16f, 208f, paint);

        String ts = new SimpleDateFormat("dd/MM/yyyy hh:mm a", Locale.US).format(new Date());
        canvas.drawText("সময়: " + ts, 16f, 242f, paint);

        canvas.drawLine(12f, 272f, width - 12f, 272f, paint);
        paint.setTextAlign(Paint.Align.CENTER);
        paint.setTypeface(Typeface.DEFAULT_BOLD);
        canvas.drawText("বাংলা ফন্ট ও ওয়্যারলেস প্রিন্ট রেডি!", width / 2f, 314f, paint);

        return bmp;
    }

    private void sendPayloadToSavedPrinter(String savedType, String savedAddress, byte[] payload) throws Exception {
        if ("bluetooth".equals(savedType)) {
            sendBluetoothPayload(savedAddress, payload);
        } else if ("wifi".equals(savedType)) {
            sendWifiPayload(savedAddress, payload);
        } else {
            throw new IllegalStateException("অসমর্থিত প্রিন্টার ধরন: " + savedType);
        }
    }

    /**
     * Opens a Bluetooth SPP RFCOMM socket with automatic fallback for budget & branded printers.
     */
    @SuppressLint("MissingPermission")
    private synchronized void openBluetoothSocket(String address) throws Exception {
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            throw new IOException("Bluetooth চালু নেই।");
        }
        if (btSocket != null && btSocket.isConnected() && address.equals(connectedBtAddress)) {
            return;
        }
        closeBtSocket();
        try {
            adapter.cancelDiscovery();
        } catch (Exception ignored) {
        }

        BluetoothDevice device = adapter.getRemoteDevice(address);
        BluetoothSocket socket = null;

        // Attempt 1: Standard secure SPP RFCOMM
        try {
            socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
            socket.connect();
        } catch (Exception firstErr) {
            if (socket != null) {
                try { socket.close(); } catch (Exception ignored) {}
                socket = null;
            }
            // Attempt 2: Insecure SPP RFCOMM (common fix for mobile thermal printers)
            try {
                socket = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID);
                socket.connect();
            } catch (Exception secondErr) {
                if (socket != null) {
                    try { socket.close(); } catch (Exception ignored) {}
                    socket = null;
                }
                // Attempt 3: Channel 1 reflection fallback
                try {
                    Method m = device.getClass().getMethod("createRfcommSocket", int.class);
                    socket = (BluetoothSocket) m.invoke(device, 1);
                    socket.connect();
                } catch (Exception thirdErr) {
                    if (socket != null) {
                        try { socket.close(); } catch (Exception ignored) {}
                    }
                    throw new IOException("সংযোগ করা যায়নি (" + thirdErr.getMessage() + ")");
                }
            }
        }

        btSocket = socket;
        connectedBtAddress = address;
    }

    private synchronized void sendBluetoothPayload(String address, byte[] payload) throws Exception {
        openBluetoothSocket(address);
        try {
            writeChunked(btSocket.getOutputStream(), payload);
        } catch (IOException firstErr) {
            closeBtSocket();
            openBluetoothSocket(address);
            writeChunked(btSocket.getOutputStream(), payload);
        }
    }

    private void sendWifiPayload(String address, byte[] payload) throws Exception {
        String host = address;
        int port = prefs().getInt(KEY_PORT, 9100);
        int colonIdx = address.lastIndexOf(':');
        if (colonIdx > 0) {
            host = address.substring(0, colonIdx);
            try {
                port = Integer.parseInt(address.substring(colonIdx + 1));
            } catch (NumberFormatException ignored) {
            }
        }

        try (Socket socket = new Socket()) {
            socket.setTcpNoDelay(true);
            socket.setSoTimeout(6000);
            socket.connect(new InetSocketAddress(host, port), 3500);
            OutputStream os = socket.getOutputStream();
            writeChunked(os, payload);
        }
    }

    private void writeChunked(OutputStream os, byte[] payload) throws IOException {
        int offset = 0;
        int chunkSize = 1024;
        while (offset < payload.length) {
            int len = Math.min(chunkSize, payload.length - offset);
            os.write(payload, offset, len);
            offset += len;
        }
        os.flush();
    }

    private synchronized void closeBtSocket() {
        if (btSocket != null) {
            try {
                btSocket.close();
            } catch (Exception ignored) {
            }
            btSocket = null;
        }
        connectedBtAddress = null;
    }

    private String getLocalIpv4Address() {
        try {
            List<NetworkInterface> interfaces = Collections.list(NetworkInterface.getNetworkInterfaces());
            for (NetworkInterface intf : interfaces) {
                if (!intf.isUp() || intf.isLoopback()) continue;
                Enumeration<InetAddress> addrs = intf.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (!addr.isLoopbackAddress() && addr instanceof Inet4Address) {
                        String host = addr.getHostAddress();
                        if (host != null && (host.startsWith("192.168.") || host.startsWith("10.") || host.startsWith("172."))) {
                            return host;
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    /**
     * Converts an Android Bitmap to ESC/POS GS v 0 monochrome raster graphics command.
     */
    private byte[] buildEscPosRasterPayload(Bitmap source, int targetWidthPx) {
        int scaledHeight = Math.max(
                1,
                Math.round((float) source.getHeight() * targetWidthPx / Math.max(1, source.getWidth()))
        );
        Bitmap scaled = Bitmap.createScaledBitmap(source, targetWidthPx, scaledHeight, true);

        Bitmap flat = Bitmap.createBitmap(targetWidthPx, scaledHeight, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(flat);
        c.drawColor(Color.WHITE);
        c.drawBitmap(scaled, 0f, 0f, null);
        if (scaled != source) {
            scaled.recycle();
        }

        int widthBytes = (targetWidthPx + 7) / 8;
        int[] pixels = new int[targetWidthPx * scaledHeight];
        flat.getPixels(pixels, 0, targetWidthPx, 0, 0, targetWidthPx, scaledHeight);
        flat.recycle();

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(0x1B);
        out.write(0x40);

        int bandHeight = 256;
        for (int startY = 0; startY < scaledHeight; startY += bandHeight) {
            int rows = Math.min(bandHeight, scaledHeight - startY);
            out.write(0x1D);
            out.write(0x76);
            out.write(0x30);
            out.write(0x00);
            out.write(widthBytes & 0xFF);
            out.write((widthBytes >> 8) & 0xFF);
            out.write(rows & 0xFF);
            out.write((rows >> 8) & 0xFF);

            for (int row = 0; row < rows; row++) {
                int y = startY + row;
                int rowOffset = y * targetWidthPx;
                for (int byteCol = 0; byteCol < widthBytes; byteCol++) {
                    int b = 0;
                    for (int bit = 0; bit < 8; bit++) {
                        int x = byteCol * 8 + bit;
                        if (x < targetWidthPx) {
                            int color = pixels[rowOffset + x];
                            int r = (color >> 16) & 0xFF;
                            int g = (color >> 8) & 0xFF;
                            int bl = color & 0xFF;
                            int luminance = (r * 299 + g * 587 + bl * 114) / 1000;
                            if (luminance < 165) {
                                b |= (1 << (7 - bit));
                            }
                        }
                    }
                    out.write(b);
                }
            }
        }

        out.write(0x1B);
        out.write(0x64);
        out.write(0x04);
        out.write(0x1D);
        out.write(0x56);
        out.write(0x42);
        out.write(0x00);

        return out.toByteArray();
    }

    @Override
    protected void handleOnDestroy() {
        closeBtSocket();
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
