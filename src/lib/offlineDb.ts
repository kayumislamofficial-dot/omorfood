import {
  normalizeStaffRole,
  type Category,
  type OwnerCredentialsRecord,
  type PriceHistoryEntry,
  type PrinterDeviceInfo,
  type Product,
  type StaffProfile,
  type StaffRole,
  type StoreSettings,
  type VipCustomer,
  type VipMemo,
} from '../types/store';
import { buildSearchKeywords, normalizeBarcode } from './format';
import { isAndroidNative, StoreDatabaseNative } from './nativeBridge';

const DB_NAME = 'omor_food_offline_v2';
const DB_VERSION = 4;
const STORE_SNAPSHOT = 'snapshot';
const STORE_PENDING_BARCODES = 'pending_barcodes';
const STORE_VIP_CUSTOMERS = 'vip_customers';
const STORE_VIP_MEMOS = 'vip_memos';
const STORE_PENDING_PRODUCTS = 'pending_products';
const STORE_PENDING_STAFF = 'pending_staff';

export const STAFF_SESSION_STORAGE_KEY = 'omor_food_staff_session_v1';

export interface CachedDeviceAuth {
  email: string;
  isAuthorized: boolean;
  isDeviceAdmin: boolean;
  savedAt: number;
  storePassSalt?: string;
  storePassHash?: string;
}

export interface PersistedStaffSession {
  staff: StaffProfile;
  unlockedAt: number;
  lastActivityAt: number;
}

export interface PendingOfflineBarcode {
  barcode: string;
  scannedAt: number;
  scannedByName: string;
}

export interface OfflineProductInput {
  nameBn: string;
  nameEn: string;
  barcode: string;
  purchasePrice: number;
  sellingPrice: number;
  categoryId: string;
  categoryName: string;
  unit: string;
  hasStock: boolean;
  stockQty: number;
  lowStockThreshold: number;
  imageUrl: string;
}

export interface PendingProductMutation {
  id: string;
  action: 'create' | 'update';
  input: OfflineProductInput;
  baseProduct?: Product;
  actor: { staffId: string; name: string; role: StaffProfile['role'] | 'owner' };
  queuedAt: number;
  syncError?: string;
}

export interface PendingStaffMutation {
  id: string;
  action: 'create' | 'update' | 'delete';
  name: string;
  staffCode: string;
  role: StaffRole;
  isActive: boolean;
  queuedAt: number;
  syncError?: string;
}

export interface OfflineSnapshot {
  deviceAuth: CachedDeviceAuth | null;
  activeSession: PersistedStaffSession | null;
  ownerAuth: OwnerCredentialsRecord | null;
  savedPrinter: PrinterDeviceInfo | null;
  autoPrintOnSave: boolean;
  categories: Category[];
  products: Product[];
  staff: StaffProfile[];
  priceHistory: PriceHistoryEntry[];
  settings: { data: StoreSettings | null; exists: boolean } | null;
  driveFolderLink: string | null;
  lastSyncAt: number | null;
  pendingBarcodes: PendingOfflineBarcode[];
  pendingProductMutations: PendingProductMutation[];
  pendingStaffMutations: PendingStaffMutation[];
  vipCustomers: VipCustomer[];
  vipMemos: VipMemo[];
}

/**
 * STRICT SECURITY RULE:
 * Only Staff sessions are saved in localStorage so staff stay logged in across app restarts.
 * Owner/Administration ("sujon366" / role === 'owner') sessions are NEVER persisted here.
 */
export function loadLocalStaffSession(): StaffProfile | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STAFF_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Omit<Partial<StaffProfile>, 'role'> & { role?: string };
    if (
      !parsed ||
      typeof parsed.id !== 'string' ||
      !parsed.id ||
      typeof parsed.name !== 'string' ||
      !parsed.name ||
      parsed.role === 'owner' ||
      parsed.id === 'master-owner' ||
      parsed.id === 'store-admin'
    ) {
      window.localStorage.removeItem(STAFF_SESSION_STORAGE_KEY);
      return null;
    }
    return {
      id: parsed.id,
      name: parsed.name,
      staffCode: typeof parsed.staffCode === 'string' && parsed.staffCode ? parsed.staffCode : parsed.id,
      role: normalizeStaffRole(parsed.role),
      isActive: parsed.isActive !== false,
      createdBy: typeof parsed.createdBy === 'string' ? parsed.createdBy : 'staff',
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
      pendingSync: Boolean(parsed.pendingSync),
    };
  } catch {
    return null;
  }
}

export function saveLocalStaffSession(staff: StaffProfile | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!staff || (staff.role as string) === 'owner' || staff.id === 'master-owner') {
      window.localStorage.removeItem(STAFF_SESSION_STORAGE_KEY);
      return;
    }
    const safeProfile: StaffProfile = {
      id: staff.id,
      name: staff.name,
      staffCode: staff.staffCode || staff.id,
      role: normalizeStaffRole(staff.role),
      isActive: staff.isActive !== false,
      createdBy: staff.createdBy || 'staff',
      pendingSync: Boolean(staff.pendingSync),
    };
    window.localStorage.setItem(STAFF_SESSION_STORAGE_KEY, JSON.stringify(safeProfile));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function clearLocalStaffSession(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STAFF_SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOT)) {
        db.createObjectStore(STORE_SNAPSHOT);
      }
      if (!db.objectStoreNames.contains(STORE_PENDING_BARCODES)) {
        db.createObjectStore(STORE_PENDING_BARCODES, { keyPath: 'barcode' });
      }
      if (!db.objectStoreNames.contains(STORE_VIP_CUSTOMERS)) {
        const cs = db.createObjectStore(STORE_VIP_CUSTOMERS, { keyPath: 'id' });
        cs.createIndex('phone', 'phone', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_VIP_MEMOS)) {
        const ms = db.createObjectStore(STORE_VIP_MEMOS, { keyPath: 'id' });
        ms.createIndex('customerId', 'customerId', { unique: false });
        ms.createIndex('customerPhone', 'customerPhone', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PENDING_PRODUCTS)) {
        db.createObjectStore(STORE_PENDING_PRODUCTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PENDING_STAFF)) {
        db.createObjectStore(STORE_PENDING_STAFF, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getSnapshotValue<T>(db: IDBDatabase, key: string): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOT, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOT).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function getAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[] | undefined) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function getAllPendingBarcodes(db: IDBDatabase): Promise<PendingOfflineBarcode[]> {
  const rows = await getAllFromStore<PendingOfflineBarcode>(db, STORE_PENDING_BARCODES);
  rows.sort((a, b) => b.scannedAt - a.scannedAt);
  return rows;
}

async function getAllPendingProducts(db: IDBDatabase): Promise<PendingProductMutation[]> {
  const rows = await getAllFromStore<PendingProductMutation>(db, STORE_PENDING_PRODUCTS);
  rows.sort((a, b) => a.queuedAt - b.queuedAt);
  return rows;
}

async function getAllPendingStaff(db: IDBDatabase): Promise<PendingStaffMutation[]> {
  const rows = await getAllFromStore<PendingStaffMutation>(db, STORE_PENDING_STAFF);
  rows.sort((a, b) => a.queuedAt - b.queuedAt);
  return rows;
}

export async function loadOfflineSnapshot(): Promise<OfflineSnapshot> {
  const empty: OfflineSnapshot = {
    deviceAuth: null,
    activeSession: null,
    ownerAuth: null,
    savedPrinter: null,
    autoPrintOnSave: false,
    categories: [],
    products: [],
    staff: [],
    priceHistory: [],
    settings: null,
    driveFolderLink: null,
    lastSyncAt: null,
    pendingBarcodes: [],
    pendingProductMutations: [],
    pendingStaffMutations: [],
    vipCustomers: [],
    vipMemos: [],
  };
  try {
    const db = await openOfflineDb();
    const [
      deviceAuth,
      activeSession,
      ownerAuth,
      savedPrinter,
      autoPrintOnSave,
      categories,
      products,
      staff,
      priceHistory,
      settings,
      driveFolderLink,
      lastSyncAt,
      pendingBarcodes,
      pendingProductMutations,
      pendingStaffMutations,
      vipCustomers,
      vipMemos,
    ] = await Promise.all([
      getSnapshotValue<CachedDeviceAuth>(db, 'deviceAuth'),
      getSnapshotValue<PersistedStaffSession>(db, 'activeSession'),
      getSnapshotValue<OwnerCredentialsRecord>(db, 'ownerAuth'),
      getSnapshotValue<PrinterDeviceInfo>(db, 'savedPrinter'),
      getSnapshotValue<boolean>(db, 'autoPrintOnSave'),
      getSnapshotValue<Category[]>(db, 'categories'),
      getSnapshotValue<Product[]>(db, 'products'),
      getSnapshotValue<StaffProfile[]>(db, 'staff'),
      getSnapshotValue<PriceHistoryEntry[]>(db, 'priceHistory'),
      getSnapshotValue<{ data: StoreSettings | null; exists: boolean }>(db, 'settings'),
      getSnapshotValue<string>(db, 'driveFolderLink'),
      getSnapshotValue<number>(db, 'lastSyncAt'),
      getAllPendingBarcodes(db),
      getAllPendingProducts(db),
      getAllPendingStaff(db),
      getAllFromStore<VipCustomer>(db, STORE_VIP_CUSTOMERS),
      getAllFromStore<VipMemo>(db, STORE_VIP_MEMOS),
    ]);
    db.close();

    vipMemos.sort((a, b) => (b.memoDateIso || '').localeCompare(a.memoDateIso || ''));

    return {
      deviceAuth,
      activeSession,
      ownerAuth,
      savedPrinter,
      autoPrintOnSave: Boolean(autoPrintOnSave),
      categories: categories ?? [],
      products: products ?? [],
      staff: (staff ?? []).map((s) => ({
        ...s,
        staffCode: s.staffCode || s.id,
        role: normalizeStaffRole(s.role),
      })),
      priceHistory: priceHistory ?? [],
      settings,
      driveFolderLink,
      lastSyncAt,
      pendingBarcodes,
      pendingProductMutations,
      pendingStaffMutations,
      vipCustomers,
      vipMemos,
    };
  } catch {
    return empty;
  }
}

export async function saveOfflineKey<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOT, 'readwrite');
      tx.objectStore(STORE_SNAPSHOT).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();

    if (key === 'products' && Array.isArray(value) && isAndroidNative()) {
      void StoreDatabaseNative.syncProducts({ productsJson: JSON.stringify(value) }).catch(() => {});
    }
  } catch {
    // ignore storage quota errors gracefully
  }
}

export async function savePersistedStaffSession(session: PersistedStaffSession | null): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_SNAPSHOT, 'readwrite');
      if (session) {
        tx.objectStore(STORE_SNAPSHOT).put(session, 'activeSession');
      } else {
        tx.objectStore(STORE_SNAPSHOT).delete('activeSession');
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function clearOfflineAuthSnapshot(): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_SNAPSHOT, 'readwrite');
      tx.objectStore(STORE_SNAPSHOT).delete('deviceAuth');
      tx.objectStore(STORE_SNAPSHOT).delete('activeSession');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function saveVipCustomerOffline(customer: VipCustomer): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_VIP_CUSTOMERS, 'readwrite');
      tx.objectStore(STORE_VIP_CUSTOMERS).put(customer);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    if (isAndroidNative()) {
      void StoreDatabaseNative.upsertVipCustomer({ customerJson: JSON.stringify(customer) }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

export async function replaceVipCustomersCache(customers: VipCustomer[]): Promise<void> {
  try {
    const db = await openOfflineDb();
    const existingPending = await getAllFromStore<VipCustomer>(db, STORE_VIP_CUSTOMERS);
    const mergedMap = new Map<string, VipCustomer>();
    for (const c of customers) mergedMap.set(c.id, c);
    for (const c of existingPending) {
      if (c.pendingSync && !mergedMap.has(c.id)) {
        mergedMap.set(c.id, c);
      }
    }
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_VIP_CUSTOMERS, 'readwrite');
      const store = tx.objectStore(STORE_VIP_CUSTOMERS);
      store.clear();
      for (const c of mergedMap.values()) {
        store.put(c);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function saveVipMemoOffline(memo: VipMemo): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_VIP_MEMOS, 'readwrite');
      tx.objectStore(STORE_VIP_MEMOS).put(memo);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    if (isAndroidNative()) {
      void StoreDatabaseNative.saveVipMemo({ memoJson: JSON.stringify(memo) }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

export async function replaceVipMemosCache(serverMemos: VipMemo[]): Promise<VipMemo[]> {
  try {
    const db = await openOfflineDb();
    const localMemos = await getAllFromStore<VipMemo>(db, STORE_VIP_MEMOS);
    const mergedMap = new Map<string, VipMemo>();
    for (const m of serverMemos) {
      mergedMap.set(m.id, { ...m, pendingSync: false });
    }
    for (const local of localMemos) {
      if (local.pendingSync && !mergedMap.has(local.id)) {
        mergedMap.set(local.id, local);
      }
    }
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_VIP_MEMOS, 'readwrite');
      const store = tx.objectStore(STORE_VIP_MEMOS);
      store.clear();
      for (const m of mergedMap.values()) {
        store.put(m);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
    const list = Array.from(mergedMap.values());
    list.sort((a, b) => (b.memoDateIso || '').localeCompare(a.memoDateIso || ''));
    return list;
  } catch {
    return serverMemos;
  }
}

export async function savePendingOfflineBarcode(
  entry: PendingOfflineBarcode
): Promise<PendingOfflineBarcode[]> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING_BARCODES, 'readwrite');
      tx.objectStore(STORE_PENDING_BARCODES).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const list = await getAllPendingBarcodes(db);
    db.close();
    return list;
  } catch {
    return [];
  }
}

export async function removePendingOfflineBarcode(
  barcode: string
): Promise<PendingOfflineBarcode[]> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING_BARCODES, 'readwrite');
      tx.objectStore(STORE_PENDING_BARCODES).delete(barcode);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const list = await getAllPendingBarcodes(db);
    db.close();
    return list;
  } catch {
    return [];
  }
}

export async function savePendingProductMutation(
  mutation: PendingProductMutation
): Promise<PendingProductMutation[]> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING_PRODUCTS, 'readwrite');
      tx.objectStore(STORE_PENDING_PRODUCTS).put(mutation);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const list = await getAllPendingProducts(db);
    db.close();
    return list;
  } catch {
    return [];
  }
}

export async function removePendingProductMutation(
  productId: string
): Promise<PendingProductMutation[]> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING_PRODUCTS, 'readwrite');
      tx.objectStore(STORE_PENDING_PRODUCTS).delete(productId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const list = await getAllPendingProducts(db);
    db.close();
    return list;
  } catch {
    return [];
  }
}

export function applyPendingProducts(
  serverProducts: Product[],
  pending: PendingProductMutation[]
): Product[] {
  if (!pending || pending.length === 0) return serverProducts;

  const byId = new Map<string, Product>();
  for (const p of serverProducts) {
    byId.set(p.id, p);
  }

  for (const mut of pending) {
    const cleanBarcode = normalizeBarcode(mut.input.barcode);
    const searchKeywords = buildSearchKeywords(mut.input.nameBn, mut.input.nameEn, cleanBarcode);
    const existing = byId.get(mut.id) || mut.baseProduct;
    if (mut.action === 'create' && existing && !existing.pendingSync) {
      // Already appeared from Firestore snapshot; keep server copy
      continue;
    }
    const nextProduct: Product = {
      id: mut.id,
      nameBn: mut.input.nameBn.trim(),
      nameEn: mut.input.nameEn.trim(),
      searchKeywords,
      barcode: cleanBarcode,
      purchasePrice: Math.max(0, Number(mut.input.purchasePrice) || 0),
      sellingPrice: Math.max(0, Number(mut.input.sellingPrice) || 0),
      categoryId: mut.input.categoryId,
      categoryName: mut.input.categoryName.trim(),
      unit: mut.input.unit.trim() || 'পিস',
      hasStock: Boolean(mut.input.hasStock),
      stockQty: mut.input.hasStock ? Math.max(0, Number(mut.input.stockQty) || 0) : 0,
      lowStockThreshold: mut.input.hasStock ? Math.max(0, Number(mut.input.lowStockThreshold) || 0) : 0,
      imageUrl: mut.input.imageUrl.trim(),
      version: existing ? existing.version : 1,
      updatedByName: mut.actor.name || 'অ্যাডমিন',
      createdAt: existing?.createdAt || new Date(mut.queuedAt).toISOString(),
      updatedAt: new Date(mut.queuedAt).toISOString(),
      createdBy: existing?.createdBy || 'offline-queue',
      pendingSync: true,
    };
    byId.set(mut.id, nextProduct);
  }

  const merged = Array.from(byId.values());
  merged.sort((a, b) => a.nameBn.localeCompare(b.nameBn, 'bn'));
  return merged;
}

export async function savePendingStaffMutation(
  mutation: PendingStaffMutation
): Promise<PendingStaffMutation[]> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING_STAFF, 'readwrite');
      tx.objectStore(STORE_PENDING_STAFF).put(mutation);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const list = await getAllPendingStaff(db);
    db.close();
    return list;
  } catch {
    return [];
  }
}

export async function removePendingStaffMutation(
  staffId: string
): Promise<PendingStaffMutation[]> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING_STAFF, 'readwrite');
      tx.objectStore(STORE_PENDING_STAFF).delete(staffId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const list = await getAllPendingStaff(db);
    db.close();
    return list;
  } catch {
    return [];
  }
}

export function applyPendingStaff(
  serverStaff: StaffProfile[],
  pending: PendingStaffMutation[]
): StaffProfile[] {
  const normalizedServer = serverStaff.map((s) => ({
    ...s,
    staffCode: s.staffCode || s.id,
    role: normalizeStaffRole(s.role),
    pendingSync: false,
  }));
  if (!pending || pending.length === 0) return normalizedServer;

  const byId = new Map<string, StaffProfile>();
  for (const s of normalizedServer) {
    byId.set(s.id, s);
  }

  for (const mut of pending) {
    if (mut.action === 'delete') {
      byId.delete(mut.id);
      continue;
    }
    const existing = byId.get(mut.id);
    if (mut.action === 'create' && existing && !existing.pendingSync) {
      continue;
    }
    byId.set(mut.id, {
      id: mut.id,
      name: mut.name.trim(),
      staffCode: mut.staffCode.trim(),
      role: normalizeStaffRole(mut.role),
      isActive: mut.isActive,
      createdAt: existing?.createdAt || new Date(mut.queuedAt).toISOString(),
      updatedAt: new Date(mut.queuedAt).toISOString(),
      createdBy: existing?.createdBy || 'offline-queue',
      pendingSync: true,
    });
  }

  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, 'bn'));
}

export async function deleteVipMemoOffline(memoId: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_VIP_MEMOS, 'readwrite');
      tx.objectStore(STORE_VIP_MEMOS).delete(memoId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // ignore
  }
}
