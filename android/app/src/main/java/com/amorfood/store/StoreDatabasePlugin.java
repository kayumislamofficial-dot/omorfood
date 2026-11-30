package com.amorfood.store;

import android.content.ContentValues;
import android.content.Context;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "StoreDatabase")
public class StoreDatabasePlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private StoreDbHelper dbHelper;

    @Override
    public void load() {
        dbHelper = new StoreDbHelper(getContext());
    }

    @PluginMethod
    public void syncProducts(PluginCall call) {
        String productsJson = call.getString("productsJson", "[]");
        executor.execute(() -> {
            try {
                JSONArray arr = new JSONArray(productsJson);
                SQLiteDatabase db = dbHelper.getWritableDatabase();
                db.beginTransaction();
                try {
                    db.delete("products", null, null);
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject item = arr.getJSONObject(i);
                        ContentValues cv = new ContentValues();
                        cv.put("id", item.optString("id"));
                        cv.put("barcode", item.optString("barcode"));
                        cv.put("name_bn", item.optString("nameBn"));
                        cv.put("name_en", item.optString("nameEn"));
                        cv.put("search_keywords", item.optString("searchKeywords"));
                        cv.put("selling_price", item.optDouble("sellingPrice", 0));
                        cv.put("purchase_price", item.optDouble("purchasePrice", 0));
                        cv.put("unit", item.optString("unit"));
                        cv.put("category_id", item.optString("categoryId"));
                        cv.put("category_name", item.optString("categoryName"));
                        cv.put("version", item.optInt("version", 1));
                        db.insertWithOnConflict("products", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
                    }
                    db.setTransactionSuccessful();
                } finally {
                    db.endTransaction();
                }
                JSObject ret = new JSObject();
                ret.put("count", arr.length());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("SQLite product sync error: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void upsertVipCustomer(PluginCall call) {
        String customerJson = call.getString("customerJson", "{}");
        executor.execute(() -> {
            try {
                JSONObject c = new JSONObject(customerJson);
                SQLiteDatabase db = dbHelper.getWritableDatabase();
                ContentValues cv = new ContentValues();
                cv.put("id", c.optString("id"));
                cv.put("phone", c.optString("phone"));
                cv.put("name", c.optString("name"));
                cv.put("address", c.optString("address"));
                cv.put("total_memos", c.optInt("totalMemos", 1));
                cv.put("updated_at", System.currentTimeMillis());
                db.insertWithOnConflict("vip_customers", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
                JSObject ret = new JSObject();
                ret.put("saved", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("SQLite customer upsert error: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void saveVipMemo(PluginCall call) {
        String memoJson = call.getString("memoJson", "{}");
        executor.execute(() -> {
            try {
                JSONObject m = new JSONObject(memoJson);
                SQLiteDatabase db = dbHelper.getWritableDatabase();
                ContentValues cv = new ContentValues();
                cv.put("id", m.optString("id"));
                cv.put("customer_id", m.optString("customerId"));
                cv.put("customer_phone", m.optString("customerPhone"));
                cv.put("memo_number", m.optString("memoNumber"));
                cv.put("memo_date_iso", m.optString("memoDateIso"));
                cv.put("payload_json", memoJson);
                cv.put("drive_file_id", m.optString("driveFileId"));
                cv.put("pending_sync", m.optBoolean("pendingSync", false) ? 1 : 0);
                db.insertWithOnConflict("vip_memos", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
                JSObject ret = new JSObject();
                ret.put("saved", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("SQLite memo save error: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void markMemoSynced(PluginCall call) {
        String id = call.getString("id", "");
        String driveFileId = call.getString("driveFileId", "");
        if (id.isEmpty()) {
            call.reject("Missing memo id");
            return;
        }
        executor.execute(() -> {
            try {
                SQLiteDatabase db = dbHelper.getWritableDatabase();
                ContentValues cv = new ContentValues();
                cv.put("drive_file_id", driveFileId);
                cv.put("pending_sync", 0);
                db.update("vip_memos", cv, "id = ?", new String[]{id});
                JSObject ret = new JSObject();
                ret.put("updated", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("SQLite mark synced error: " + e.getMessage());
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (dbHelper != null) {
            dbHelper.close();
        }
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    private static final class StoreDbHelper extends SQLiteOpenHelper {
        private static final String DB_NAME = "omar_food_store.db";
        private static final int DB_VERSION = 1;

        StoreDbHelper(Context context) {
            super(context, DB_NAME, null, DB_VERSION);
        }

        @Override
        public void onCreate(SQLiteDatabase db) {
            db.execSQL("CREATE TABLE IF NOT EXISTS products ("
                    + "id TEXT PRIMARY KEY, "
                    + "barcode TEXT, "
                    + "name_bn TEXT, "
                    + "name_en TEXT, "
                    + "search_keywords TEXT, "
                    + "selling_price REAL, "
                    + "purchase_price REAL, "
                    + "unit TEXT, "
                    + "category_id TEXT, "
                    + "category_name TEXT, "
                    + "version INTEGER)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)");

            db.execSQL("CREATE TABLE IF NOT EXISTS vip_customers ("
                    + "id TEXT PRIMARY KEY, "
                    + "phone TEXT, "
                    + "name TEXT, "
                    + "address TEXT, "
                    + "total_memos INTEGER, "
                    + "updated_at INTEGER)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_vip_customers_phone ON vip_customers(phone)");

            db.execSQL("CREATE TABLE IF NOT EXISTS vip_memos ("
                    + "id TEXT PRIMARY KEY, "
                    + "customer_id TEXT, "
                    + "customer_phone TEXT, "
                    + "memo_number TEXT, "
                    + "memo_date_iso TEXT, "
                    + "payload_json TEXT, "
                    + "drive_file_id TEXT, "
                    + "pending_sync INTEGER)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_vip_memos_phone ON vip_memos(customer_phone)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_vip_memos_customer ON vip_memos(customer_id)");
        }

        @Override
        public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
            // Preserve data across upgrades unless schema version explicitly changes
        }
    }
}
