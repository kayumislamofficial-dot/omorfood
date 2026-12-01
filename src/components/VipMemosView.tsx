import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bluetooth,
  BluetoothConnected,
  Camera,
  CheckCircle2,
  Cloud,
  CloudUpload,
  ExternalLink,
  FileDown,
  FolderOpen,
  HardDrive,
  Link2,
  Minus,
  Phone,
  Plus,
  PlusCircle,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  getCachedPrinterStatus,
  isWebBluetoothSupported,
  printCapturedThermalMemo,
  setupWebBluetoothPrinter,
  subscribePrinterStatus,
  type BluetoothPrinterStatus,
} from '../lib/bluetoothPrinter';
import {
  formatBDT,
  formatMemoDateTimeBn,
  normalizeBarcode,
  normalizePhone,
  toBnDigits,
} from '../lib/format';
import {
  backupVipMemoPdfToDrive,
  checkDriveVipDatabaseExists,
  connectGoogleDrive,
  DriveActionError,
  extractDriveFolderId,
  invalidateDriveFolderCache,
  isDriveConnectedInMemory,
  loadVipDataFromDrive,
  mergeVipCustomers,
  mergeVipMemos,
  saveVipDataToDrive,
  scanDriveRecoverableMemos,
  testDriveFolderLink,
  type DriveRecoverableEntry,
} from '../lib/googleDrive';
import { buildMemoPdfBlob, type MemoRenderData } from '../lib/memoCanvas';
import {
  deleteVipMemoOffline,
  replaceVipCustomersCache,
  saveOfflineKey,
  saveVipCustomerOffline,
  saveVipMemoOffline,
  type OfflineProductInput,
} from '../lib/offlineDb';
import { getRolePermissions } from '../lib/permissions';
import { buildProductIndex, lookupProductByBarcode } from '../lib/productIndex';
import { triggerScanFeedback } from '../lib/soundFeedback';
import {
  buildVipCustomerId,
  deleteVipMemo,
  saveStoreSettings,
  syncVipCustomerToFirestore,
  syncVipMemoToFirestore,
  updateVipMemoDriveMetadata,
  updateVipMemoPrintedAt,
} from '../services/storeService';
import {
  PRODUCT_UNITS,
  resolveStoreSettings,
  type AppActorRole,
  type CalculatorRow,
  type Category,
  type Product,
  type StoreSettings,
  type VipCustomer,
  type VipMemo,
  type VipMemoItem,
} from '../types/store';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { CustomProductModal, type CustomProductDraft } from './CustomProductModal';
import { createEmptyCalculatorRow, type InvoiceDraftTransfer } from './InvoiceCalculatorView';
import { MemoPreviewSheet } from './MemoPreviewSheet';
import { PrintInvoiceModal } from './PrintInvoiceModal';
import { ProductSelectModal } from './ProductSelectModal';

interface VipMemosViewProps {
  products: Product[];
  categories: Category[];
  settings: StoreSettings | null;
  settingsExists?: boolean;
  savedDriveFolderLink?: string;
  actor: { staffId: string; name: string; role: AppActorRole };
  isOnline: boolean;
  vipCustomers: VipCustomer[];
  vipMemos: VipMemo[];
  initialDraft?: InvoiceDraftTransfer | null;
  autoPrintOnSave?: boolean;
  onToggleAutoPrint?: (enabled: boolean) => void;
  onClearInitialDraft?: () => void;
  onDriveFolderLinkChanged?: (link: string) => void;
  onLocalMemoSaved: (customer: VipCustomer, memo: VipMemo) => void;
  onLocalMemoUpdated: (memo: VipMemo) => void;
  onLocalMemoDeleted: (memoId: string) => void;
  onDriveRecordsMerged: (customers: VipCustomer[], memos: VipMemo[]) => void;
  onQueueOfflineProduct?: (
    action: 'create' | 'update',
    input: OfflineProductInput,
    editingProduct: Product | null
  ) => Promise<void>;
}

export function VipMemosView({
  products,
  categories,
  settings,
  settingsExists = false,
  savedDriveFolderLink = '',
  actor,
  isOnline,
  vipCustomers,
  vipMemos,
  initialDraft = null,
  autoPrintOnSave = false,
  onToggleAutoPrint,
  onClearInitialDraft,
  onDriveFolderLinkChanged,
  onLocalMemoSaved,
  onLocalMemoUpdated,
  onLocalMemoDeleted,
  onDriveRecordsMerged,
  onQueueOfflineProduct,
}: VipMemosViewProps) {
  const cfg = resolveStoreSettings(settings);
  const perms = getRolePermissions(actor.role);
  const productIndex = useMemo(() => buildProductIndex(products), [products]);

  const [phoneSearch, setPhoneSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [mode, setMode] = useState<'directory' | 'create'>(() =>
    perms.canCreateInvoices && initialDraft ? 'create' : 'directory'
  );
  const effectiveMode = perms.canCreateInvoices ? mode : 'directory';

  // Create VIP Memo Form
  const [custPhone, setCustPhone] = useState('');
  const [custName, setCustName] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [rows, setRows] = useState<CalculatorRow[]>(() =>
    initialDraft && initialDraft.rows.length > 0
      ? initialDraft.rows
      : [createEmptyCalculatorRow(), createEmptyCalculatorRow()]
  );
  const [discountInput, setDiscountInput] = useState(() =>
    initialDraft && initialDraft.discount > 0 ? String(initialDraft.discount) : ''
  );
  const [deliveryInput, setDeliveryInput] = useState(() =>
    initialDraft && initialDraft.deliveryCharge > 0 ? String(initialDraft.deliveryCharge) : ''
  );

  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [isScanOpen, setIsScanOpen] = useState(false);
  const [previewMemo, setPreviewMemo] = useState<VipMemo | null>(null);

  const [statusMsg, setStatusMsg] = useState<{
    type: 'ok' | 'err' | 'info';
    text: string;
    actionUrl?: string;
    actionLabel?: string;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  const [driveConnected, setDriveConnected] = useState(() => isDriveConnectedInMemory());
  const [driveLoadedAt, setDriveLoadedAt] = useState<string | null>(null);
  const [folderLinkInput, setFolderLinkInput] = useState(
    () => (settings?.driveFolderLink || savedDriveFolderLink || '').trim()
  );
  const [verifiedFolderName, setVerifiedFolderName] = useState<string | null>(null);
  const [verifiedFolderId, setVerifiedFolderId] = useState<string | null>(null);
  const [isSavingFolderLink, setIsSavingFolderLink] = useState(false);
  const hasEditedFolderRef = useRef(false);

  // Silent Auto-Print & Bluetooth status tracking
  const [btStatus, setBtStatus] = useState<BluetoothPrinterStatus>(() => getCachedPrinterStatus());
  const [autoPrintMemo, setAutoPrintMemo] = useState<VipMemo | null>(null);
  const autoPrintCaptureRef = useRef<HTMLDivElement | null>(null);

  const [pendingDriveSyncAction, setPendingDriveSyncAction] = useState<
    | null
    | {
        title: string;
        description: string;
        onConfirm: () => Promise<void>;
      }
  >(null);

  // Safe Delete & Google Drive Recovery State
  const [confirmDeleteMemo, setConfirmDeleteMemo] = useState<VipMemo | null>(null);
  const [isDeletingMemo, setIsDeletingMemo] = useState(false);
  const [isRecoveryOpen, setIsRecoveryOpen] = useState(false);
  const [isLoadingRecovery, setIsLoadingRecovery] = useState(false);
  const [recoveryFilter, setRecoveryFilter] = useState<'missing' | 'all'>('missing');
  const [recoverySearch, setRecoverySearch] = useState('');
  const [recoveryData, setRecoveryData] = useState<{
    folderId: string;
    folderName: string;
    customers: VipCustomer[];
    entries: DriveRecoverableEntry[];
  } | null>(null);
  const [recoveryError, setRecoveryError] = useState<{
    text: string;
    actionUrl?: string;
    actionLabel?: string;
  } | null>(null);
  const [restoringKey, setRestoringKey] = useState<string | null>(null);

  const effectiveFolderLink = (
    folderLinkInput ||
    settings?.driveFolderLink ||
    savedDriveFolderLink ||
    ''
  ).trim();

  useEffect(() => {
    const unsub = subscribePrinterStatus(() => {
      setBtStatus(getCachedPrinterStatus());
    });
    return unsub;
  }, []);

  useEffect(() => {
    const incoming = (settings?.driveFolderLink || savedDriveFolderLink || '').trim();
    if (!hasEditedFolderRef.current && incoming) {
      setFolderLinkInput(incoming);
    }
  }, [settings?.driveFolderLink, savedDriveFolderLink]);

  useEffect(() => {
    if (perms.canCreateInvoices && initialDraft && initialDraft.rows.length > 0) {
      setRows(initialDraft.rows);
      setDiscountInput(initialDraft.discount > 0 ? String(initialDraft.discount) : '');
      setDeliveryInput(initialDraft.deliveryCharge > 0 ? String(initialDraft.deliveryCharge) : '');
      setMode('create');
      onClearInitialDraft?.();
    }
  }, [perms.canCreateInvoices, initialDraft, onClearInitialDraft]);

  // Autofill customer profile from Drive/Firestore-synced VIP records when typing phone number
  useEffect(() => {
    const clean = normalizePhone(custPhone);
    if (clean.length < 6) return;
    const match = vipCustomers.find((c) => normalizePhone(c.phone) === clean);
    if (match) {
      setCustName(match.name);
      setCustAddress(match.address);
    }
  }, [custPhone, vipCustomers]);

  const matchedCustomers = useMemo(() => {
    const qDigits = normalizePhone(phoneSearch);
    const qText = phoneSearch.trim().toLowerCase();
    if (!qText) return vipCustomers;
    return vipCustomers.filter(
      (c) =>
        (qDigits && normalizePhone(c.phone).includes(qDigits)) ||
        c.phone.toLowerCase().includes(qText) ||
        c.name.toLowerCase().includes(qText)
    );
  }, [vipCustomers, phoneSearch]);

  const selectedCustomer = useMemo(
    () => vipCustomers.find((c) => c.id === selectedCustomerId) || null,
    [vipCustomers, selectedCustomerId]
  );

  const customerMemos = useMemo(() => {
    if (selectedCustomer) {
      return vipMemos.filter(
        (m) =>
          m.customerId === selectedCustomer.id ||
          normalizePhone(m.customerPhone) === normalizePhone(selectedCustomer.phone)
      );
    }
    const qDigits = normalizePhone(phoneSearch);
    if (qDigits.length >= 4) {
      return vipMemos.filter((m) => normalizePhone(m.customerPhone).includes(qDigits));
    }
    return vipMemos.slice(0, 40);
  }, [vipMemos, selectedCustomer, phoneSearch]);

  const pendingSyncCount = useMemo(
    () => vipMemos.filter((m) => m.pendingSync).length,
    [vipMemos]
  );
  const unbackedDriveCount = useMemo(
    () =>
      vipMemos.filter(
        (m) => !m.driveFileId || (verifiedFolderId && m.driveFolderId !== verifiedFolderId)
      ).length,
    [vipMemos, verifiedFolderId]
  );

  const activeRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          (r.isCustom ? r.customName.trim().length > 0 : r.product !== null) &&
          Number.isFinite(r.quantity) &&
          r.quantity > 0
      ),
    [rows]
  );

  const subtotal = useMemo(
    () => activeRows.reduce((s, r) => s + Math.max(0, r.unitPrice) * r.quantity, 0),
    [activeRows]
  );
  const discountAmount = Math.min(subtotal, Math.max(0, Number(discountInput) || 0));
  const deliveryAmount = Math.max(0, Number(deliveryInput) || 0);
  const grandTotal = Math.max(0, subtotal - discountAmount + deliveryAmount);

  const handleSelectProductForRow = (product: Product) => {
    if (!activeRowId) return;
    setRows((prev) =>
      prev.map((row) =>
        row.rowId === activeRowId
          ? {
              ...row,
              product,
              isCustom: false,
              customName: '',
              unit: product.unit || 'পিস',
              unitPrice: product.sellingPrice,
              quantity: row.quantity > 0 ? row.quantity : 1,
            }
          : row
      )
    );
    setActiveRowId(null);
  };

  const handleAddCustomProduct = (draft: CustomProductDraft) => {
    setRows((prev) => {
      const emptyIdx = prev.findIndex((r) => !r.isCustom && r.product === null);
      const nextRow: CalculatorRow = {
        rowId: createEmptyCalculatorRow().rowId,
        product: null,
        isCustom: true,
        customName: draft.name,
        unit: draft.unit,
        unitPrice: draft.unitPrice,
        quantity: draft.quantity,
      };
      if (emptyIdx >= 0) return prev.map((r, i) => (i === emptyIdx ? nextRow : r));
      return [...prev, nextRow];
    });
  };

  const handleScanToVipMemo = (rawCode: string) => {
    setIsScanOpen(false);
    const cleaned = normalizeBarcode(rawCode);
    const match = lookupProductByBarcode(productIndex, cleaned);
    if (!match) {
      setStatusMsg({
        type: 'err',
        text: `"${cleaned}" বারকোডের কোনো পণ্য ডাটাবেসে পাওয়া যায়নি।`,
      });
      return;
    }
    triggerScanFeedback({
      beepEnabled: cfg.scannerBeepEnabled,
      vibrateEnabled: cfg.scannerVibrateEnabled,
    });
    setRows((prev) => {
      const existingIdx = prev.findIndex((r) => !r.isCustom && r.product?.id === match.id);
      if (existingIdx >= 0) {
        return prev.map((r, i) =>
          i === existingIdx ? { ...r, quantity: Number((r.quantity + 1).toFixed(3)) } : r
        );
      }
      const emptyIdx = prev.findIndex((r) => !r.isCustom && r.product === null);
      const nextRow: CalculatorRow = {
        rowId: createEmptyCalculatorRow().rowId,
        product: match,
        isCustom: false,
        customName: '',
        unit: match.unit || 'পিস',
        unitPrice: match.sellingPrice,
        quantity: 1,
      };
      if (emptyIdx >= 0) return prev.map((r, i) => (i === emptyIdx ? nextRow : r));
      return [...prev, nextRow];
    });
  };

  const handleSaveVipMemo = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    const cleanPhone = normalizePhone(custPhone);
    if (cleanPhone.length < 6) {
      setStatusMsg({ type: 'err', text: 'VIP কাস্টমারের সঠিক ফোন নম্বর দিন।' });
      return;
    }
    if (!custName.trim()) {
      setStatusMsg({ type: 'err', text: 'কাস্টমারের নাম লিখুন।' });
      return;
    }
    if (activeRows.length === 0) {
      setStatusMsg({ type: 'err', text: 'মেমোতে কমপক্ষে একটি পণ্য যোগ করুন।' });
      return;
    }

    setIsSaving(true);
    const now = new Date();
    const customerId = buildVipCustomerId(cleanPhone);
    const memoId = `memo_${now.getTime()}_${Math.random().toString(36).slice(2, 7)}`;
    const memoNumber = `VIP-${String(now.getFullYear()).slice(-2)}${String(
      now.getMonth() + 1
    ).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(
      now.getHours()
    ).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(
      now.getSeconds()
    ).padStart(2, '0')}`;

    const items: VipMemoItem[] = activeRows.map((r) => {
      const name = r.isCustom ? r.customName.trim() : r.product!.nameBn;
      const unitPrice = Math.max(0, Number(r.unitPrice) || 0);
      const qty = Math.max(0.01, Number(r.quantity) || 1);
      return {
        productId: r.isCustom ? 'custom' : r.product!.id,
        name,
        quantity: qty,
        unit: r.unit || 'পিস',
        unitPrice,
        totalPrice: unitPrice * qty,
        isCustom: r.isCustom,
      };
    });

    const existingCust = vipCustomers.find((c) => c.id === customerId);
    const customerObj: VipCustomer = {
      id: customerId,
      phone: cleanPhone,
      name: custName.trim(),
      address: custAddress.trim(),
      totalMemos: (existingCust?.totalMemos || 0) + 1,
      lastMemoAt: now.toISOString(),
      createdAt: existingCust?.createdAt || now.toISOString(),
      updatedAt: now.toISOString(),
      createdBy: actor.staffId,
      pendingSync: !isOnline,
    };

    let memoObj: VipMemo = {
      id: memoId,
      memoNumber,
      customerId,
      customerPhone: cleanPhone,
      customerName: custName.trim(),
      customerAddress: custAddress.trim(),
      memoDateIso: now.toISOString(),
      items,
      subtotal,
      discount: discountAmount,
      deliveryCharge: deliveryAmount,
      grandTotal,
      staffId: actor.staffId,
      staffName: actor.name,
      driveFileId: '',
      driveFolderId: '',
      driveBackedUpAt: '',
      createdBy: actor.staffId,
      pendingSync: true,
    };

    // 1. Always save locally first (IndexedDB + Android SQLite) — guarantees zero data loss offline
    await Promise.all([saveVipCustomerOffline(customerObj), saveVipMemoOffline(memoObj)]);
    onLocalMemoSaved(customerObj, memoObj);

    let syncNote = 'অফলাইনে লোকাল ডাটাবেসে সংরক্ষিত হয়েছে। ইন্টারনেট পেলে স্বয়ংক্রিয়ভাবে সিঙ্ক হবে।';

    // 2. If online, sync immediately to Firestore & auto-backup PDF to Drive if connected
    if (isOnline) {
      try {
        await syncVipMemoToFirestore(memoObj);
        memoObj = { ...memoObj, pendingSync: false };
        await saveVipMemoOffline(memoObj);
        onLocalMemoUpdated(memoObj);
        syncNote = 'VIP মেমো সফলভাবে সংরক্ষিত এবং ক্লাউডে সিঙ্ক হয়েছে।';

        if (isDriveConnectedInMemory()) {
          const driveInfo = await backupVipMemoPdfToDrive(
            memoObj,
            settings,
            false,
            effectiveFolderLink
          );
          await updateVipMemoDriveMetadata(memoObj.id, driveInfo);
          memoObj = { ...memoObj, ...driveInfo };
          await saveVipMemoOffline(memoObj);
          onLocalMemoUpdated(memoObj);
          syncNote = 'VIP মেমো সংরক্ষিত এবং আপনার Google Drive ফোল্ডারে PDF ব্যাকআপ সম্পন্ন হয়েছে।';
        }
      } catch {
        // Keep pendingSync=true so App background sync retries when ready
      }
    }

    setSelectedCustomerId(customerId);
    setMode('directory');
    setRows([createEmptyCalculatorRow(), createEmptyCalculatorRow()]);
    setDiscountInput('');
    setDeliveryInput('');

    // Auto-Print on Save (no manual popup) when toggled ON and a Bluetooth/Wi-Fi printer is connected
    const currentPrinter = getCachedPrinterStatus();
    if (autoPrintOnSave && currentPrinter.connected) {
      const printNowIso = new Date().toISOString();
      memoObj = { ...memoObj, lastPrintedAt: printNowIso };
      await saveVipMemoOffline(memoObj);
      onLocalMemoUpdated(memoObj);
      if (isOnline && !memoObj.pendingSync) {
        void updateVipMemoPrintedAt(memoObj.id, printNowIso).catch(() => {});
      }

      setAutoPrintMemo(memoObj);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
      try {
        const memoRenderData: MemoRenderData = {
          memoNumber: memoObj.memoNumber,
          dateIso: memoObj.memoDateIso,
          printedAtIso: printNowIso,
          customerName: memoObj.customerName,
          customerAddress: memoObj.customerAddress,
          customerPhone: memoObj.customerPhone,
          items: memoObj.items,
          subtotal: memoObj.subtotal,
          discount: memoObj.discount,
          deliveryCharge: memoObj.deliveryCharge,
          grandTotal: memoObj.grandTotal,
          staffName: memoObj.staffName,
        };
        const printed = await printCapturedThermalMemo(
          autoPrintCaptureRef.current,
          cfg.paperSize,
          memoRenderData,
          settings
        );
        setStatusMsg({
          type: 'ok',
          text: `${syncNote} (${printed.printerName}-এ স্বয়ংক্রিয় POS প্রিন্ট সম্পন্ন হয়েছে!)`,
        });
      } catch (printErr) {
        setStatusMsg({
          type: 'err',
          text: `${syncNote} · অটো-প্রিন্ট ব্যর্থ: ${
            printErr instanceof Error ? printErr.message : 'প্রিন্টার চেক করুন'
          }`,
        });
        setPreviewMemo(memoObj);
      } finally {
        setAutoPrintMemo(null);
      }
    } else {
      setStatusMsg({ type: 'ok', text: syncNote });
      setPreviewMemo(memoObj);
    }
    setIsSaving(false);
  };

  const handleSaveAndVerifyFolderLink = async (forceAccountSwitch = false) => {
    setStatusMsg(null);
    const trimmed = folderLinkInput.trim();
    if (!trimmed) {
      invalidateDriveFolderCache();
      setVerifiedFolderName(null);
      setVerifiedFolderId(null);
      await saveOfflineKey('driveFolderLink', '');
      onDriveFolderLinkChanged?.('');
      if (perms.canAccessAdminSettings && isOnline) {
        await saveStoreSettings({ ...cfg, driveFolderLink: '' }, settingsExists).catch(() => {});
      }
      setStatusMsg({
        type: 'info',
        text: 'ডিফল্ট "OMAR FOOD VIP Memos" ফোল্ডার নির্বাচন করা হয়েছে।',
      });
      return;
    }

    if (!extractDriveFolderId(trimmed)) {
      setStatusMsg({
        type: 'err',
        text: 'সঠিক Google Drive ফোল্ডারের Share Link পেস্ট করুন (যেমন: https://drive.google.com/drive/folders/...)।',
      });
      return;
    }

    setIsSavingFolderLink(true);
    try {
      await saveOfflineKey('driveFolderLink', trimmed);
      onDriveFolderLinkChanged?.(trimmed);
      if (perms.canAccessAdminSettings && isOnline) {
        await saveStoreSettings({ ...cfg, driveFolderLink: trimmed }, settingsExists).catch(() => {});
      }
      if (!isOnline) {
        setStatusMsg({
          type: 'ok',
          text: 'ফোল্ডার লিংকটি অফলাইনে সংরক্ষণ করা হয়েছে। ইন্টারনেট চালু হলে যাচাই করে ব্যাকআপ নেবে।',
        });
        return;
      }
      const info = await testDriveFolderLink(trimmed, forceAccountSwitch);
      setDriveConnected(true);
      setVerifiedFolderName(info.folderName);
      setVerifiedFolderId(info.folderId);
      setStatusMsg({
        type: 'ok',
        text: `Google Drive ফোল্ডার "${info.folderName}" সফলভাবে সংযুক্ত হয়েছে! এখন থেকে সেভ ও সিঙ্ক করলে সব মেমো এই ফোল্ডারেই যাবে।`,
      });
    } catch (err) {
      const enableUrl = err instanceof DriveActionError ? err.enableUrl : undefined;
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Google Drive ফোল্ডার যাচাই করা যায়নি।',
        actionUrl: enableUrl,
        actionLabel: enableUrl
          ? `Google Drive API চালু করুন (${
              err instanceof DriveActionError && err.projectId ? `Project #${err.projectId}` : 'Cloud Console'
            })`
          : undefined,
      });
    } finally {
      setIsSavingFolderLink(false);
    }
  };

  /**
   * Fetches VIP customers & memos directly from the target Google Drive folder (READ-only, safe) and merges locally + Firestore.
   */
  const pullVipRecordsFromDrive = async (silentIfEmpty = false) => {
    if (!isOnline) {
      setStatusMsg({ type: 'err', text: 'Google Drive থেকে ডেটা আনতে ইন্টারনেট সংযোগ প্রয়োজন।' });
      return;
    }
    setIsSyncingDrive(true);
    setStatusMsg(null);
    try {
      const driveData = await loadVipDataFromDrive(true, effectiveFolderLink);
      setDriveConnected(true);
      setVerifiedFolderName(driveData.folderName);
      setVerifiedFolderId(driveData.folderId);
      setDriveLoadedAt(new Date().toISOString());

      if (!driveData.existsOnDrive) {
        if (!silentIfEmpty) {
          setStatusMsg({
            type: 'info',
            text: `"${driveData.folderName}" ফোল্ডারটি সংযুক্ত হয়েছে। এই ফোল্ডারে এখনও কোনো VIP ডাটাবেস ফাইল নেই — "Drive-এ সিঙ্ক" দিয়ে বর্তমান ডেটা ওই ফোল্ডারে সেভ করুন।`,
          });
        }
        return;
      }

      const mergedCustomers = mergeVipCustomers(vipCustomers, driveData.customers);
      const mergedMemos = mergeVipMemos(vipMemos, driveData.memos);

      await replaceVipCustomersCache(mergedCustomers);
      for (const m of driveData.memos) {
        await saveVipMemoOffline({ ...m, pendingSync: false });
      }
      onDriveRecordsMerged(mergedCustomers, mergedMemos);

      // Keep Firestore synced with any records restored from Google Drive
      for (const c of driveData.customers) {
        await syncVipCustomerToFirestore(c).catch(() => {});
      }
      for (const m of driveData.memos) {
        await syncVipMemoToFirestore(m).catch(() => {});
      }

      // If user already typed a phone number on the form, populate name/address from Drive immediately
      const cleanTyped = normalizePhone(custPhone);
      if (cleanTyped.length >= 6) {
        const hit = mergedCustomers.find((c) => normalizePhone(c.phone) === cleanTyped);
        if (hit) {
          setCustName(hit.name);
          setCustAddress(hit.address);
        }
      }

      setStatusMsg({
        type: 'ok',
        text: `"${driveData.folderName}" ফোল্ডার থেকে ${toBnDigits(
          driveData.customers.length
        )}জন VIP কাস্টমার ও ${toBnDigits(driveData.memos.length)}টি মেমো সফলভাবে লোড হয়েছে।`,
      });
    } catch (err) {
      const enableUrl = err instanceof DriveActionError ? err.enableUrl : undefined;
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Google Drive থেকে ডেটা আনা যায়নি।',
        actionUrl: enableUrl,
        actionLabel: enableUrl ? 'Google Drive API চালু করুন (Cloud Console)' : undefined,
      });
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const handleConnectDrive = async () => {
    await pullVipRecordsFromDrive(false);
  };

  const executeDriveFullSyncAndBackup = async () => {
    setIsSyncingDrive(true);
    setStatusMsg(null);
    try {
      await connectGoogleDrive(true);
      setDriveConnected(true);

      // 1. Push any pending offline memos to Firestore & back up PDFs to target folder
      const workingMemos: VipMemo[] = [];
      for (const m of vipMemos) {
        let next = m;
        if (next.pendingSync) {
          await syncVipMemoToFirestore(next);
          next = { ...next, pendingSync: false };
        }
        if (!next.driveFileId || (verifiedFolderId && next.driveFolderId !== verifiedFolderId)) {
          const driveInfo = await backupVipMemoPdfToDrive(
            next,
            settings,
            false,
            effectiveFolderLink
          );
          await updateVipMemoDriveMetadata(next.id, driveInfo);
          next = { ...next, ...driveInfo };
        }
        await saveVipMemoOffline(next);
        workingMemos.push(next);
      }

      // 2. Also ensure current typed VIP customer (even before creating memo) is included if valid
      let workingCustomers = [...vipCustomers];
      const typedClean = normalizePhone(custPhone);
      if (mode === 'create' && typedClean.length >= 6 && custName.trim()) {
        const custId = buildVipCustomerId(typedClean);
        const existing = workingCustomers.find((c) => c.id === custId);
        const typedCustomer: VipCustomer = {
          id: custId,
          phone: typedClean,
          name: custName.trim(),
          address: custAddress.trim(),
          totalMemos: existing?.totalMemos || 0,
          createdAt: existing?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          createdBy: actor.staffId,
        };
        await saveVipCustomerOffline(typedCustomer);
        await syncVipCustomerToFirestore(typedCustomer).catch(() => {});
        workingCustomers = mergeVipCustomers(workingCustomers, [typedCustomer]);
      }

      // 3. Save/Update master JSON database file inside the target Google Drive folder
      const synced = await saveVipDataToDrive(
        workingCustomers,
        workingMemos,
        false,
        effectiveFolderLink
      );
      setVerifiedFolderName(synced.folderName);
      setVerifiedFolderId(synced.folderId);
      await replaceVipCustomersCache(synced.customers);
      onDriveRecordsMerged(synced.customers, synced.memos);
      setDriveLoadedAt(new Date().toISOString());

      setStatusMsg({
        type: 'ok',
        text: `"${synced.folderName}" ফোল্ডারে ${toBnDigits(
          synced.customers.length
        )}জন VIP কাস্টমার, ${toBnDigits(synced.memos.length)}টি মেমো ও সব PDF ব্যাকআপ সম্পন্ন হয়েছে।`,
      });
    } catch (err) {
      const enableUrl = err instanceof DriveActionError ? err.enableUrl : undefined;
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Google Drive সিঙ্ক সম্পূর্ণ হয়নি।',
        actionUrl: enableUrl,
        actionLabel: enableUrl
          ? `Google Drive API চালু করুন (${
              err instanceof DriveActionError && err.projectId ? `Project #${err.projectId}` : 'Cloud Console'
            })`
          : undefined,
      });
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const handleRequestDriveSyncAndBackup = async () => {
    if (!isOnline) {
      setStatusMsg({ type: 'err', text: 'Google Drive ব্যাকআপের জন্য ইন্টারনেট প্রয়োজন।' });
      return;
    }
    setStatusMsg(null);
    try {
      await connectGoogleDrive(true);
      setDriveConnected(true);
      const dbCheck = await checkDriveVipDatabaseExists(false, effectiveFolderLink);
      setVerifiedFolderName(dbCheck.folderName);
      setVerifiedFolderId(dbCheck.folderId);
      if (dbCheck.exists) {
        setPendingDriveSyncAction({
          title: 'Google Drive VIP ডাটাবেস আপডেট নিশ্চিত করুন',
          description: `আপনার "${dbCheck.folderName}" ফোল্ডারে থাকা VIP কাস্টমার ও মেমো ডাটাবেস (${toBnDigits(
            vipCustomers.length
          )}জন কাস্টমার, ${toBnDigits(
            vipMemos.length
          )}টি মেমো) এবং নতুন মেমো PDF আপডেট করতে চান?`,
          onConfirm: executeDriveFullSyncAndBackup,
        });
        return;
      }
      await executeDriveFullSyncAndBackup();
    } catch (err) {
      const enableUrl = err instanceof DriveActionError ? err.enableUrl : undefined;
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Google Drive সংযুক্ত করা যায়নি।',
        actionUrl: enableUrl,
        actionLabel: enableUrl
          ? `Google Drive API চালু করুন (${
              err instanceof DriveActionError && err.projectId ? `Project #${err.projectId}` : 'Cloud Console'
            })`
          : undefined,
      });
    }
  };

  const handleBackupSingleMemo = async (memo: VipMemo) => {
    if (!isOnline) {
      setStatusMsg({ type: 'err', text: 'Google Drive ব্যাকআপের জন্য ইন্টারনেট চালু করুন।' });
      return;
    }
    setIsSyncingDrive(true);
    setStatusMsg(null);
    try {
      const driveInfo = await backupVipMemoPdfToDrive(
        memo,
        settings,
        true,
        effectiveFolderLink
      );
      setDriveConnected(true);
      if (!memo.pendingSync) {
        await updateVipMemoDriveMetadata(memo.id, driveInfo);
      }
      const updated = { ...memo, ...driveInfo };
      await saveVipMemoOffline(updated);
      onLocalMemoUpdated(updated);
      setStatusMsg({
        type: 'ok',
        text: `মেমো ${toBnDigits(memo.memoNumber)} আপনার Google Drive ফোল্ডারে ব্যাকআপ হয়েছে।`,
      });
    } catch (err) {
      const enableUrl = err instanceof DriveActionError ? err.enableUrl : undefined;
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Drive ব্যাকআপ ব্যর্থ হয়েছে।',
        actionUrl: enableUrl,
        actionLabel: enableUrl
          ? `Google Drive API চালু করুন (${
              err instanceof DriveActionError && err.projectId ? `Project #${err.projectId}` : 'Cloud Console'
            })`
          : undefined,
      });
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const handleOpenDriveRecovery = async (forceAccountSwitch = false) => {
    setIsRecoveryOpen(true);
    setRecoveryError(null);
    if (!isOnline) {
      setRecoveryError({
        text: 'Google Drive থেকে মেমো রিকভারি করতে ইন্টারনেট সংযোগ প্রয়োজন।',
      });
      return;
    }
    setIsLoadingRecovery(true);
    try {
      const result = await scanDriveRecoverableMemos(effectiveFolderLink, true, forceAccountSwitch);
      setDriveConnected(true);
      setVerifiedFolderName(result.folderName);
      setVerifiedFolderId(result.folderId);
      setRecoveryData(result);
      const localIds = new Set(vipMemos.map((m) => m.id));
      const hasMissing = result.entries.some((e) => e.memo && !localIds.has(e.memo.id));
      setRecoveryFilter(hasMissing ? 'missing' : 'all');
    } catch (err) {
      const enableUrl = err instanceof DriveActionError ? err.enableUrl : undefined;
      setRecoveryError({
        text: err instanceof Error ? err.message : 'Google Drive থেকে মেমো তালিকা পড়া যায়নি।',
        actionUrl: enableUrl,
        actionLabel: enableUrl
          ? `Google Drive API চালু করুন (${
              err instanceof DriveActionError && err.projectId ? `Project #${err.projectId}` : 'Cloud Console'
            })`
          : undefined,
      });
    } finally {
      setIsLoadingRecovery(false);
    }
  };

  const handleRestoreEntryFromDrive = async (entry: DriveRecoverableEntry) => {
    if (!entry.memo) return;
    setRestoringKey(entry.key);
    setRecoveryError(null);
    try {
      let restoredMemo: VipMemo = { ...entry.memo, pendingSync: !isOnline };
      const matchedCust = recoveryData?.customers.find(
        (c) =>
          c.id === restoredMemo.customerId ||
          normalizePhone(c.phone) === normalizePhone(restoredMemo.customerPhone)
      );
      const custRecord: VipCustomer = matchedCust || {
        id: restoredMemo.customerId,
        phone: restoredMemo.customerPhone,
        name: restoredMemo.customerName,
        address: restoredMemo.customerAddress || '',
        totalMemos: 1,
        lastMemoAt: restoredMemo.memoDateIso,
        createdAt: restoredMemo.memoDateIso,
        updatedAt: new Date().toISOString(),
        createdBy: 'drive-recovery',
        pendingSync: !isOnline,
      };

      if (isOnline) {
        await syncVipMemoToFirestore(restoredMemo);
        if (restoredMemo.driveFileId) {
          await updateVipMemoDriveMetadata(restoredMemo.id, {
            driveFileId: restoredMemo.driveFileId,
            driveFolderId: restoredMemo.driveFolderId || recoveryData?.folderId || '',
            driveBackedUpAt: restoredMemo.driveBackedUpAt || new Date().toISOString(),
          }).catch(() => {});
        }
        restoredMemo = { ...restoredMemo, pendingSync: false };
      }

      await saveVipCustomerOffline(custRecord);
      await saveVipMemoOffline(restoredMemo);
      onLocalMemoSaved(custRecord, restoredMemo);
      setStatusMsg({
        type: 'ok',
        text: `মেমো ${toBnDigits(restoredMemo.memoNumber)} Google Drive থেকে সফলভাবে অ্যাপে রিকভার করা হয়েছে।`,
      });
    } catch (err) {
      setRecoveryError({
        text: err instanceof Error ? err.message : 'মেমো রিকভার করা যায়নি।',
      });
    } finally {
      setRestoringKey(null);
    }
  };

  const handleRestoreAllMissingFromDrive = async () => {
    if (!recoveryData) return;
    const localIds = new Set(vipMemos.map((m) => m.id));
    const missingEntries = recoveryData.entries.filter(
      (e): e is DriveRecoverableEntry & { memo: VipMemo } => Boolean(e.memo && !localIds.has(e.memo.id))
    );
    if (missingEntries.length === 0) return;

    setRestoringKey('ALL');
    setRecoveryError(null);
    try {
      const nextCustomersMap = new Map<string, VipCustomer>();
      for (const c of vipCustomers) nextCustomersMap.set(c.id, c);

      const restoredMemos: VipMemo[] = [];
      for (const entry of missingEntries) {
        let m: VipMemo = { ...entry.memo, pendingSync: !isOnline };
        const matchedCust = recoveryData.customers.find(
          (c) =>
            c.id === m.customerId ||
            normalizePhone(c.phone) === normalizePhone(m.customerPhone)
        );
        const cust: VipCustomer = matchedCust || {
          id: m.customerId,
          phone: m.customerPhone,
          name: m.customerName,
          address: m.customerAddress || '',
          totalMemos: 1,
          lastMemoAt: m.memoDateIso,
          createdAt: m.memoDateIso,
          updatedAt: new Date().toISOString(),
          createdBy: 'drive-recovery',
          pendingSync: !isOnline,
        };
        if (isOnline) {
          await syncVipMemoToFirestore(m);
          if (m.driveFileId) {
            await updateVipMemoDriveMetadata(m.id, {
              driveFileId: m.driveFileId,
              driveFolderId: m.driveFolderId || recoveryData.folderId,
              driveBackedUpAt: m.driveBackedUpAt || new Date().toISOString(),
            }).catch(() => {});
          }
          m = { ...m, pendingSync: false };
        }
        await saveVipCustomerOffline(cust);
        await saveVipMemoOffline(m);
        nextCustomersMap.set(cust.id, cust);
        restoredMemos.push(m);
      }

      const mergedMemos = mergeVipMemos(vipMemos, restoredMemos);
      const mergedCustomers = Array.from(nextCustomersMap.values());
      onDriveRecordsMerged(mergedCustomers, mergedMemos);
      setStatusMsg({
        type: 'ok',
        text: `Google Drive থেকে মোট ${toBnDigits(restoredMemos.length)}টি মুছে ফেলা মেমো সফলভাবে রিকভার করা হয়েছে।`,
      });
    } catch (err) {
      setRecoveryError({
        text: err instanceof Error ? err.message : 'সব মেমো রিকভার করা যায়নি।',
      });
    } finally {
      setRestoringKey(null);
    }
  };

  const handleConfirmDeleteMemo = async (backupToDriveFirst: boolean) => {
    if (!confirmDeleteMemo) return;
    const target = confirmDeleteMemo;
    setIsDeletingMemo(true);
    setStatusMsg(null);
    try {
      let backedUpNow = Boolean(target.driveFileId);
      if (backupToDriveFirst && isOnline && !target.driveFileId) {
        const driveInfo = await backupVipMemoPdfToDrive(
          target,
          settings,
          true,
          effectiveFolderLink
        );
        setDriveConnected(true);
        backedUpNow = Boolean(driveInfo.driveFileId);
      }

      if (!target.pendingSync) {
        if (!isOnline) {
          throw new Error('ক্লাউডে থাকা মেমো মুছে ফেলতে ইন্টারনেট সংযোগ প্রয়োজন।');
        }
        await deleteVipMemo(target.id);
      }
      await deleteVipMemoOffline(target.id);
      onLocalMemoDeleted(target.id);
      setConfirmDeleteMemo(null);
      setStatusMsg({
        type: 'info',
        text: backedUpNow
          ? `মেমো ${toBnDigits(target.memoNumber)} অ্যাপ তালিকা থেকে সরানো হয়েছে। প্রয়োজনে "Drive থেকে রিকভারি" বাটন দিয়ে আবার ফিরিয়ে এনে প্রিন্ট করতে পারবেন।`
          : `মেমো ${toBnDigits(target.memoNumber)} অ্যাপ তালিকা থেকে মুছে ফেলা হয়েছে।`,
      });
    } catch (err) {
      const enableUrl = err instanceof DriveActionError ? err.enableUrl : undefined;
      setConfirmDeleteMemo(null);
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'মেমো মুছে ফেলা যায়নি।',
        actionUrl: enableUrl,
        actionLabel: enableUrl
          ? `Google Drive API চালু করুন (${
              err instanceof DriveActionError && err.projectId ? `Project #${err.projectId}` : 'Cloud Console'
            })`
          : undefined,
      });
    } finally {
      setIsDeletingMemo(false);
    }
  };

  const handleMemoPrinted = async (memo: VipMemo, printedAtIso: string) => {
    const updated: VipMemo = { ...memo, lastPrintedAt: printedAtIso };
    await saveVipMemoOffline(updated);
    onLocalMemoUpdated(updated);
    setPreviewMemo((curr) => (curr && curr.id === updated.id ? updated : curr));
    if (isOnline && !memo.pendingSync) {
      await updateVipMemoPrintedAt(memo.id, printedAtIso).catch(() => {});
    }
  };

  const handleDownloadMemoPdf = (memo: VipMemo) => {
    const nowIso = new Date().toISOString();
    void handleMemoPrinted(memo, nowIso);
    const blob = buildMemoPdfBlob(
      {
        memoNumber: memo.memoNumber,
        dateIso: memo.memoDateIso,
        printedAtIso: nowIso,
        customerName: memo.customerName,
        customerAddress: memo.customerAddress,
        customerPhone: memo.customerPhone,
        items: memo.items,
        subtotal: memo.subtotal,
        discount: memo.discount,
        deliveryCharge: memo.deliveryCharge,
        grandTotal: memo.grandTotal,
        staffName: memo.staffName,
      },
      settings
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `OMAR_FOOD_Memo_${memo.memoNumber}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header & Top Action Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-blue-700 text-xs font-semibold mb-1">
              <Users className="w-4 h-4" />
              স্থায়ী VIP কাস্টমার মেমো ও Google Drive PDF ব্যাকআপ
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
              VIP কাস্টমার মেমো সিস্টেম
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              ফোন নম্বর দিয়ে পুরোনো মেমো খুঁজুন, রিপ্রিন্ট করুন, অফলাইনে সেভ করুন এবং Drive-এ ব্যাকআপ রাখুন।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {perms.canCreateInvoices &&
              (effectiveMode === 'directory' ? (
                <button
                  type="button"
                  onClick={() => {
                    if (selectedCustomer) {
                      setCustPhone(selectedCustomer.phone);
                      setCustName(selectedCustomer.name);
                      setCustAddress(selectedCustomer.address);
                    }
                    setMode('create');
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" />
                  নতুন VIP মেমো তৈরি
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setMode('directory')}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
                >
                  VIP মেমো তালিকায় ফিরুন
                </button>
              ))}

            {perms.canManageDriveBackup && (
              <>
                <button
                  type="button"
                  onClick={() => void pullVipRecordsFromDrive(false)}
                  disabled={isSyncingDrive || !isOnline}
                  className="min-h-[44px] px-4 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-800 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  {isSyncingDrive ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <HardDrive className="w-4 h-4" />
                  )}
                  {driveConnected ? 'Drive থেকে তথ্য আনুন' : 'Google Drive থেকে লোড করুন'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleOpenDriveRecovery(false)}
                  disabled={isSyncingDrive || !isOnline}
                  className="min-h-[44px] px-4 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 text-indigo-800 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Drive থেকে রিকভারি
                </button>

                <button
                  type="button"
                  onClick={() => void (driveConnected ? handleRequestDriveSyncAndBackup() : handleConnectDrive())}
                  disabled={isSyncingDrive || !isOnline}
                  className="min-h-[44px] px-4 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 text-blue-800 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  {isSyncingDrive ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <CloudUpload className="w-4 h-4" />
                  )}
                  {driveConnected
                    ? unbackedDriveCount > 0
                      ? `Drive সিঙ্ক (${toBnDigits(unbackedDriveCount)}টি বাকি)`
                      : 'Drive-এ সিঙ্ক করুন'
                    : 'Drive সংযুক্ত করুন'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Shared Google Drive Folder Share Link Bar */}
        {perms.canManageDriveBackup && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <FolderOpen className="w-4 h-4 text-emerald-700" />
                <span>Google Drive ফোল্ডার শেয়ার লিংক (Auto Save ফোল্ডার)</span>
              </div>
              {verifiedFolderName ? (
                <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  সংযুক্ত ফোল্ডার: &ldquo;{verifiedFolderName}&rdquo; ✓
                </span>
              ) : effectiveFolderLink ? (
                <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                  কাস্টম ফোল্ডার লিংক সেট করা আছে
                </span>
              ) : (
                <span className="text-[11px] text-slate-500">
                  ফাঁকা রাখলে ডিফল্ট &ldquo;OMAR FOOD VIP Memos&rdquo; ফোল্ডারে সেভ হবে
                </span>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="url"
                  value={folderLinkInput}
                  onChange={(e) => {
                    hasEditedFolderRef.current = true;
                    setFolderLinkInput(e.target.value);
                    setVerifiedFolderName(null);
                    setVerifiedFolderId(null);
                  }}
                  placeholder="আপনার Google Drive ফোল্ডারের Share Link পেস্ট করুন (https://drive.google.com/drive/folders/...)"
                  className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-xs font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleSaveAndVerifyFolderLink(false)}
                disabled={isSavingFolderLink}
                className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                {isSavingFolderLink ? 'যাচাই হচ্ছে...' : 'ফোল্ডার সেভ ও যাচাই'}
              </button>
              <button
                type="button"
                onClick={() => void handleSaveAndVerifyFolderLink(true)}
                disabled={isSavingFolderLink || !isOnline}
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 text-xs font-semibold shrink-0 cursor-pointer"
              >
                Drive অ্যাকাউন্ট পরিবর্তন
              </button>
            </div>
          </div>
        )}

        {/* Bluetooth Printer Status + Quick Setup + Auto-Print on Save Bar */}
        {perms.canCreateInvoices && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-bold border ${
                  btStatus.connected
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-white text-slate-600 border-slate-300'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    btStatus.connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                  }`}
                />
                {btStatus.connected
                  ? `Connected · ${btStatus.savedPrinter?.name || 'BT Printer'}`
                  : 'Disconnected'}
              </span>

              {isWebBluetoothSupported() && (
                <button
                  type="button"
                  onClick={() => {
                    void setupWebBluetoothPrinter()
                      .then((info) =>
                        setStatusMsg({
                          type: 'ok',
                          text: `Bluetooth প্রিন্টার "${info.name}" সংযুক্ত হয়েছে।`,
                        })
                      )
                      .catch((err) =>
                        setStatusMsg({
                          type: 'err',
                          text: err instanceof Error ? err.message : 'Bluetooth সংযোগ ব্যর্থ হয়েছে।',
                        })
                      );
                  }}
                  className="min-h-[32px] px-3 rounded-lg border border-blue-300 bg-white hover:bg-blue-50 text-blue-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {btStatus.connected ? (
                    <BluetoothConnected className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Bluetooth className="w-3.5 h-3.5 text-blue-700" />
                  )}
                  Bluetooth Printer Setup
                </button>
              )}
            </div>

            {onToggleAutoPrint && (
              <button
                type="button"
                role="switch"
                aria-checked={autoPrintOnSave}
                onClick={() => onToggleAutoPrint(!autoPrintOnSave)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  autoPrintOnSave
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>Auto-Print on Save: {autoPrintOnSave ? 'ON' : 'OFF'}</span>
                <span
                  className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                    autoPrintOnSave ? 'bg-emerald-800 justify-end' : 'bg-slate-400 justify-start'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full bg-white block" />
                </span>
              </button>
            )}
          </div>
        )}

        {(pendingSyncCount > 0 || statusMsg) && (
          <div className="space-y-2">
            {pendingSyncCount > 0 && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs font-semibold text-amber-800 flex items-center gap-2">
                <Cloud className="w-4 h-4 shrink-0" />
                <span>
                  {toBnDigits(pendingSyncCount)}টি অফলাইন VIP মেমো সিঙ্কের অপেক্ষায় রয়েছে (ইন্টারনেট সংযোগ পেলে স্বয়ংক্রিয়ভাবে সিঙ্ক হবে)।
                </span>
              </div>
            )}
            {statusMsg && (
              <div
                className={`rounded-xl px-4 py-2.5 text-xs font-semibold border space-y-2 ${
                  statusMsg.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : statusMsg.type === 'err'
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : 'bg-blue-50 border-blue-200 text-blue-800'
                }`}
              >
                <div>{statusMsg.text}</div>
                {statusMsg.actionUrl && (
                  <div>
                    <a
                      href={statusMsg.actionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold"
                    >
                      {statusMsg.actionLabel || 'Google Drive API চালু করুন'} ↗
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {effectiveMode === 'create' ? (
        <form onSubmit={handleSaveVipMemo} className="space-y-5">
          {/* Customer Details Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h3 className="text-base font-bold text-slate-900">VIP কাস্টমারের তথ্য</h3>
                {driveLoadedAt && (
                  <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                    Drive সিঙ্কড
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void pullVipRecordsFromDrive(false)}
                  disabled={isSyncingDrive || !isOnline}
                  className="min-h-[32px] px-2.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  Google Drive থেকে আনুন
                </button>
                {custPhone && vipCustomers.some((c) => normalizePhone(c.phone) === normalizePhone(custPhone)) && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <UserCheck className="w-4 h-4" />
                    নিবন্ধিত VIP কাস্টমার
                  </span>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ফোন নম্বর *
                </label>
                <input
                  type="tel"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-blue-600"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  কাস্টমারের নাম *
                </label>
                <input
                  type="text"
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder="যেমন: মো: করিম মিয়া"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ঠিকানা
                </label>
                <input
                  type="text"
                  value={custAddress}
                  onChange={(e) => setCustAddress(e.target.value)}
                  placeholder="যেমন: কালীবাড়ী, ঠাকুরগাঁও"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Memo Item Lines */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 bg-blue-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-blue-900">মেমোর পণ্যসমূহ</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsCustomModalOpen(true)}
                  className="min-h-[36px] px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  কাস্টম পণ্য
                </button>
                <button
                  type="button"
                  onClick={() => setIsScanOpen(true)}
                  className="min-h-[36px] px-3 rounded-lg bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  স্ক্যান
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {rows.map((row, idx) => {
                const hasItem = row.isCustom ? row.customName.trim().length > 0 : row.product !== null;
                const displayName = row.isCustom ? row.customName : row.product?.nameBn || '';
                const lineTotal = hasItem ? Math.max(0, row.unitPrice) * Math.max(0, row.quantity) : 0;

                return (
                  <div
                    key={row.rowId}
                    className="p-4 grid grid-cols-1 md:grid-cols-12 gap-3 md:items-center"
                  >
                    <div className="md:col-span-1 flex items-center justify-between">
                      <span className="w-7 h-7 rounded-lg bg-slate-100 text-xs font-bold font-mono-num flex items-center justify-center">
                        {toBnDigits(idx + 1)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setRows((prev) =>
                            prev.length <= 1
                              ? [createEmptyCalculatorRow()]
                              : prev.filter((r) => r.rowId !== row.rowId)
                          )
                        }
                        className="md:hidden p-1.5 text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="md:col-span-4 flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        {hasItem ? (
                          <div>
                            <div className="font-semibold text-sm text-slate-900 truncate">
                              {displayName}
                            </div>
                            <select
                              value={row.unit}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.rowId === row.rowId ? { ...r, unit: e.target.value } : r
                                  )
                                )
                              }
                              className="mt-1 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-[11px] font-semibold"
                            >
                              {PRODUCT_UNITS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                              {!PRODUCT_UNITS.includes(row.unit as (typeof PRODUCT_UNITS)[number]) && (
                                <option value={row.unit}>{row.unit}</option>
                              )}
                            </select>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">পণ্য বাছুন বা কাস্টম যোগ করুন</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveRowId(row.rowId)}
                        className="min-h-[36px] px-3 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        {hasItem ? 'পরিবর্তন' : 'পণ্য বাছুন'}
                      </button>
                    </div>

                    <div className="md:col-span-2 flex items-center justify-between md:justify-end gap-2">
                      <span className="md:hidden text-xs text-slate-500">দর:</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={!hasItem}
                        value={hasItem ? row.unitPrice : ''}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          setRows((prev) =>
                            prev.map((r) => (r.rowId === row.rowId ? { ...r, unitPrice: v } : r))
                          );
                        }}
                        className="w-24 min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-right text-sm font-bold font-mono-num"
                      />
                    </div>

                    <div className="md:col-span-2 flex items-center justify-between md:justify-center gap-1">
                      <span className="md:hidden text-xs text-slate-500">পরিমাণ:</span>
                      <div className="inline-flex items-center rounded-lg border border-slate-300 overflow-hidden">
                        <button
                          type="button"
                          disabled={!hasItem}
                          onClick={() =>
                            setRows((prev) =>
                              prev.map((r) =>
                                r.rowId === row.rowId
                                  ? { ...r, quantity: Math.max(0.1, Number((r.quantity - 1).toFixed(3))) }
                                  : r
                              )
                            )
                          }
                          className="w-8 h-9 flex items-center justify-center hover:bg-slate-100"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          disabled={!hasItem}
                          value={row.quantity === 0 ? '' : row.quantity}
                          onChange={(e) => {
                            const v = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0);
                            setRows((prev) =>
                              prev.map((r) => (r.rowId === row.rowId ? { ...r, quantity: v } : r))
                            );
                          }}
                          className="w-12 text-center text-sm font-bold font-mono-num"
                        />
                        <button
                          type="button"
                          disabled={!hasItem}
                          onClick={() =>
                            setRows((prev) =>
                              prev.map((r) =>
                                r.rowId === row.rowId
                                  ? { ...r, quantity: Number((r.quantity + 1).toFixed(3)) }
                                  : r
                              )
                            )
                          }
                          className="w-8 h-9 flex items-center justify-center hover:bg-slate-100"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="md:col-span-2 flex items-center justify-between md:justify-end">
                      <span className="md:hidden text-xs text-slate-500">মোট:</span>
                      <span className="font-mono-num font-bold text-sm text-blue-700">
                        {formatBDT(lineTotal)}
                      </span>
                    </div>

                    <div className="hidden md:flex md:col-span-1 justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          setRows((prev) =>
                            prev.length <= 1
                              ? [createEmptyCalculatorRow()]
                              : prev.filter((r) => r.rowId !== row.rowId)
                          )
                        }
                        className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setRows((prev) => [...prev, createEmptyCalculatorRow()])}
                className="min-h-[38px] px-4 rounded-xl border border-blue-300 bg-white text-blue-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                আরও সারি যোগ করুন
              </button>
            </div>
          </div>

          {/* Totals + Save */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-2 gap-5 items-end">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ছাড় (৳)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  placeholder="০"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ডেলিভারি চার্জ (৳)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={deliveryInput}
                  onChange={(e) => setDeliveryInput(e.target.value)}
                  placeholder="০"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono-num"
                />
              </div>
            </div>

            <div className="bg-blue-50/70 rounded-2xl border border-blue-200 p-4 space-y-2">
              <div className="flex justify-between text-xs text-slate-700">
                <span>মোট উপমোট</span>
                <span className="font-mono-num font-semibold">{formatBDT(subtotal)}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-blue-900 pt-1 border-t border-blue-200">
                <span>সর্বমোট (Grand Total)</span>
                <span className="font-mono-num text-xl text-blue-700">{formatBDT(grandTotal)}</span>
              </div>
              <button
                type="submit"
                disabled={isSaving || activeRows.length === 0}
                className="w-full min-h-[46px] rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {isSaving ? 'সংরক্ষণ হচ্ছে...' : 'VIP মেমো স্থায়ীভাবে সেভ ও প্রিন্ট করুন'}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Phone Search & VIP Customer Directory */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-100 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={phoneSearch}
                  onChange={(e) => {
                    setPhoneSearch(e.target.value);
                    setSelectedCustomerId(null);
                  }}
                  placeholder="ফোন নম্বর বা নাম দিয়ে VIP কাস্টমার খুঁজুন..."
                  className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>মোট VIP কাস্টমার: {toBnDigits(matchedCustomers.length)}জন</span>
                {selectedCustomer && (
                  <button
                    type="button"
                    onClick={() => setSelectedCustomerId(null)}
                    className="text-blue-700 font-semibold hover:underline cursor-pointer"
                  >
                    সব কাস্টমারের মেমো দেখুন
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
              {matchedCustomers.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  কোনো VIP কাস্টমার পাওয়া যায়নি।
                </div>
              ) : (
                matchedCustomers.map((c) => {
                  const isSelected = selectedCustomerId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCustomerId(c.id)}
                      className={`w-full px-4 py-3.5 text-left transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                        isSelected ? 'bg-blue-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900 truncate">{c.name}</div>
                        <div className="text-xs text-slate-600 font-mono-num flex items-center gap-1 mt-0.5">
                          <Phone className="w-3 h-3 text-blue-700" />
                          {c.phone}
                        </div>
                        {c.address && (
                          <div className="text-[11px] text-slate-400 truncate">{c.address}</div>
                        )}
                      </div>
                      <span className="text-xs font-bold text-blue-700 font-mono-num shrink-0">
                        {toBnDigits(
                          vipMemos.filter(
                            (m) =>
                              m.customerId === c.id ||
                              normalizePhone(m.customerPhone) === normalizePhone(c.phone)
                          ).length || c.totalMemos
                        )}{' '}
                        মেমো
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Memo List for Selected Customer or Search */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {selectedCustomer
                    ? `${selectedCustomer.name} (${selectedCustomer.phone})-এর মেমো`
                    : 'সাম্প্রতিক VIP মেমোর তালিকা'}
                </h3>
                <p className="text-xs text-slate-500">
                  মোট {toBnDigits(customerMemos.length)}টি মেমো
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {perms.canManageDriveBackup && (
                  <button
                    type="button"
                    onClick={() => void handleOpenDriveRecovery(false)}
                    disabled={!isOnline}
                    className="min-h-[36px] px-3 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 text-indigo-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Drive রিকভারি ও প্রিন্ট
                  </button>
                )}
                {perms.canCreateInvoices && selectedCustomer && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustPhone(selectedCustomer.phone);
                      setCustName(selectedCustomer.name);
                      setCustAddress(selectedCustomer.address);
                      setMode('create');
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    নতুন মেমো
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
              {customerMemos.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  কোনো VIP মেমো পাওয়া যায়নি।
                </div>
              ) : (
                customerMemos.map((memo) => (
                  <div key={memo.id} className="p-4 sm:px-5 space-y-2.5 hover:bg-slate-50/70">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-slate-900">
                            {memo.customerName}
                          </span>
                          <span className="text-xs font-mono-num text-blue-700 font-semibold">
                            {memo.customerPhone}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 font-mono-num">
                          মেমো: {toBnDigits(memo.memoNumber)} · সময়:{' '}
                          {formatMemoDateTimeBn(memo.lastPrintedAt || memo.memoDateIso)} · পণ্য:{' '}
                          {toBnDigits(memo.items.length)}টি
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-base font-bold text-blue-700 font-mono-num">
                          {formatBDT(memo.grandTotal)}
                        </div>
                        <div className="text-[11px] mt-0.5">
                          {memo.pendingSync ? (
                            <span className="text-amber-700 font-semibold">লোকাল (অফলাইন সেভ)</span>
                          ) : memo.driveFileId ? (
                            <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Drive ব্যাকআপ সম্পন্ন
                            </span>
                          ) : (
                            <span className="text-slate-500">ক্লাউডে সিঙ্কড</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setPreviewMemo(memo)}
                        className="min-h-[34px] px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        প্রিভিউ / রিপ্রিন্ট
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadMemoPdf(memo)}
                        className="min-h-[34px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        PDF ডাউনলোড
                      </button>
                      {perms.canManageDriveBackup && !memo.driveFileId && (
                        <button
                          type="button"
                          onClick={() => void handleBackupSingleMemo(memo)}
                          disabled={isSyncingDrive || !isOnline}
                          className="min-h-[34px] px-3 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <CloudUpload className="w-3.5 h-3.5" />
                          Drive-এ সেভ
                        </button>
                      )}
                      {perms.canDeleteInvoices && (isOnline || memo.pendingSync) && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteMemo(memo)}
                          className="min-h-[34px] px-2.5 rounded-lg text-red-600 hover:bg-red-50 text-xs inline-flex items-center cursor-pointer ml-auto"
                          title="মেমো সরান / মুছুন"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <ProductSelectModal
        isOpen={activeRowId !== null}
        products={products}
        categories={categories}
        settings={settings}
        onClose={() => setActiveRowId(null)}
        onSelect={handleSelectProductForRow}
        onSelectCustomProduct={() => setIsCustomModalOpen(true)}
      />

      <CustomProductModal
        isOpen={isCustomModalOpen}
        categories={categories}
        canSaveToDatabase={perms.canAddProducts}
        canViewProfit={perms.canViewProfit}
        isOnline={isOnline}
        actor={actor}
        onClose={() => setIsCustomModalOpen(false)}
        onAddToInvoice={handleAddCustomProduct}
        onSavedToDb={(msg) => setStatusMsg({ type: 'ok', text: msg })}
        onQueueOfflineProduct={onQueueOfflineProduct}
      />

      <BarcodeScannerModal
        isOpen={isScanOpen}
        title="VIP মেমোতে যোগ করতে স্ক্যান করুন"
        settings={settings}
        onClose={() => setIsScanOpen(false)}
        onScan={handleScanToVipMemo}
      />

      <PrintInvoiceModal
        isOpen={previewMemo !== null}
        vipMemo={previewMemo}
        settings={settings}
        staffName={actor.name}
        autoPrintOnSave={autoPrintOnSave}
        onToggleAutoPrint={onToggleAutoPrint}
        onPrinted={(printedAtIso) => {
          if (previewMemo) {
            void handleMemoPrinted(previewMemo, printedAtIso);
          }
        }}
        onClose={() => setPreviewMemo(null)}
      />

      {/* Offscreen 80mm high-contrast monochrome receipt container for silent Auto-Print on Save */}
      {autoPrintMemo && (
        <div
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 pointer-events-none select-none bg-white"
        >
          <MemoPreviewSheet
            ref={autoPrintCaptureRef}
            memoData={{
              memoNumber: autoPrintMemo.memoNumber,
              dateIso: autoPrintMemo.memoDateIso,
              printedAtIso: autoPrintMemo.lastPrintedAt || autoPrintMemo.memoDateIso,
              customerName: autoPrintMemo.customerName,
              customerAddress: autoPrintMemo.customerAddress,
              customerPhone: autoPrintMemo.customerPhone,
              items: autoPrintMemo.items,
              subtotal: autoPrintMemo.subtotal,
              discount: autoPrintMemo.discount,
              deliveryCharge: autoPrintMemo.deliveryCharge,
              grandTotal: autoPrintMemo.grandTotal,
              staffName: autoPrintMemo.staffName,
            }}
            settings={settings}
            layoutMode="thermal"
            paperWidth={cfg.paperSize}
            highContrastBw
          />
        </div>
      )}

      {/* Explicit User Confirmation Modal before updating existing Google Drive VIP Database */}
      {pendingDriveSyncAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 modal-backdrop-fast flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white sm:rounded-2xl rounded-t-3xl border border-slate-200 shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4 modal-sheet-fast">
            <h3 className="text-lg font-bold text-slate-900">{pendingDriveSyncAction.title}</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              {pendingDriveSyncAction.description}
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingDriveSyncAction(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 cursor-pointer active:scale-[0.98] transition-transform"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = pendingDriveSyncAction.onConfirm;
                  setPendingDriveSyncAction(null);
                  void action();
                }}
                className="min-h-[44px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer active:scale-[0.98] transition-transform"
              >
                হ্যাঁ, আপডেট ও সিঙ্ক করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Remove Memo from App List (preserving Google Drive backup) */}
      {confirmDeleteMemo && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 modal-backdrop-fast flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white sm:rounded-2xl rounded-t-3xl border border-slate-200 shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4 modal-sheet-fast">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  মেমো তালিকা থেকে সরাতে চান?
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono-num">
                  {confirmDeleteMemo.customerName} · {toBnDigits(confirmDeleteMemo.memoNumber)}
                </p>
              </div>
            </div>

            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs border leading-relaxed ${
                confirmDeleteMemo.driveFileId
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {confirmDeleteMemo.driveFileId
                ? 'এই মেমোটি Google Drive-এ ব্যাকআপ রয়েছে। অ্যাপ তালিকা থেকে সরানোর পরও যেকোনো সময় "Drive থেকে রিকভারি" দিয়ে ফিরিয়ে এনে সরাসরি প্রিন্ট করতে পারবেন।'
                : 'সতর্কতা: এই মেমোটি এখনও Google Drive-এ ব্যাকআপ করা হয়নি। ব্যাকআপ ছাড়া মুছলে পরে Drive থেকে ফিরিয়ে আনা যাবে না।'}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isDeletingMemo}
                onClick={() => setConfirmDeleteMemo(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer active:scale-[0.98] transition-transform"
              >
                বাতিল
              </button>
              {!confirmDeleteMemo.driveFileId && isOnline && (
                <button
                  type="button"
                  disabled={isDeletingMemo}
                  onClick={() => void handleConfirmDeleteMemo(true)}
                  className="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] transition-transform"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  {isDeletingMemo ? 'প্রসেসিং...' : 'আগে Drive-এ সেভ করে মুছুন'}
                </button>
              )}
              <button
                type="button"
                disabled={isDeletingMemo}
                onClick={() => void handleConfirmDeleteMemo(false)}
                className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer active:scale-[0.98] transition-transform"
              >
                {isDeletingMemo ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, তালিকা থেকে মুছুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Google Drive Recovery & Direct Thermal/Browser Print Modal (No PDF Download Needed) */}
      {isRecoveryOpen && (
        <div className="fixed inset-0 z-40 bg-slate-900/55 modal-backdrop-fast flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white sm:rounded-2xl rounded-t-3xl border border-slate-200 shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden modal-sheet-fast">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-indigo-50/60">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-indigo-700 text-white flex items-center justify-center shrink-0">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                    Google Drive মেমো রিকভারি ও সরাসরি প্রিন্ট
                  </h3>
                  <p className="text-xs text-slate-600 truncate">
                    {recoveryData
                      ? `ফোল্ডার: "${recoveryData.folderName}" — PDF ডাউনলোড ছাড়াই সরাসরি প্রিন্ট বা অ্যাপে রিকভার করুন`
                      : 'Google Drive ফোল্ডার থেকে ব্যাকআপ মেমো খোঁজা হচ্ছে...'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRecoveryOpen(false)}
                className="min-w-[38px] min-h-[38px] rounded-xl text-slate-500 hover:bg-slate-200/70 flex items-center justify-center cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1">
              {recoveryError && (
                <div className="rounded-xl px-4 py-3 text-xs font-semibold border bg-red-50 border-red-200 text-red-700 space-y-2">
                  <div>{recoveryError.text}</div>
                  {recoveryError.actionUrl && (
                    <div>
                      <a
                        href={recoveryError.actionUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold"
                      >
                        {recoveryError.actionLabel || 'Google Drive API চালু করুন'} ↗
                      </a>
                    </div>
                  )}
                </div>
              )}

              {isLoadingRecovery ? (
                <div className="py-12 text-center space-y-2 text-sm text-slate-600">
                  <RefreshCw className="w-7 h-7 animate-spin text-indigo-700 mx-auto" />
                  <div>Google Drive ফোল্ডার স্ক্যান করা হচ্ছে...</div>
                </div>
              ) : recoveryData ? (
                (() => {
                  const localMemoIds = new Set(vipMemos.map((m) => m.id));
                  const missingCount = recoveryData.entries.filter(
                    (e) => e.memo && !localMemoIds.has(e.memo.id)
                  ).length;
                  const q = recoverySearch.trim().toLowerCase();
                  const visibleEntries = recoveryData.entries.filter((e) => {
                    const isMissing = e.memo ? !localMemoIds.has(e.memo.id) : true;
                    if (recoveryFilter === 'missing' && !isMissing) return false;
                    if (!q) return true;
                    const haystack = [
                      e.memo?.customerName,
                      e.memo?.customerPhone,
                      e.memo?.memoNumber,
                      e.fileName,
                      e.parsedMemoNumber,
                      e.parsedPhone,
                    ]
                      .filter(Boolean)
                      .join(' ')
                      .toLowerCase();
                    return haystack.includes(q);
                  });

                  return (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setRecoveryFilter('missing')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                              recoveryFilter === 'missing'
                                ? 'bg-indigo-700 text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            মুছে ফেলা / অ্যাপে নেই ({toBnDigits(missingCount)})
                          </button>
                          <button
                            type="button"
                            onClick={() => setRecoveryFilter('all')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                              recoveryFilter === 'all'
                                ? 'bg-indigo-700 text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            সব ব্যাকআপ ({toBnDigits(recoveryData.entries.length)})
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {missingCount > 0 && (
                            <button
                              type="button"
                              disabled={restoringKey !== null}
                              onClick={() => void handleRestoreAllMissingFromDrive()}
                              className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              {restoringKey === 'ALL'
                                ? 'রিকভার হচ্ছে...'
                                : `সবগুলো রিকভার করুন (${toBnDigits(missingCount)})`}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleOpenDriveRecovery(false)}
                            className="min-h-[34px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            রিফ্রেশ
                          </button>
                        </div>
                      </div>

                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={recoverySearch}
                          onChange={(e) => setRecoverySearch(e.target.value)}
                          placeholder="ফোন নম্বর, কাস্টমারের নাম বা মেমো নম্বর লিখে খুঁজুন..."
                          className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-600"
                        />
                      </div>

                      {visibleEntries.length === 0 ? (
                        <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
                          {recoveryFilter === 'missing'
                            ? 'Drive-এ থাকা সব মেমো ইতিমধ্যে অ্যাপ তালিকায় রয়েছে। সব ব্যাকআপ দেখতে "সব ব্যাকআপ" ট্যাবে চাপুন।'
                            : 'এই Google Drive ফোল্ডারে এখনও কোনো মেমো ব্যাকআপ পাওয়া যায়নি।'}
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                          {visibleEntries.map((entry) => {
                            const memo = entry.memo;
                            const isInApp = memo ? localMemoIds.has(memo.id) : false;
                            return (
                              <div
                                key={entry.key}
                                className="p-3.5 sm:p-4 bg-white hover:bg-slate-50/70 space-y-2"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-bold text-sm text-slate-900">
                                        {memo ? memo.customerName : entry.fileName}
                                      </span>
                                      {(memo?.customerPhone || entry.parsedPhone) && (
                                        <span className="text-xs font-mono-num font-semibold text-blue-700">
                                          {memo?.customerPhone || entry.parsedPhone}
                                        </span>
                                      )}
                                      {memo ? (
                                        isInApp ? (
                                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                            অ্যাপে আছে ✓
                                          </span>
                                        ) : (
                                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                            মুছে ফেলা · রিকভারযোগ্য
                                          </span>
                                        )
                                      ) : (
                                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">
                                          পুরোনো Drive PDF
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-slate-500 mt-0.5 font-mono-num">
                                      {memo
                                        ? `মেমো: ${toBnDigits(memo.memoNumber)} · সময়: ${formatMemoDateTimeBn(
                                            memo.lastPrintedAt || memo.memoDateIso
                                          )} · পণ্য: ${toBnDigits(memo.items.length)}টি`
                                        : `ফাইল: ${entry.fileName}`}
                                    </div>
                                  </div>
                                  {memo && (
                                    <div className="text-base font-bold text-blue-700 font-mono-num">
                                      {formatBDT(memo.grandTotal)}
                                    </div>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  {memo ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => setPreviewMemo(memo)}
                                        className="min-h-[34px] px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                      >
                                        <Printer className="w-3.5 h-3.5" />
                                        সরাসরি প্রিন্ট / প্রিভিউ
                                      </button>
                                      {!isInApp && (
                                        <button
                                          type="button"
                                          disabled={restoringKey !== null}
                                          onClick={() => void handleRestoreEntryFromDrive(entry)}
                                          className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                        >
                                          <RotateCcw className="w-3.5 h-3.5" />
                                          {restoringKey === entry.key
                                            ? 'রিকভার হচ্ছে...'
                                            : 'অ্যাপে রিকভার করুন'}
                                        </button>
                                      )}
                                    </>
                                  ) : (
                                    entry.webViewLink && (
                                      <a
                                        href={entry.webViewLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="min-h-[34px] px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                                      >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                        Drive থেকে PDF প্রিন্ট / দেখুন
                                      </a>
                                    )
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
