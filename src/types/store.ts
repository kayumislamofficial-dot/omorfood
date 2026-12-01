export type StaffRole = 'viewer' | 'editor' | 'manager' | 'admin';
export type AppActorRole = StaffRole | 'owner';

export function normalizeStaffRole(raw: unknown): StaffRole {
  if (raw === 'viewer' || raw === 'editor' || raw === 'manager' || raw === 'admin') {
    return raw;
  }
  // Migrate legacy 'staff' role safely to 'editor'
  return 'editor';
}

export interface Category {
  id: string;
  nameBn: string;
  nameEn: string;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
}

export interface Product {
  id: string;
  nameBn: string;
  nameEn: string;
  searchKeywords: string;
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
  version: number;
  updatedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  pendingSync?: boolean;
}

export interface PriceHistoryEntry {
  id: string;
  productId: string;
  productNameBn: string;
  oldPurchasePrice: number;
  newPurchasePrice: number;
  oldSellingPrice: number;
  newSellingPrice: number;
  changedByStaffId: string;
  changedByName: string;
  changedByRole: AppActorRole;
  createdAt?: unknown;
  createdBy: string;
}

export interface StaffProfile {
  id: string;
  name: string;
  staffCode: string;
  role: StaffRole;
  pinHash?: string;
  pinSalt?: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  pendingSync?: boolean;
}

export interface OwnerCredentialsRecord {
  username: string;
  passHash: string;
  passSalt: string;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface AuthorizedEmail {
  id: string;
  email: string;
  label: string;
  role: StaffRole;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
}

export type ThermalPaperSize = '58mm' | '80mm';

export interface StoreSettings {
  storeName: string;
  storeAddress: string;
  storePhones: string;
  managerName?: string;
  managerDesignation?: string;
  managerPhone?: string;
  paymentNumber?: string;
  paymentLabel?: string;
  memoHeaderMotto?: string;
  memoFooterMotto?: string;
  paperSize?: ThermalPaperSize;
  scannerBeepEnabled?: boolean;
  scannerVibrateEnabled?: boolean;
  sessionTimeoutMinutes?: number;
  hidePurchasePriceForStaff: boolean;
  driveFolderLink?: string;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface ResolvedStoreSettings {
  storeName: string;
  storeAddress: string;
  storePhones: string;
  managerName: string;
  managerDesignation: string;
  managerPhone: string;
  paymentNumber: string;
  paymentLabel: string;
  memoHeaderMotto: string;
  memoFooterMotto: string;
  paperSize: ThermalPaperSize;
  scannerBeepEnabled: boolean;
  scannerVibrateEnabled: boolean;
  sessionTimeoutMinutes: number;
  hidePurchasePriceForStaff: boolean;
  driveFolderLink: string;
}

/**
 * Calculator / Memo draft line item.
 * Supports database products (with per-invoice editable unitPrice/unit/qty) AND custom ad-hoc products.
 */
export interface CalculatorRow {
  rowId: string;
  product: Product | null;
  isCustom: boolean;
  customName: string;
  unit: string;
  unitPrice: number;
  quantity: number;
}

export interface VipCustomer {
  id: string;
  phone: string;
  name: string;
  address: string;
  totalMemos: number;
  lastMemoAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  pendingSync?: boolean;
}

export interface VipMemoItem {
  productId: string;
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
  isCustom: boolean;
}

export interface VipMemo {
  id: string;
  memoNumber: string;
  customerId: string;
  customerPhone: string;
  customerName: string;
  customerAddress: string;
  memoDateIso: string;
  items: VipMemoItem[];
  subtotal: number;
  discount: number;
  deliveryCharge: number;
  grandTotal: number;
  staffId: string;
  staffName: string;
  driveFileId: string;
  driveFolderId: string;
  driveBackedUpAt: string;
  lastPrintedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy: string;
  pendingSync?: boolean;
}

export interface PrinterDeviceInfo {
  type: 'bluetooth' | 'wifi';
  mode?: 'native-spp' | 'web-bluetooth';
  name: string;
  address: string;
  port?: number;
}

export type AppView =
  | 'dashboard'
  | 'calculator'
  | 'vip-memos'
  | 'products'
  | 'categories'
  | 'staff'
  | 'history'
  | 'settings';

export type PrintLayoutMode = 'a4' | 'thermal';

export const PRODUCT_UNITS = [
  'কেজি',
  'গ্রাম',
  'লিটার',
  'মিলি',
  'পিস',
  'প্যাকেট',
  'ডজন',
  'বোতল',
  'বস্তা',
  'বক্স',
  'হালি',
  'কেস',
] as const;

export const DEFAULT_STORE_SETTINGS: ResolvedStoreSettings = {
  storeName: 'OMAR FOOD',
  storeAddress: 'কালীবাড়ী, ঠাকুরগাঁও।',
  storePhones: '01742126366, 01999057181',
  managerName: 'MD SUJON',
  managerDesignation: 'MANAGER',
  managerPhone: '01742126366',
  paymentNumber: '01999057181',
  paymentLabel: 'bKash / Nagad',
  memoHeaderMotto:
    'নিত্যপ্রয়োজনীয় সকল খাদ্য দ্রব্য ও প্রসাধনী সামগ্রীর নির্ভরযোগ্য ও বিশ্বস্ত প্রতিষ্ঠান। সকল পণ্যের সঠিক মান, সঠিক দামে খুচরা ও পাইকারী বিক্রেতা।',
  memoFooterMotto: 'আসুন সবাই পাঁচ ওয়াক্ত নামাজ কায়েম করি।',
  paperSize: '80mm',
  scannerBeepEnabled: true,
  scannerVibrateEnabled: true,
  sessionTimeoutMinutes: 0,
  hidePurchasePriceForStaff: true,
  driveFolderLink: '',
};

export function resolveStoreSettings(settings: StoreSettings | null | undefined): ResolvedStoreSettings {
  return {
    storeName: settings?.storeName?.trim() || DEFAULT_STORE_SETTINGS.storeName,
    storeAddress: settings?.storeAddress?.trim() || DEFAULT_STORE_SETTINGS.storeAddress,
    storePhones: settings?.storePhones?.trim() || DEFAULT_STORE_SETTINGS.storePhones,
    managerName: settings?.managerName?.trim() || DEFAULT_STORE_SETTINGS.managerName,
    managerDesignation: settings?.managerDesignation?.trim() || DEFAULT_STORE_SETTINGS.managerDesignation,
    managerPhone: settings?.managerPhone?.trim() || DEFAULT_STORE_SETTINGS.managerPhone,
    paymentNumber: settings?.paymentNumber?.trim() || DEFAULT_STORE_SETTINGS.paymentNumber,
    paymentLabel: settings?.paymentLabel?.trim() || DEFAULT_STORE_SETTINGS.paymentLabel,
    memoHeaderMotto: settings?.memoHeaderMotto?.trim() || DEFAULT_STORE_SETTINGS.memoHeaderMotto,
    memoFooterMotto: settings?.memoFooterMotto?.trim() || DEFAULT_STORE_SETTINGS.memoFooterMotto,
    paperSize: settings?.paperSize === '58mm' ? '58mm' : '80mm',
    scannerBeepEnabled:
      typeof settings?.scannerBeepEnabled === 'boolean'
        ? settings.scannerBeepEnabled
        : DEFAULT_STORE_SETTINGS.scannerBeepEnabled,
    scannerVibrateEnabled:
      typeof settings?.scannerVibrateEnabled === 'boolean'
        ? settings.scannerVibrateEnabled
        : DEFAULT_STORE_SETTINGS.scannerVibrateEnabled,
    sessionTimeoutMinutes:
      typeof settings?.sessionTimeoutMinutes === 'number' && settings.sessionTimeoutMinutes >= 0
        ? settings.sessionTimeoutMinutes
        : DEFAULT_STORE_SETTINGS.sessionTimeoutMinutes,
    hidePurchasePriceForStaff:
      typeof settings?.hidePurchasePriceForStaff === 'boolean'
        ? settings.hidePurchasePriceForStaff
        : DEFAULT_STORE_SETTINGS.hidePurchasePriceForStaff,
    driveFolderLink: settings?.driveFolderLink?.trim() || '',
  };
}
