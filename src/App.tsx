import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  BookmarkCheck,
  Calculator,
  Cloud,
  FolderTree,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  CategoriesManager,
  PriceHistoryView,
  SettingsView,
  StaffManager,
} from './components/AdminSections';
import { OmorFoodMark, SplashLoadingScreen } from './components/BrandLogo';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  InvoiceCalculatorView,
  type InvoiceDraftTransfer,
} from './components/InvoiceCalculatorView';
import { LoginScreen } from './components/LoginScreen';
import { ProductsView } from './components/ProductsView';
import { VipMemosView } from './components/VipMemosView';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  OWNER_ADMIN_EMAIL,
  signInWithGoogleDevice,
  STORE_ACCESS_EMAIL,
  testConnection,
} from './lib/firebase';
import { refreshSavedPrinterStatus } from './lib/bluetoothPrinter';
import { backupVipMemoPdfToDrive, isDriveConnectedInMemory } from './lib/googleDrive';
import {
  ADMIN_INACTIVITY_TIMEOUT_MS,
  MASTER_OWNER_DISPLAY_NAME,
  MASTER_OWNER_SESSION_ID,
} from './lib/ownerAuth';
import { getRoleLabel, getRolePermissions } from './lib/permissions';
import {
  applyPendingProducts,
  applyPendingStaff,
  clearLocalStaffSession,
  clearOfflineAuthSnapshot,
  loadLocalStaffSession,
  loadOfflineSnapshot,
  removePendingOfflineBarcode,
  removePendingProductMutation,
  removePendingStaffMutation,
  replaceVipCustomersCache,
  replaceVipMemosCache,
  saveLocalStaffSession,
  saveOfflineKey,
  savePendingOfflineBarcode,
  savePendingProductMutation,
  savePendingStaffMutation,
  savePersistedStaffSession,
  saveVipMemoOffline,
  type CachedDeviceAuth,
  type OfflineProductInput,
  type PendingOfflineBarcode,
  type PendingProductMutation,
  type PendingStaffMutation,
} from './lib/offlineDb';
import {
  createProduct,
  createStaffProfile,
  deleteStaffProfile,
  generateProductId,
  isTransientNetworkError,
  saveOwnerCredentialsToFirestore,
  syncVipMemoToFirestore,
  updateProduct,
  updateStaffProfile,
  updateVipMemoDriveMetadata,
} from './services/storeService';
import {
  normalizeStaffRole,
  resolveStoreSettings,
  type AppActorRole,
  type AppView,
  type AuthorizedEmail,
  type Category,
  type OwnerCredentialsRecord,
  type PriceHistoryEntry,
  type Product,
  type StaffProfile,
  type StoreSettings,
  type VipCustomer,
  type VipMemo,
} from './types/store';

function StoreApplication() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);

  const [authDoc, setAuthDoc] = useState<AuthorizedEmail | null>(null);
  const [authDocChecked, setAuthDocChecked] = useState(false);

  // Dual-Mode Authentication State:
  // 1) Staff Session -> Persisted in localStorage so staff stay logged in until manual Logout.
  // 2) Administration (Owner) Session -> Strictly ephemeral React state ONLY (never localStorage/sessionStorage).
  const [staffSession, setStaffSession] = useState<StaffProfile | null>(null);
  const [isOwnerSession, setIsOwnerSession] = useState<boolean>(false);
  const [customOwnerAuth, setCustomOwnerAuth] = useState<OwnerCredentialsRecord | null>(null);
  const [lockNotice, setLockNotice] = useState<string>('');
  const lastAdminActivityRef = useRef<number>(Date.now());

  // Central Firestore + Offline State
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryEntry[]>([]);
  const [authorizedEmails, setAuthorizedEmails] = useState<AuthorizedEmail[]>([]);
  const [storeSettings, setStoreSettings] = useState<StoreSettings | null>(null);
  const [settingsExists, setSettingsExists] = useState(false);
  const [vipCustomers, setVipCustomers] = useState<VipCustomer[]>([]);
  const [vipMemos, setVipMemos] = useState<VipMemo[]>([]);

  const isOnline = useOnlineStatus();
  const [offlineHydrated, setOfflineHydrated] = useState(false);
  const [cachedAuth, setCachedAuth] = useState<CachedDeviceAuth | null>(null);
  const [pendingBarcodes, setPendingBarcodes] = useState<PendingOfflineBarcode[]>([]);
  const [pendingProductMutations, setPendingProductMutations] = useState<PendingProductMutation[]>([]);
  const pendingProductMutationsRef = useRef<PendingProductMutation[]>([]);
  const serverProductsRef = useRef<Product[]>([]);
  const syncingProductsRef = useRef(false);

  const [pendingStaffMutations, setPendingStaffMutations] = useState<PendingStaffMutation[]>([]);
  const pendingStaffMutationsRef = useRef<PendingStaffMutation[]>([]);
  const serverStaffRef = useRef<StaffProfile[]>([]);
  const syncingStaffRef = useRef(false);

  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [openScannerOnProducts, setOpenScannerOnProducts] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingVipDraft, setPendingVipDraft] = useState<InvoiceDraftTransfer | null>(null);
  const [localDriveFolderLink, setLocalDriveFolderLink] = useState('');
  const [autoPrintOnSave, setAutoPrintOnSave] = useState(false);
  const [isConnectingCloud, setIsConnectingCloud] = useState(false);

  // Instant boot from offline snapshot + restore persisted Staff session ONLY (Owner never restored)
  useEffect(() => {
    let active = true;
    loadOfflineSnapshot().then((snap) => {
      if (!active) return;
      pendingProductMutationsRef.current = snap.pendingProductMutations;
      setPendingProductMutations(snap.pendingProductMutations);
      serverProductsRef.current = snap.products;

      pendingStaffMutationsRef.current = snap.pendingStaffMutations;
      setPendingStaffMutations(snap.pendingStaffMutations);
      serverStaffRef.current = snap.staff;
      setStaffList(applyPendingStaff(snap.staff, snap.pendingStaffMutations));

      if (snap.ownerAuth) {
        setCustomOwnerAuth(snap.ownerAuth);
      }

      if (snap.deviceAuth?.isAuthorized) {
        setCachedAuth(snap.deviceAuth);
        setCategories(snap.categories);
        setProducts(applyPendingProducts(snap.products, snap.pendingProductMutations));
        setPriceHistory(snap.priceHistory);
        setVipCustomers(snap.vipCustomers);
        setVipMemos(snap.vipMemos);
        if (snap.settings) {
          setStoreSettings(snap.settings.data);
          setSettingsExists(snap.settings.exists);
        }
      }

      // Restore staff session from localStorage (persists across reopen until manual Logout)
      const savedStaff = loadLocalStaffSession();
      if (savedStaff) {
        setStaffSession(savedStaff);
      }
      // Wipe any legacy IndexedDB PIN session so PIN lock never resurfaces
      void savePersistedStaffSession(null);

      setStaffLoading(false);
      setPendingBarcodes(snap.pendingBarcodes);
      if (snap.driveFolderLink) {
        setLocalDriveFolderLink(snap.driveFolderLink);
      }
      setAutoPrintOnSave(Boolean(snap.autoPrintOnSave));
      void refreshSavedPrinterStatus(snap.savedPrinter);
      setOfflineHydrated(true);
    });

    if (Capacitor.isNativePlatform()) {
      StatusBar.setBackgroundColor({ color: '#1D4ED8' }).catch(() => {});
      StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      SplashScreen.hide().catch(() => {});
    }

    const handleReconnect = () => {
      void testConnection();
    };
    window.addEventListener('online', handleReconnect);
    if (navigator.onLine) {
      void testConnection();
    }

    return () => {
      active = false;
      window.removeEventListener('online', handleReconnect);
    };
  }, []);

  // Firebase Auth listener (NEVER logs out staffSession on offline/background)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setAuthDoc(null);
        setAuthDocChecked(true);
      }
    });
    return () => unsub();
  }, []);

  // STRICT SECURITY RULE: Auto-logout Administration (Owner) after 5 minutes of inactivity
  useEffect(() => {
    if (!isOwnerSession) return;

    lastAdminActivityRef.current = Date.now();
    const touchActivity = () => {
      lastAdminActivityRef.current = Date.now();
    };

    window.addEventListener('pointerdown', touchActivity, { passive: true });
    window.addEventListener('keydown', touchActivity, { passive: true });
    window.addEventListener('touchstart', touchActivity, { passive: true });
    window.addEventListener('scroll', touchActivity, { passive: true });

    const interval = setInterval(() => {
      if (Date.now() - lastAdminActivityRef.current >= ADMIN_INACTIVITY_TIMEOUT_MS) {
        setIsOwnerSession(false);
        setMobileMenuOpen(false);
        setLockNotice(
          'নিরাপত্তার স্বার্থে ৫ মিনিট নিষ্ক্রিয় থাকায় Administration অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে লগআউট হয়েছে।'
        );
      }
    }, 15000);

    return () => {
      window.removeEventListener('pointerdown', touchActivity);
      window.removeEventListener('keydown', touchActivity);
      window.removeEventListener('touchstart', touchActivity);
      window.removeEventListener('scroll', touchActivity);
      clearInterval(interval);
    };
  }, [isOwnerSession]);

  const userEmail = (firebaseUser?.email || '').trim().toLowerCase();
  const isStorePasscodeAccount = Boolean(firebaseUser && userEmail === STORE_ACCESS_EMAIL);
  const isOwnerEmail = Boolean(
    firebaseUser?.emailVerified && userEmail === OWNER_ADMIN_EMAIL
  );

  useEffect(() => {
    if (!firebaseUser || !userEmail) {
      setAuthDoc(null);
      setAuthDocChecked(true);
      return;
    }

    if (isOwnerEmail || isStorePasscodeAccount) {
      setAuthDocChecked(true);
      return;
    }

    if (!firebaseUser.emailVerified) {
      setAuthDoc(null);
      setAuthDocChecked(true);
      return;
    }

    setAuthDocChecked(false);
    const unsub = onSnapshot(
      doc(db, 'authorizedEmails', userEmail),
      (snap) => {
        if (snap.exists()) {
          setAuthDoc({ id: snap.id, ...(snap.data() as Omit<AuthorizedEmail, 'id'>) });
        } else {
          setAuthDoc(null);
        }
        setAuthDocChecked(true);
      },
      (error) => {
        setAuthDoc(null);
        setAuthDocChecked(true);
        handleFirestoreError(error, OperationType.GET, `authorizedEmails/${userEmail}`);
      }
    );

    return () => unsub();
  }, [firebaseUser, userEmail, isOwnerEmail, isStorePasscodeAccount]);

  const isAuthorizedDevice = Boolean(
    firebaseUser &&
      (isStorePasscodeAccount ||
        (firebaseUser.emailVerified &&
          (isOwnerEmail || (authDoc !== null && authDoc.isActive))))
  );

  const isDeviceAdmin = Boolean(
    firebaseUser &&
      (isStorePasscodeAccount ||
        (firebaseUser.emailVerified &&
          (isOwnerEmail || (authDoc !== null && authDoc.isActive && authDoc.role === 'admin'))))
  );

  const hasOfflineDeviceCache = Boolean(
    cachedAuth?.isAuthorized &&
      (!firebaseUser || (!isOnline && cachedAuth.email === userEmail))
  );

  useEffect(() => {
    if (isAuthorizedDevice && userEmail) {
      setCachedAuth((prev) => {
        const nextAuth: CachedDeviceAuth = {
          email: userEmail,
          isAuthorized: true,
          isDeviceAdmin,
          savedAt: Date.now(),
          storePassSalt: prev?.storePassSalt,
          storePassHash: prev?.storePassHash,
        };
        void saveOfflineKey('deviceAuth', nextAuth);
        return nextAuth;
      });
    }
  }, [isAuthorizedDevice, isDeviceAdmin, userEmail]);

  // Firestore real-time listeners (Catalog, Staff, Settings, VIP Customers & Memos)
  useEffect(() => {
    if (!isAuthorizedDevice) {
      if (!hasOfflineDeviceCache) {
        setStaffLoading(false);
      }
      return;
    }

    const isOfflineError = (err: unknown) => {
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      return !navigator.onLine || msg.includes('offline') || msg.includes('unavailable');
    };

    if (!hasOfflineDeviceCache) {
      setStaffLoading(true);
    }

    const unsubStaff = onSnapshot(
      collection(db, 'staff'),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<StaffProfile, 'id'>),
        }));
        serverStaffRef.current = list;
        const mergedStaff = applyPendingStaff(list, pendingStaffMutationsRef.current);
        setStaffList(mergedStaff);
        setStaffLoading(false);
        void saveOfflineKey('staff', mergedStaff);

        setStaffSession((prev) => {
          if (!prev) return null;
          const updated = mergedStaff.find((s) => s.id === prev.id);
          if (!updated || !updated.isActive) {
            setLockNotice('আপনার স্টাফ অ্যাকাউন্টটি অ্যাডমিন কর্তৃক বন্ধ বা সরানো হয়েছে।');
            clearLocalStaffSession();
            return null;
          }
          saveLocalStaffSession(updated);
          return updated;
        });
      },
      (error) => {
        setStaffLoading(false);
        if (!isOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'staff');
        }
      }
    );

    const unsubCategories = onSnapshot(
      query(collection(db, 'categories'), orderBy('sortOrder', 'asc')),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Category, 'id'>),
        }));
        setCategories(list);
        void saveOfflineKey('categories', list);
      },
      (error) => {
        if (!isOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'categories');
        }
      }
    );

    const unsubProducts = onSnapshot(
      query(collection(db, 'products'), orderBy('nameBn', 'asc')),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Product, 'id'>),
        }));
        serverProductsRef.current = list;
        const merged = applyPendingProducts(list, pendingProductMutationsRef.current);
        setProducts(merged);
        void saveOfflineKey('products', merged);
        void saveOfflineKey('lastSyncAt', Date.now());
      },
      (error) => {
        if (!isOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'products');
        }
      }
    );

    const unsubHistory = onSnapshot(
      query(collection(db, 'priceHistory'), orderBy('createdAt', 'desc'), limit(150)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PriceHistoryEntry, 'id'>),
        }));
        setPriceHistory(list);
        void saveOfflineKey('priceHistory', list);
      },
      (error) => {
        if (!isOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'priceHistory');
        }
      }
    );

    const unsubSettings = onSnapshot(
      doc(db, 'storeSettings', 'config'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as StoreSettings;
          setStoreSettings(data);
          setSettingsExists(true);
          void saveOfflineKey('settings', { data, exists: true });
        } else {
          setStoreSettings(null);
          setSettingsExists(false);
          void saveOfflineKey('settings', { data: null, exists: false });
        }
      },
      (error) => {
        if (!isOfflineError(error)) {
          handleFirestoreError(error, OperationType.GET, 'storeSettings/config');
        }
      }
    );

    const unsubVipCustomers = onSnapshot(
      collection(db, 'vipCustomers'),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<VipCustomer, 'id'>),
        }));
        setVipCustomers(list);
        void replaceVipCustomersCache(list);
      },
      (error) => {
        if (!isOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'vipCustomers');
        }
      }
    );

    const unsubVipMemos = onSnapshot(
      query(collection(db, 'vipMemos'), orderBy('memoDateIso', 'desc'), limit(400)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<VipMemo, 'id'>),
        }));
        void replaceVipMemosCache(list).then((merged) => {
          setVipMemos(merged);
        });
      },
      (error) => {
        if (!isOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'vipMemos');
        }
      }
    );

    return () => {
      unsubStaff();
      unsubCategories();
      unsubProducts();
      unsubHistory();
      unsubSettings();
      unsubVipCustomers();
      unsubVipMemos();
    };
  }, [isAuthorizedDevice, hasOfflineDeviceCache]);

  // Automatic Background Sync for Offline-created VIP Memos & Google Drive PDF backup when online
  useEffect(() => {
    if (!isOnline || !isAuthorizedDevice || vipMemos.length === 0) return;
    const pendingMemos = vipMemos.filter((m) => m.pendingSync);
    if (pendingMemos.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const memo of pendingMemos) {
        if (cancelled) break;
        try {
          await syncVipMemoToFirestore(memo);
          let updated: VipMemo = { ...memo, pendingSync: false };
          if (isDriveConnectedInMemory() && !updated.driveFileId) {
            try {
              const effectiveFolder =
                storeSettings?.driveFolderLink?.trim() || localDriveFolderLink.trim();
              const driveInfo = await backupVipMemoPdfToDrive(
                updated,
                storeSettings,
                false,
                effectiveFolder
              );
              await updateVipMemoDriveMetadata(updated.id, driveInfo);
              updated = { ...updated, ...driveInfo };
            } catch {
              // Drive upload can be retried later without blocking Firestore sync
            }
          }
          await saveVipMemoOffline(updated);
          if (!cancelled) {
            setVipMemos((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
          }
        } catch {
          // retry next online cycle
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOnline, isAuthorizedDevice, vipMemos, storeSettings, localDriveFolderLink]);

  const syncPendingProductsQueue = async (forceRetryErrors = false) => {
    if (!navigator.onLine || !isAuthorizedDevice || syncingProductsRef.current) return;
    const queue = pendingProductMutationsRef.current.filter(
      (m) => forceRetryErrors || !m.syncError
    );
    if (queue.length === 0) return;

    syncingProductsRef.current = true;
    try {
      for (const mut of queue) {
        if (!navigator.onLine) break;
        try {
          if (mut.action === 'create') {
            await createProduct(mut.input, mut.actor, mut.id);
          } else {
            const latestBase =
              serverProductsRef.current.find((p) => p.id === mut.id) || mut.baseProduct;
            if (latestBase) {
              await updateProduct(latestBase, mut.input, mut.actor);
            }
          }
          const remaining = await removePendingProductMutation(mut.id);
          pendingProductMutationsRef.current = remaining;
          setPendingProductMutations(remaining);
          const merged = applyPendingProducts(serverProductsRef.current, remaining);
          setProducts(merged);
          void saveOfflineKey('products', merged);
        } catch (err) {
          if (isTransientNetworkError(err)) {
            break;
          }
          const updated = await savePendingProductMutation({
            ...mut,
            syncError: err instanceof Error ? err.message : 'সিঙ্ক করতে সমস্যা হয়েছে।',
          });
          pendingProductMutationsRef.current = updated;
          setPendingProductMutations(updated);
        }
      }
    } finally {
      syncingProductsRef.current = false;
    }
  };

  // Automatic Background Sync for Offline-added/edited Products when internet returns
  useEffect(() => {
    if (!isOnline || !isAuthorizedDevice || pendingProductMutations.length === 0) return;
    const hasSyncable = pendingProductMutations.some((m) => !m.syncError);
    if (!hasSyncable) return;
    void syncPendingProductsQueue(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, isAuthorizedDevice, pendingProductMutations]);

  // Automatic Background Sync for Offline / Pre-cloud Staff Changes when online & authorized
  const syncPendingStaffQueue = async () => {
    if (!navigator.onLine || !isAuthorizedDevice || syncingStaffRef.current) return;
    const queue = pendingStaffMutationsRef.current;
    if (queue.length === 0) return;

    syncingStaffRef.current = true;
    try {
      for (const mut of queue) {
        if (!navigator.onLine) break;
        try {
          if (mut.action === 'create') {
            await createStaffProfile(
              {
                name: mut.name,
                staffCode: mut.staffCode,
                role: mut.role,
                isActive: mut.isActive,
              },
              mut.id
            );
          } else if (mut.action === 'update') {
            await updateStaffProfile({
              staffId: mut.id,
              name: mut.name,
              staffCode: mut.staffCode,
              role: mut.role,
              isActive: mut.isActive,
            });
          } else if (mut.action === 'delete') {
            await deleteStaffProfile(mut.id);
          }
          const remaining = await removePendingStaffMutation(mut.id);
          pendingStaffMutationsRef.current = remaining;
          setPendingStaffMutations(remaining);
          const merged = applyPendingStaff(serverStaffRef.current, remaining);
          setStaffList(merged);
          void saveOfflineKey('staff', merged);
        } catch (err) {
          if (isTransientNetworkError(err)) {
            break;
          }
          // Skip non-transient duplicate error to avoid infinite loop
          const remaining = await removePendingStaffMutation(mut.id);
          pendingStaffMutationsRef.current = remaining;
          setPendingStaffMutations(remaining);
        }
      }
    } finally {
      syncingStaffRef.current = false;
    }
  };

  useEffect(() => {
    if (!isOnline || !isAuthorizedDevice || pendingStaffMutations.length === 0) return;
    void syncPendingStaffQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, isAuthorizedDevice, pendingStaffMutations]);

  // Admin-level Firestore listeners (authorizedEmails + custom master ownerAuth)
  useEffect(() => {
    if (!isDeviceAdmin) {
      setAuthorizedEmails([]);
      return;
    }

    const unsubEmails = onSnapshot(
      collection(db, 'authorizedEmails'),
      (snap) => {
        setAuthorizedEmails(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AuthorizedEmail, 'id'>),
          }))
        );
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'authorizedEmails')
    );

    const unsubOwnerAuth = onSnapshot(
      doc(db, 'ownerAuth', 'master'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as OwnerCredentialsRecord;
          setCustomOwnerAuth(data);
          void saveOfflineKey('ownerAuth', data);
        }
      },
      (error) => {
        const msg = error instanceof Error ? error.message.toLowerCase() : '';
        if (!msg.includes('offline') && !msg.includes('unavailable')) {
          handleFirestoreError(error, OperationType.GET, 'ownerAuth/master');
        }
      }
    );

    return () => {
      unsubEmails();
      unsubOwnerAuth();
    };
  }, [isDeviceAdmin]);

  // Current authenticated actor (Owner takes precedence if active in memory)
  const actor: { staffId: string; name: string; role: AppActorRole } | null = useMemo(() => {
    if (isOwnerSession) {
      return {
        staffId: MASTER_OWNER_SESSION_ID,
        name: MASTER_OWNER_DISPLAY_NAME,
        role: 'owner',
      };
    }
    if (staffSession) {
      return {
        staffId: staffSession.id,
        name: staffSession.name,
        role: normalizeStaffRole(staffSession.role),
      };
    }
    return null;
  }, [isOwnerSession, staffSession]);

  const perms = useMemo(
    () => getRolePermissions(actor ? actor.role : 'viewer'),
    [actor]
  );

  const navItems = useMemo(() => {
    const items: { id: AppView; label: string; icon: typeof LayoutDashboard }[] = [
      { id: 'dashboard', label: 'ড্যাশবোর্ড', icon: LayoutDashboard },
    ];
    if (perms.canUseCalculator) {
      items.push({ id: 'calculator', label: 'হিসাব ক্যালকুলেটর', icon: Calculator });
    }
    if (perms.canViewInvoices) {
      items.push({ id: 'vip-memos', label: 'VIP মেমো', icon: BookmarkCheck });
    }
    if (perms.canViewProducts) {
      items.push({ id: 'products', label: 'পণ্য ও দাম', icon: Package });
    }
    if (perms.canManageCategories) {
      items.push({ id: 'categories', label: 'ক্যাটাগরি', icon: FolderTree });
    }
    if (perms.canViewReports) {
      items.push({ id: 'history', label: 'রিপোর্ট ও ইতিহাস', icon: History });
    }
    if (perms.canManageStaff) {
      items.push({ id: 'staff', label: 'Manage Staff', icon: Users });
    }
    if (perms.canAccessAdminSettings) {
      items.push({ id: 'settings', label: 'সেটিংস', icon: Settings });
    }
    return items;
  }, [perms]);

  // Guard activeView whenever actor/role changes
  useEffect(() => {
    if (!actor) return;
    if (!navItems.some((item) => item.id === activeView)) {
      setActiveView('dashboard');
    }
  }, [actor, navItems, activeView]);

  if (
    !offlineHydrated ||
    !authReady ||
    (firebaseUser && !authDocChecked && isOnline && !cachedAuth?.isAuthorized)
  ) {
    return <SplashLoadingScreen />;
  }

  if (!actor) {
    return (
      <LoginScreen
        firebaseUser={firebaseUser}
        isAuthorizedDevice={isAuthorizedDevice || hasOfflineDeviceCache}
        isOnline={isOnline}
        staffList={staffList}
        staffLoading={staffLoading}
        customOwnerAuth={customOwnerAuth}
        lockNotice={lockNotice}
        onClearOfflineDevice={() => {
          setCachedAuth(null);
          setStaffList([]);
          setCategories([]);
          setProducts([]);
          setPriceHistory([]);
          clearLocalStaffSession();
          setStaffSession(null);
          void clearOfflineAuthSnapshot();
        }}
        onStaffLogin={(staff) => {
          setIsOwnerSession(false);
          setLockNotice('');
          setStaffSession(staff);
          saveLocalStaffSession(staff);
          void savePersistedStaffSession(null);
          setActiveView('dashboard');
        }}
        onOwnerLogin={() => {
          // STRICT SECURITY RULE: Keep Administration login in memory only
          clearLocalStaffSession();
          void savePersistedStaffSession(null);
          setStaffSession(null);
          lastAdminActivityRef.current = Date.now();
          setLockNotice('');
          setIsOwnerSession(true);
          setActiveView('dashboard');
        }}
      />
    );
  }

  const cfg = resolveStoreSettings(storeSettings);
  const hasSecondaryDrawerItems =
    perms.canManageCategories ||
    perms.canViewReports ||
    perms.canManageStaff ||
    perms.canAccessAdminSettings;

  const handleLogoutSession = () => {
    setIsOwnerSession(false);
    setStaffSession(null);
    clearLocalStaffSession();
    void savePersistedStaffSession(null);
    setMobileMenuOpen(false);
    setLockNotice('');
  };

  const handleToggleAutoPrint = (enabled: boolean) => {
    setAutoPrintOnSave(enabled);
    void saveOfflineKey('autoPrintOnSave', enabled);
  };

  const handleQueueOfflineProduct = async (
    action: 'create' | 'update',
    input: OfflineProductInput,
    editingProduct: Product | null
  ) => {
    const existingMut = editingProduct
      ? pendingProductMutationsRef.current.find((m) => m.id === editingProduct.id)
      : undefined;

    const mutation: PendingProductMutation =
      action === 'update' && editingProduct
        ? {
            id: editingProduct.id,
            action: existingMut?.action === 'create' ? 'create' : 'update',
            input,
            baseProduct: existingMut?.baseProduct || editingProduct,
            actor,
            queuedAt: Date.now(),
          }
        : {
            id: generateProductId(),
            action: 'create',
            input,
            actor,
            queuedAt: Date.now(),
          };

    const nextQueue = await savePendingProductMutation(mutation);
    pendingProductMutationsRef.current = nextQueue;
    setPendingProductMutations(nextQueue);
    const merged = applyPendingProducts(serverProductsRef.current, nextQueue);
    setProducts(merged);
    await saveOfflineKey('products', merged);
  };

  const handleRemovePendingProductMutation = async (productId: string) => {
    const nextQueue = await removePendingProductMutation(productId);
    pendingProductMutationsRef.current = nextQueue;
    setPendingProductMutations(nextQueue);
    const merged = applyPendingProducts(serverProductsRef.current, nextQueue);
    setProducts(merged);
    await saveOfflineKey('products', merged);
  };

  const handleQueueOfflineStaff = async (
    mutation: Omit<PendingStaffMutation, 'queuedAt'>
  ) => {
    const fullMut: PendingStaffMutation = {
      ...mutation,
      queuedAt: Date.now(),
    };
    const nextQueue = await savePendingStaffMutation(fullMut);
    pendingStaffMutationsRef.current = nextQueue;
    setPendingStaffMutations(nextQueue);
    const merged = applyPendingStaff(serverStaffRef.current, nextQueue);
    setStaffList(merged);
    await saveOfflineKey('staff', merged);
  };

  const handleUpdateOwnerAuth = async (record: OwnerCredentialsRecord) => {
    await saveOfflineKey('ownerAuth', record);
    setCustomOwnerAuth(record);
    if (navigator.onLine && isDeviceAdmin) {
      await saveOwnerCredentialsToFirestore(record);
    }
  };

  const handleConnectGoogleSync = async () => {
    setIsConnectingCloud(true);
    try {
      await signInWithGoogleDevice();
    } catch {
      // ignore closed popup
    } finally {
      setIsConnectingCloud(false);
    }
  };

  const mobileTabs = [
    { id: 'dashboard' as AppView, label: 'ড্যাশবোর্ড', icon: LayoutDashboard },
    ...(perms.canUseCalculator
      ? [{ id: 'calculator' as AppView, label: 'হিসাব', icon: Calculator }]
      : []),
    ...(perms.canViewInvoices
      ? [{ id: 'vip-memos' as AppView, label: 'VIP মেমো', icon: BookmarkCheck }]
      : []),
    ...(perms.canViewProducts
      ? [{ id: 'products' as AppView, label: 'পণ্য ও দাম', icon: Package }]
      : []),
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="px-5 py-5 border-b border-slate-100 flex items-center gap-3">
          <OmorFoodMark className="w-10 h-10 shrink-0" />
          <div className="min-w-0">
            <div className="font-bold text-lg text-slate-900 leading-tight truncate">
              {cfg.storeName}
            </div>
            <div className="text-xs text-slate-500 truncate">{cfg.storeAddress}</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  setOpenScannerOnProducts(false);
                }}
                className={`w-full min-h-[44px] px-3.5 rounded-xl text-sm font-semibold flex items-center gap-3 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 hover:bg-blue-50 hover:text-blue-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-3">
          <div
            className={`px-3 py-2.5 rounded-xl border ${
              isOwnerSession
                ? 'bg-slate-900 border-slate-800 text-white'
                : 'bg-slate-50 border-slate-200/70 text-slate-900'
            }`}
          >
            <div className="text-xs font-bold truncate flex items-center gap-1.5">
              {isOwnerSession && <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
              <span className="truncate">{actor.name}</span>
            </div>
            <div
              className={`text-[11px] truncate ${
                isOwnerSession ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              {getRoleLabel(actor.role)}
            </div>
          </div>
          <PWAInstallButton variant="subtle" />
          <button
            type="button"
            onClick={handleLogoutSession}
            className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            লগআউট
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <OmorFoodMark className="w-8 h-8 shrink-0" />
          <div className="min-w-0">
            <span className="font-bold text-base text-slate-900 truncate block leading-tight">
              {cfg.storeName}
            </span>
            <span className="text-[10px] text-slate-500 block leading-tight truncate">
              {actor.name} · {perms.roleLabelEn}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={handleLogoutSession}
            className="min-h-[38px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            লগআউট
          </button>
          {hasSecondaryDrawerItems && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="min-w-[38px] min-h-[38px] rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center cursor-pointer"
              aria-label="মেনু"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          )}
        </div>
      </header>

      {/* Mobile Role Drawer */}
      {mobileMenuOpen && hasSecondaryDrawerItems && (
        <div className="lg:hidden fixed inset-x-0 top-14 z-40 bg-white border-b border-slate-200 shadow-lg p-3 grid grid-cols-2 gap-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                  active ? 'bg-blue-700 text-white' : 'bg-slate-50 text-slate-700'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 pb-20 lg:pb-8">
        <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-5">
          {!isAuthorizedDevice && isOnline && (perms.canManageStaff || perms.canAccessAdminSettings) && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-amber-900">
                <Cloud className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  এই ব্রাউজারে Firebase ক্লাউড সিঙ্ক এখনও সংযুক্ত নেই। স্টাফ ও পণ্য তালিকা সব ডিভাইসে সিঙ্ক রাখতে Google অ্যাকাউন্ট সংযুক্ত করুন।
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleConnectGoogleSync()}
                disabled={isConnectingCloud}
                className="min-h-[36px] px-3.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                {isConnectingCloud ? 'সংযুক্ত হচ্ছে...' : 'Google ক্লাউড সিঙ্ক যুক্ত করুন'}
              </button>
            </div>
          )}

          {activeView === 'dashboard' && (
            <DashboardView
              products={products}
              categories={categories}
              staffList={staffList}
              priceHistory={priceHistory}
              vipMemoCount={vipMemos.length}
              settings={storeSettings}
              actor={actor}
              onNavigate={(view) => {
                setOpenScannerOnProducts(false);
                setActiveView(view);
              }}
              onOpenBarcodeSearch={() => {
                setOpenScannerOnProducts(true);
                setActiveView('products');
              }}
            />
          )}

          {activeView === 'calculator' && perms.canUseCalculator && (
            <InvoiceCalculatorView
              products={products}
              categories={categories}
              settings={storeSettings}
              actor={actor}
              isOnline={isOnline}
              autoPrintOnSave={autoPrintOnSave}
              onToggleAutoPrint={handleToggleAutoPrint}
              onQueueOfflineProduct={handleQueueOfflineProduct}
              onConvertToVipMemo={(draft) => {
                setPendingVipDraft(draft);
                setActiveView('vip-memos');
              }}
            />
          )}

          {activeView === 'vip-memos' && perms.canViewInvoices && (
            <VipMemosView
              products={products}
              categories={categories}
              settings={storeSettings}
              settingsExists={settingsExists}
              savedDriveFolderLink={storeSettings?.driveFolderLink || localDriveFolderLink}
              actor={actor}
              isOnline={isOnline}
              vipCustomers={vipCustomers}
              vipMemos={vipMemos}
              initialDraft={pendingVipDraft}
              autoPrintOnSave={autoPrintOnSave}
              onToggleAutoPrint={handleToggleAutoPrint}
              onClearInitialDraft={() => setPendingVipDraft(null)}
              onDriveFolderLinkChanged={(link) => setLocalDriveFolderLink(link)}
              onQueueOfflineProduct={handleQueueOfflineProduct}
              onLocalMemoSaved={(customer, memo) => {
                setVipCustomers((prev) => {
                  const idx = prev.findIndex((c) => c.id === customer.id);
                  if (idx >= 0) {
                    return prev.map((c, i) => (i === idx ? customer : c));
                  }
                  return [customer, ...prev];
                });
                setVipMemos((prev) => [memo, ...prev.filter((m) => m.id !== memo.id)]);
              }}
              onLocalMemoUpdated={(memo) => {
                setVipMemos((prev) => prev.map((m) => (m.id === memo.id ? memo : m)));
              }}
              onLocalMemoDeleted={(memoId) => {
                setVipMemos((prev) => prev.filter((m) => m.id !== memoId));
              }}
              onDriveRecordsMerged={(customers, memos) => {
                setVipCustomers(customers);
                setVipMemos(memos);
              }}
            />
          )}

          {activeView === 'products' && perms.canViewProducts && (
            <ProductsView
              products={products}
              categories={categories}
              settings={storeSettings}
              actor={actor}
              isOnline={isOnline}
              pendingBarcodes={pendingBarcodes}
              pendingProductMutations={pendingProductMutations}
              onQueueOfflineProduct={handleQueueOfflineProduct}
              onRemovePendingProductMutation={handleRemovePendingProductMutation}
              onRetryPendingProducts={() => syncPendingProductsQueue(true)}
              onSavePendingBarcode={async (barcode) => {
                const updated = await savePendingOfflineBarcode({
                  barcode,
                  scannedAt: Date.now(),
                  scannedByName: actor.name,
                });
                setPendingBarcodes(updated);
              }}
              onRemovePendingBarcode={async (barcode) => {
                const updated = await removePendingOfflineBarcode(barcode);
                setPendingBarcodes(updated);
              }}
              initialScanPrompt={openScannerOnProducts}
              onClearScanPrompt={() => setOpenScannerOnProducts(false)}
            />
          )}

          {activeView === 'categories' && perms.canManageCategories && (
            <CategoriesManager categories={categories} products={products} />
          )}

          {activeView === 'staff' && perms.canManageStaff && (
            <StaffManager
              staffList={staffList}
              authorizedEmails={authorizedEmails}
              currentStaffId={actor.staffId}
              isAuthorizedDevice={isAuthorizedDevice}
              isOnline={isOnline}
              pendingStaffCount={pendingStaffMutations.length}
              onQueueOfflineStaff={handleQueueOfflineStaff}
              onRetrySyncStaff={syncPendingStaffQueue}
            />
          )}

          {activeView === 'history' && perms.canViewReports && (
            <PriceHistoryView
              priceHistory={priceHistory}
              products={products}
              vipMemos={vipMemos}
              canViewPurchasePrice={perms.canViewProfit}
            />
          )}

          {activeView === 'settings' && perms.canAccessAdminSettings && (
            <SettingsView
              settings={storeSettings}
              settingsExists={settingsExists}
              autoPrintOnSave={autoPrintOnSave}
              canManageMasterPassword={perms.canManageMasterPassword}
              customOwnerAuth={customOwnerAuth}
              onOwnerAuthUpdated={handleUpdateOwnerAuth}
              onToggleAutoPrint={handleToggleAutoPrint}
            />
          )}
        </div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 grid h-[60px]"
        style={{ gridTemplateColumns: `repeat(${mobileTabs.length}, minmax(0, 1fr))` }}
      >
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveView(tab.id);
                setMobileMenuOpen(false);
              }}
              className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                active ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-semibold">{tab.label}</span>
            </button>
          );
        })}
      </nav>
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StoreApplication />
    </ErrorBoundary>
  );
}
