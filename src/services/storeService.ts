import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildSearchKeywords,
  isSafeImageUrl,
  isValidBarcodeFormat,
  normalizeBarcode,
  normalizePhone,
} from '../lib/format';
import {
  DEFAULT_STORE_SETTINGS,
  type AppActorRole,
  type AuthorizedEmail,
  type Category,
  type OwnerCredentialsRecord,
  type Product,
  type StaffProfile,
  type StaffRole,
  type StoreSettings,
  type VipCustomer,
  type VipMemo,
  type VipMemoItem,
} from '../types/store';

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('অথেনটিকেশন পাওয়া যায়নি। অনুগ্রহ করে আবার সংযুক্ত হোন।');
  }
  return uid;
}

function clampString(val: string, max: number): string {
  return val.trim().slice(0, max);
}

export function generateProductId(): string {
  return doc(collection(db, 'products')).id;
}

export function generateStaffId(): string {
  return doc(collection(db, 'staff')).id;
}

export function normalizeStaffCode(code: string): string {
  return code.trim().replace(/\s+/g, '');
}

export function isTransientNetworkError(err: unknown): boolean {
  if (!navigator.onLine) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('failed to get document') ||
    msg.includes('deadline-exceeded')
  );
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------
export async function saveCategory(params: {
  id?: string;
  nameBn: string;
  nameEn: string;
  sortOrder: number;
}): Promise<string> {
  const uid = requireUid();
  const nameBn = clampString(params.nameBn, 80);
  const nameEn = clampString(params.nameEn, 80);
  const sortOrder = Math.max(0, Math.min(100000, Math.round(params.sortOrder || 0)));

  if (!nameBn) {
    throw new Error('ক্যাটাগরির বাংলা নাম লিখুন।');
  }

  const catId = params.id || doc(collection(db, 'categories')).id;
  const catRef = doc(db, 'categories', catId);

  try {
    if (params.id) {
      await updateDoc(catRef, {
        nameBn,
        nameEn,
        sortOrder,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(catRef, {
        nameBn,
        nameEn,
        sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: uid,
      });
    }
    return catId;
  } catch (error) {
    handleFirestoreError(error, params.id ? OperationType.UPDATE : OperationType.CREATE, `categories/${catId}`);
  }
}

export async function deleteCategory(categoryId: string, productsInCategory: number): Promise<void> {
  if (productsInCategory > 0) {
    throw new Error('এই ক্যাটাগরিতে পণ্য রয়েছে। আগে পণ্যগুলোর ক্যাটাগরি পরিবর্তন করুন বা মুছে দিন।');
  }
  try {
    await deleteDoc(doc(db, 'categories', categoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `categories/${categoryId}`);
  }
}

export async function seedStarterCategories(): Promise<void> {
  const uid = requireUid();
  const starters = [
    { nameBn: 'চাল ও ডাল', nameEn: 'Rice & Lentils', sortOrder: 1 },
    { nameBn: 'ভোজ্যতেল ও ঘি', nameEn: 'Cooking Oil & Ghee', sortOrder: 2 },
    { nameBn: 'মসলা ও লবণ', nameEn: 'Spices & Salt', sortOrder: 3 },
    { nameBn: 'চিনি, আটা ও ময়দা', nameEn: 'Sugar & Flour', sortOrder: 4 },
    { nameBn: 'বিস্কুট ও স্ন্যাকস', nameEn: 'Biscuits & Snacks', sortOrder: 5 },
    { nameBn: 'চা, কফি ও পানীয়', nameEn: 'Tea, Coffee & Beverages', sortOrder: 6 },
    { nameBn: 'দুগ্ধজাত পণ্য', nameEn: 'Dairy Products', sortOrder: 7 },
    { nameBn: 'সাবান ও পরিচ্ছন্নতা', nameEn: 'Soap & Household', sortOrder: 8 },
  ];

  const batch = writeBatch(db);
  for (const item of starters) {
    const ref = doc(collection(db, 'categories'));
    batch.set(ref, {
      nameBn: item.nameBn,
      nameEn: item.nameEn,
      sortOrder: item.sortOrder,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: uid,
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'categories');
  }
}

// ---------------------------------------------------------------------------
// Products (Atomic Barcode Uniqueness + Conflict Detection + Price History)
// ---------------------------------------------------------------------------
export interface ProductInput {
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

export async function createProduct(
  input: ProductInput,
  actor: { staffId: string; name: string; role: AppActorRole },
  fixedProductId?: string
): Promise<string> {
  const uid = requireUid();
  const nameBn = clampString(input.nameBn, 120);
  const nameEn = clampString(input.nameEn, 120);
  const barcode = normalizeBarcode(input.barcode);
  const categoryName = clampString(input.categoryName, 80);
  const unit = clampString(input.unit, 30) || 'পিস';
  const imageUrl = clampString(input.imageUrl, 1000);
  const purchasePrice = Math.max(0, Number(input.purchasePrice) || 0);
  const sellingPrice = Math.max(0, Number(input.sellingPrice) || 0);
  const stockQty = input.hasStock ? Math.max(0, Number(input.stockQty) || 0) : 0;
  const lowStockThreshold = input.hasStock ? Math.max(0, Number(input.lowStockThreshold) || 0) : 0;

  if (!nameBn) throw new Error('পণ্যের বাংলা নাম আবশ্যক।');
  if (!input.categoryId || !categoryName) throw new Error('একটি ক্যাটাগরি নির্বাচন করুন।');
  if (!isValidBarcodeFormat(barcode)) {
    throw new Error('বারকোডে শুধুমাত্র ইংরেজি অক্ষর, সংখ্যা, -, _, . ব্যবহার করা যাবে।');
  }
  if (!isSafeImageUrl(imageUrl)) {
    throw new Error('ছবির লিংক অবশ্যই https:// দিয়ে শুরু হতে হবে।');
  }

  const productRef = fixedProductId
    ? doc(db, 'products', fixedProductId)
    : doc(collection(db, 'products'));
  const historyRef = doc(collection(db, 'priceHistory'));
  const searchKeywords = buildSearchKeywords(nameBn, nameEn, barcode);
  const updatedByName = clampString(actor.name, 80) || 'অ্যাডমিন';

  try {
    await runTransaction(db, async (tx) => {
      if (fixedProductId) {
        const existingProduct = await tx.get(productRef);
        if (existingProduct.exists()) {
          return;
        }
      }

      if (barcode) {
        const barcodeRef = doc(db, 'barcodes', barcode);
        const existingBarcode = await tx.get(barcodeRef);
        if (existingBarcode.exists() && existingBarcode.data()?.productId !== productRef.id) {
          throw new Error('DUPLICATE_BARCODE');
        }
        tx.set(barcodeRef, {
          productId: productRef.id,
          createdAt: serverTimestamp(),
          createdBy: uid,
        });
      }

      tx.set(productRef, {
        nameBn,
        nameEn,
        searchKeywords,
        barcode,
        purchasePrice,
        sellingPrice,
        categoryId: input.categoryId,
        categoryName,
        unit,
        hasStock: Boolean(input.hasStock),
        stockQty,
        lowStockThreshold,
        imageUrl,
        version: 1,
        updatedByName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: uid,
      });

      tx.set(historyRef, {
        productId: productRef.id,
        productNameBn: nameBn,
        oldPurchasePrice: 0,
        newPurchasePrice: purchasePrice,
        oldSellingPrice: 0,
        newSellingPrice: sellingPrice,
        changedByStaffId: actor.staffId,
        changedByName: updatedByName,
        changedByRole: actor.role,
        createdAt: serverTimestamp(),
        createdBy: uid,
      });
    });

    return productRef.id;
  } catch (error) {
    if (error instanceof Error && error.message === 'DUPLICATE_BARCODE') {
      throw new Error('এই বারকোডটি ইতিমধ্যে অন্য একটি পণ্যে ব্যবহৃত হয়েছে! প্রতিটি পণ্যের বারকোড আলাদা হতে হবে।');
    }
    handleFirestoreError(error, OperationType.CREATE, `products/${productRef.id}`);
  }
}

export async function updateProduct(
  existingProduct: Product,
  input: ProductInput,
  actor: { staffId: string; name: string; role: AppActorRole }
): Promise<void> {
  const uid = requireUid();
  const nameBn = clampString(input.nameBn, 120);
  const nameEn = clampString(input.nameEn, 120);
  const newBarcode = normalizeBarcode(input.barcode);
  const oldBarcode = normalizeBarcode(existingProduct.barcode);
  const categoryName = clampString(input.categoryName, 80);
  const unit = clampString(input.unit, 30) || 'পিস';
  const imageUrl = clampString(input.imageUrl, 1000);
  const purchasePrice = Math.max(0, Number(input.purchasePrice) || 0);
  const sellingPrice = Math.max(0, Number(input.sellingPrice) || 0);
  const stockQty = input.hasStock ? Math.max(0, Number(input.stockQty) || 0) : 0;
  const lowStockThreshold = input.hasStock ? Math.max(0, Number(input.lowStockThreshold) || 0) : 0;

  if (!nameBn) throw new Error('পণ্যের বাংলা নাম আবশ্যক।');
  if (!input.categoryId || !categoryName) throw new Error('একটি ক্যাটাগরি নির্বাচন করুন।');
  if (!isValidBarcodeFormat(newBarcode)) {
    throw new Error('বারকোডে শুধাত্র ইংরেজি অক্ষর, সংখ্যা, -, _, . ব্যবহার করা যাবে।');
  }
  if (!isSafeImageUrl(imageUrl)) {
    throw new Error('ছবির লিংক অবশ্যই https:// দিয়ে শুরু হতে হবে।');
  }

  const productRef = doc(db, 'products', existingProduct.id);
  const searchKeywords = buildSearchKeywords(nameBn, nameEn, newBarcode);
  const updatedByName = clampString(actor.name, 80) || 'অ্যাডমিন';

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(productRef);
      if (!snap.exists()) {
        throw new Error('PRODUCT_NOT_FOUND');
      }

      const serverData = snap.data() as Product;
      if (serverData.version !== existingProduct.version) {
        throw new Error('VERSION_CONFLICT');
      }

      if (newBarcode !== oldBarcode) {
        if (newBarcode) {
          const newBarcodeRef = doc(db, 'barcodes', newBarcode);
          const existingNewLock = await tx.get(newBarcodeRef);
          if (existingNewLock.exists() && existingNewLock.data()?.productId !== existingProduct.id) {
            throw new Error('DUPLICATE_BARCODE');
          }
          tx.set(newBarcodeRef, {
            productId: existingProduct.id,
            createdAt: serverTimestamp(),
            createdBy: uid,
          });
        }
        if (oldBarcode) {
          tx.delete(doc(db, 'barcodes', oldBarcode));
        }
      }

      tx.update(productRef, {
        nameBn,
        nameEn,
        searchKeywords,
        barcode: newBarcode,
        purchasePrice,
        sellingPrice,
        categoryId: input.categoryId,
        categoryName,
        unit,
        hasStock: Boolean(input.hasStock),
        stockQty,
        lowStockThreshold,
        imageUrl,
        version: serverData.version + 1,
        updatedByName,
        updatedAt: serverTimestamp(),
      });

      const priceChanged =
        serverData.purchasePrice !== purchasePrice || serverData.sellingPrice !== sellingPrice;

      if (priceChanged) {
        const historyRef = doc(collection(db, 'priceHistory'));
        tx.set(historyRef, {
          productId: existingProduct.id,
          productNameBn: nameBn,
          oldPurchasePrice: serverData.purchasePrice,
          newPurchasePrice: purchasePrice,
          oldSellingPrice: serverData.sellingPrice,
          newSellingPrice: sellingPrice,
          changedByStaffId: actor.staffId,
          changedByName: updatedByName,
          changedByRole: actor.role,
          createdAt: serverTimestamp(),
          createdBy: uid,
        });
      }
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'DUPLICATE_BARCODE') {
        throw new Error('এই বারকোডটি ইতিমধ্যে অন্য একটি পণ্যে ব্যবহৃত হয়েছে!');
      }
      if (error.message === 'VERSION_CONFLICT') {
        throw new Error('অন্য একটি ফোন থেকে এই পণ্যটি এইমাত্র আপডেট করা হয়েছে। অনুগ্রহ করে ফর্মটি বন্ধ করে আবার খুলুন।');
      }
      if (error.message === 'PRODUCT_NOT_FOUND') {
        throw new Error('পণ্যটি ডাটাবেসে পাওয়া যায়নি (সম্ভবত মুছে ফেলা হয়েছে)।');
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, `products/${existingProduct.id}`);
  }
}

export async function deleteProduct(product: Product): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'products', product.id));
  if (product.barcode) {
    batch.delete(doc(db, 'barcodes', product.barcode));
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${product.id}`);
  }
}

// ---------------------------------------------------------------------------
// Staff Profiles (Name + Unique Staff ID + RBAC Role) & Master Owner Auth
// ---------------------------------------------------------------------------
async function ensureUniqueStaffCode(staffCode: string, excludeStaffId?: string): Promise<void> {
  const target = staffCode.trim().toLowerCase();
  const snapshot = await getDocs(collection(db, 'staff'));
  for (const docSnap of snapshot.docs) {
    if (excludeStaffId && docSnap.id === excludeStaffId) continue;
    const data = docSnap.data() as Partial<StaffProfile>;
    const existingCode = (data.staffCode || docSnap.id || '').trim().toLowerCase();
    if (existingCode === target) {
      throw new Error('DUPLICATE_STAFF_CODE');
    }
  }
}

export async function createStaffProfile(
  params: {
    name: string;
    staffCode: string;
    role: StaffRole;
    isActive?: boolean;
  },
  fixedStaffId?: string
): Promise<string> {
  const uid = requireUid();
  const name = clampString(params.name, 80);
  const staffCode = clampString(normalizeStaffCode(params.staffCode), 40);

  if (!name) throw new Error('স্টাফের নাম লিখুন।');
  if (!staffCode) throw new Error('একটি ইউনিক Staff ID লিখুন।');

  try {
    await ensureUniqueStaffCode(staffCode, fixedStaffId);
  } catch (error) {
    if (error instanceof Error && error.message === 'DUPLICATE_STAFF_CODE') {
      throw new Error('এই Staff ID ইতিমধ্যে অন্য একজন ব্যবহার করছেন। ভিন্ন একটি Staff ID দিন।');
    }
    throw error;
  }

  const staffRef = fixedStaffId
    ? doc(db, 'staff', fixedStaffId)
    : doc(collection(db, 'staff'));

  try {
    await setDoc(staffRef, {
      name,
      staffCode,
      role: params.role,
      pinHash: '',
      pinSalt: '',
      isActive: params.isActive !== false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: uid,
    });
    return staffRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `staff/${staffRef.id}`);
  }
}

export async function updateStaffProfile(params: {
  staffId: string;
  name: string;
  staffCode: string;
  role: StaffRole;
  isActive: boolean;
}): Promise<void> {
  requireUid();
  const name = clampString(params.name, 80);
  const staffCode = clampString(normalizeStaffCode(params.staffCode), 40);
  if (!name) throw new Error('নাম খালি রাখা যাবে না।');
  if (!staffCode) throw new Error('Staff ID খালি রাখা যাবে না।');

  try {
    await ensureUniqueStaffCode(staffCode, params.staffId);
  } catch (error) {
    if (error instanceof Error && error.message === 'DUPLICATE_STAFF_CODE') {
      throw new Error('এই Staff ID ইতিমধ্যে অন্য একজন ব্যবহার করছেন। ভিন্ন Staff ID দিন।');
    }
    throw error;
  }

  try {
    await updateDoc(doc(db, 'staff', params.staffId), {
      name,
      staffCode,
      role: params.role,
      isActive: params.isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `staff/${params.staffId}`);
  }
}

export async function deleteStaffProfile(staffId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'staff', staffId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `staff/${staffId}`);
  }
}

export async function saveOwnerCredentialsToFirestore(
  record: OwnerCredentialsRecord
): Promise<void> {
  const uid = requireUid();
  try {
    await setDoc(doc(db, 'ownerAuth', 'master'), {
      username: clampString(record.username, 60).toLowerCase(),
      passHash: record.passHash,
      passSalt: record.passSalt,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'ownerAuth/master');
  }
}

// ---------------------------------------------------------------------------
// Authorized Google Accounts
// ---------------------------------------------------------------------------
export async function saveAuthorizedEmail(params: {
  email: string;
  label: string;
  role: StaffRole;
  isActive: boolean;
  isUpdate?: boolean;
}): Promise<void> {
  const uid = requireUid();
  const email = params.email.trim().toLowerCase();
  const label = clampString(params.label, 80);

  if (!/^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/.test(email)) {
    throw new Error('সঠিক ইমেইল ঠিকানা লিখুন।');
  }
  if (!label) {
    throw new Error('ডিভাইস বা স্টাফের পরিচয় লিখুন।');
  }

  const ref = doc(db, 'authorizedEmails', email);

  try {
    if (params.isUpdate) {
      await updateDoc(ref, {
        label,
        role: params.role,
        isActive: params.isActive,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        email,
        label,
        role: params.role,
        isActive: params.isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: uid,
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      params.isUpdate ? OperationType.UPDATE : OperationType.CREATE,
      `authorizedEmails/${email}`
    );
  }
}

export async function deleteAuthorizedEmail(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  try {
    await deleteDoc(doc(db, 'authorizedEmails', normalized));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `authorizedEmails/${normalized}`);
  }
}

// ---------------------------------------------------------------------------
// Store Settings (Extended for OMAR FOOD contacts, printer, scanner, session)
// ---------------------------------------------------------------------------
export async function saveStoreSettings(
  settings: Partial<Omit<StoreSettings, 'updatedAt' | 'updatedBy'>>,
  existsOnServer: boolean
): Promise<void> {
  const uid = requireUid();
  const managerPhone = clampString(settings.managerPhone || DEFAULT_STORE_SETTINGS.managerPhone, 30);
  const paymentNumber = clampString(settings.paymentNumber || DEFAULT_STORE_SETTINGS.paymentNumber, 30);
  const combinedPhones = clampString(
    settings.storePhones || [managerPhone, paymentNumber].filter(Boolean).join(', ') || DEFAULT_STORE_SETTINGS.storePhones,
    120
  );

  const payload = {
    storeName: clampString(settings.storeName || DEFAULT_STORE_SETTINGS.storeName, 80),
    storeAddress: clampString(settings.storeAddress || DEFAULT_STORE_SETTINGS.storeAddress, 160),
    storePhones: combinedPhones,
    managerName: clampString(settings.managerName || DEFAULT_STORE_SETTINGS.managerName, 80),
    managerDesignation: clampString(
      settings.managerDesignation || DEFAULT_STORE_SETTINGS.managerDesignation,
      40
    ),
    managerPhone,
    paymentNumber,
    paymentLabel: clampString(settings.paymentLabel || DEFAULT_STORE_SETTINGS.paymentLabel, 40),
    memoHeaderMotto: clampString(
      settings.memoHeaderMotto || DEFAULT_STORE_SETTINGS.memoHeaderMotto,
      260
    ),
    memoFooterMotto: clampString(
      settings.memoFooterMotto || DEFAULT_STORE_SETTINGS.memoFooterMotto,
      160
    ),
    paperSize: settings.paperSize === '58mm' ? '58mm' : '80mm',
    scannerBeepEnabled:
      typeof settings.scannerBeepEnabled === 'boolean'
        ? settings.scannerBeepEnabled
        : DEFAULT_STORE_SETTINGS.scannerBeepEnabled,
    scannerVibrateEnabled:
      typeof settings.scannerVibrateEnabled === 'boolean'
        ? settings.scannerVibrateEnabled
        : DEFAULT_STORE_SETTINGS.scannerVibrateEnabled,
    sessionTimeoutMinutes:
      typeof settings.sessionTimeoutMinutes === 'number' && settings.sessionTimeoutMinutes >= 0
        ? Math.min(1440, Math.round(settings.sessionTimeoutMinutes))
        : DEFAULT_STORE_SETTINGS.sessionTimeoutMinutes,
    hidePurchasePriceForStaff:
      typeof settings.hidePurchasePriceForStaff === 'boolean'
        ? settings.hidePurchasePriceForStaff
        : DEFAULT_STORE_SETTINGS.hidePurchasePriceForStaff,
    driveFolderLink: clampString(settings.driveFolderLink || '', 500),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };

  const ref = doc(db, 'storeSettings', 'config');
  try {
    if (existsOnServer) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, existsOnServer ? OperationType.UPDATE : OperationType.CREATE, 'storeSettings/config');
  }
}

// ---------------------------------------------------------------------------
// VIP Customers & VIP Memos (Permanent, Offline-capable, Idempotent Sync)
// ---------------------------------------------------------------------------
export function buildVipCustomerId(phone: string): string {
  const digits = normalizePhone(phone).replace(/[^0-9]/g, '');
  return `vip_${digits}`;
}

export async function syncVipCustomerToFirestore(customer: VipCustomer): Promise<void> {
  const uid = requireUid();
  const cleanPhone = normalizePhone(customer.phone);
  if (cleanPhone.length < 6) {
    throw new Error('কাস্টমারের সঠিক ফোন নম্বর দিন।');
  }
  const customerId = customer.id || buildVipCustomerId(cleanPhone);
  const customerRef = doc(db, 'vipCustomers', customerId);

  try {
    await runTransaction(db, async (tx) => {
      const custSnap = await tx.get(customerRef);
      if (!custSnap.exists()) {
        tx.set(customerRef, {
          phone: cleanPhone,
          name: clampString(customer.name, 100) || 'VIP কাস্টমার',
          address: clampString(customer.address, 200),
          totalMemos: Math.max(0, Number(customer.totalMemos) || 0),
          lastMemoAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: uid,
        });
      } else {
        const prev = custSnap.data() as VipCustomer;
        tx.update(customerRef, {
          phone: cleanPhone,
          name: clampString(customer.name, 100) || prev.name,
          address: clampString(customer.address, 200) || prev.address,
          totalMemos: Math.max(prev.totalMemos || 0, customer.totalMemos || 0),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `vipCustomers/${customerId}`);
  }
}

export async function syncVipMemoToFirestore(memo: VipMemo): Promise<void> {
  const uid = requireUid();
  const cleanPhone = normalizePhone(memo.customerPhone);
  if (cleanPhone.length < 6) {
    throw new Error('কাস্টমারের সঠিক ফোন নম্বর দিন।');
  }
  const customerId = memo.customerId || buildVipCustomerId(cleanPhone);
  const customerRef = doc(db, 'vipCustomers', customerId);
  const memoRef = doc(db, 'vipMemos', memo.id);

  const sanitizedItems: VipMemoItem[] = memo.items.slice(0, 100).map((it) => ({
    productId: clampString(it.productId || 'custom', 128) || 'custom',
    name: clampString(it.name, 160) || 'পণ্য',
    quantity: Math.max(0.01, Number(it.quantity) || 1),
    unit: clampString(it.unit || 'পিস', 30) || 'পিস',
    unitPrice: Math.max(0, Number(it.unitPrice) || 0),
    totalPrice: Math.max(0, Number(it.totalPrice) || 0),
    isCustom: Boolean(it.isCustom),
  }));

  try {
    await runTransaction(db, async (tx) => {
      const custSnap = await tx.get(customerRef);
      const memoSnap = await tx.get(memoRef);

      if (!custSnap.exists()) {
        tx.set(customerRef, {
          phone: cleanPhone,
          name: clampString(memo.customerName, 100) || 'VIP কাস্টমার',
          address: clampString(memo.customerAddress, 200),
          totalMemos: 1,
          lastMemoAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: uid,
        });
      } else {
        const prev = custSnap.data() as VipCustomer;
        tx.update(customerRef, {
          phone: cleanPhone,
          name: clampString(memo.customerName, 100) || prev.name,
          address: clampString(memo.customerAddress, 200) || prev.address,
          totalMemos: memoSnap.exists() ? prev.totalMemos : (prev.totalMemos || 0) + 1,
          lastMemoAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (!memoSnap.exists()) {
        tx.set(memoRef, {
          memoNumber: clampString(memo.memoNumber, 40),
          customerId,
          customerPhone: cleanPhone,
          customerName: clampString(memo.customerName, 100) || 'VIP কাস্টমার',
          customerAddress: clampString(memo.customerAddress, 200),
          memoDateIso: clampString(memo.memoDateIso, 40),
          items: sanitizedItems,
          subtotal: Math.max(0, Number(memo.subtotal) || 0),
          discount: Math.max(0, Number(memo.discount) || 0),
          deliveryCharge: Math.max(0, Number(memo.deliveryCharge) || 0),
          grandTotal: Math.max(0, Number(memo.grandTotal) || 0),
          staffId: clampString(memo.staffId || 'store-admin', 128),
          staffName: clampString(memo.staffName || 'OMAR FOOD', 80),
          driveFileId: clampString(memo.driveFileId || '', 200),
          driveFolderId: clampString(memo.driveFolderId || '', 200),
          driveBackedUpAt: clampString(memo.driveBackedUpAt || '', 40),
          lastPrintedAt: clampString(memo.lastPrintedAt || '', 40),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: uid,
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `vipMemos/${memo.id}`);
  }
}

export async function updateVipMemoDriveMetadata(
  memoId: string,
  driveInfo: { driveFileId: string; driveFolderId: string; driveBackedUpAt: string }
): Promise<void> {
  requireUid();
  try {
    await updateDoc(doc(db, 'vipMemos', memoId), {
      driveFileId: clampString(driveInfo.driveFileId, 200),
      driveFolderId: clampString(driveInfo.driveFolderId, 200),
      driveBackedUpAt: clampString(driveInfo.driveBackedUpAt, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `vipMemos/${memoId}`);
  }
}

export async function updateVipMemoPrintedAt(
  memoId: string,
  printedAtIso: string
): Promise<void> {
  requireUid();
  try {
    await updateDoc(doc(db, 'vipMemos', memoId), {
      lastPrintedAt: clampString(printedAtIso, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `vipMemos/${memoId}`);
  }
}

export async function deleteVipMemo(memoId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'vipMemos', memoId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `vipMemos/${memoId}`);
  }
}

export type { Category, AuthorizedEmail, StaffProfile };
