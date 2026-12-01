import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  Camera,
  Cloud,
  Edit3,
  Package,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { formatBDT, formatNumberBn, normalizeBarcode, toBnDigits } from '../lib/format';
import { getRolePermissions } from '../lib/permissions';
import {
  type OfflineProductInput,
  type PendingOfflineBarcode,
  type PendingProductMutation,
} from '../lib/offlineDb';
import {
  buildProductIndex,
  lookupProductByBarcode,
  searchProductsIndexed,
} from '../lib/productIndex';
import { triggerScanFeedback } from '../lib/soundFeedback';
import { deleteProduct } from '../services/storeService';
import {
  resolveStoreSettings,
  type AppActorRole,
  type Category,
  type Product,
  type StoreSettings,
} from '../types/store';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ProductFormModal } from './ProductFormModal';

interface ProductsViewProps {
  products: Product[];
  categories: Category[];
  settings: StoreSettings | null;
  actor: { staffId: string; name: string; role: AppActorRole };
  isOnline?: boolean;
  pendingBarcodes?: PendingOfflineBarcode[];
  pendingProductMutations?: PendingProductMutation[];
  onQueueOfflineProduct?: (
    action: 'create' | 'update',
    input: OfflineProductInput,
    editingProduct: Product | null
  ) => Promise<void>;
  onRemovePendingProductMutation?: (productId: string) => Promise<void>;
  onRetryPendingProducts?: () => Promise<void>;
  onSavePendingBarcode?: (barcode: string) => Promise<void>;
  onRemovePendingBarcode?: (barcode: string) => Promise<void>;
  initialScanPrompt?: boolean;
  onClearScanPrompt?: () => void;
}

const PAGE_SIZE = 30;

export function ProductsView({
  products,
  categories,
  settings,
  actor,
  isOnline = true,
  pendingBarcodes = [],
  pendingProductMutations = [],
  onQueueOfflineProduct,
  onRemovePendingProductMutation,
  onRetryPendingProducts,
  onSavePendingBarcode,
  onRemovePendingBarcode,
  initialScanPrompt = false,
  onClearScanPrompt,
}: ProductsViewProps) {
  const perms = getRolePermissions(actor.role);
  const cfg = resolveStoreSettings(settings);
  const canViewPurchasePrice = perms.canViewProfit;
  const hasAnyRowAction = perms.canEditProducts || perms.canDeleteProducts;
  const productIndex = useMemo(() => buildProductIndex(products), [products]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('all');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [isScannerOpen, setIsScannerOpen] = useState(initialScanPrompt);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [prefillBarcode, setPrefillBarcode] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<Product | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const filteredProducts = useMemo(
    () => searchProductsIndexed(productIndex, searchQuery, selectedCategoryId),
    [productIndex, searchQuery, selectedCategoryId]
  );

  const visibleProducts = filteredProducts.slice(0, visibleLimit);

  const handleScanLookup = (rawCode: string) => {
    const cleaned = normalizeBarcode(rawCode);
    setIsScannerOpen(false);
    onClearScanPrompt?.();
    if (!cleaned) return;

    triggerScanFeedback({
      beepEnabled: cfg.scannerBeepEnabled,
      vibrateEnabled: cfg.scannerVibrateEnabled,
    });

    const match = lookupProductByBarcode(productIndex, cleaned);
    if (match) {
      setSearchQuery(cleaned);
      setSelectedCategoryId('all');
      setFeedback({
        type: 'ok',
        text: `পাওয়া গেছে: ${match.nameBn} — বিক্রির দাম ${formatBDT(match.sellingPrice)} / ${match.unit}`,
      });
    } else {
      setSearchQuery(cleaned);
      setPrefillBarcode(cleaned);
      setEditingProduct(null);
      if (perms.canAddProducts) {
        setFeedback({
          type: 'warn',
          text: isOnline
            ? `"${cleaned}" বারকোডের কোনো পণ্য পাওয়া যায়নি। চাইলে নতুন পণ্য হিসেবে যোগ করতে পারেন।`
            : `"${cleaned}" বারকোডের পণ্য পাওয়া যায়নি। চাইলে এখনই অফলাইনে যোগ করতে পারেন (নেট অন হলে অটো সিঙ্ক হবে)।`,
        });
      } else {
        setFeedback({
          type: 'warn',
          text: `"${cleaned}" বারকোডের কোনো পণ্য ডাটাবেসে পাওয়া যায়নি।`,
        });
      }
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    if (confirmDelete.pendingSync && onRemovePendingProductMutation) {
      setIsDeleting(true);
      try {
        await onRemovePendingProductMutation(confirmDelete.id);
        setFeedback({
          type: 'ok',
          text: `"${confirmDelete.nameBn}" অফলাইন তালিকা থেকে সরানো হয়েছে।`,
        });
        setConfirmDelete(null);
      } finally {
        setIsDeleting(false);
      }
      return;
    }
    if (!isOnline) {
      setFeedback({
        type: 'warn',
        text: 'আগে থেকে সিঙ্ক করা পণ্য অফলাইনে মুছে ফেলা যাবে না। ইন্টারনেট সংযোগ চালু করে আবার চেষ্টা করুন।',
      });
      setConfirmDelete(null);
      return;
    }
    setIsDeleting(true);
    try {
      await deleteProduct(confirmDelete);
      setFeedback({
        type: 'ok',
        text: `"${confirmDelete.nameBn}" পণ্যটি মুছে ফেলা হয়েছে।`,
      });
      setConfirmDelete(null);
    } catch (err) {
      setFeedback({
        type: 'warn',
        text: err instanceof Error ? err.message : 'পণ্য মুছতে সমস্যা হয়েছে।',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">কেন্দ্রীয় পণ্য তালিকা</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              মোট {toBnDigits(products.length)}টি পণ্য · বাংলা, ইংরেজি বা বারকোড দিয়ে খুঁজুন
            </p>
          </div>
          {perms.canAddProducts && (
            <button
              type="button"
              onClick={() => {
                setEditingProduct(null);
                setPrefillBarcode('');
                setIsFormOpen(true);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {isOnline ? 'নতুন পণ্য যোগ করুন' : 'নতুন পণ্য যোগ (অফলাইন মোড)'}
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              placeholder="পণ্যের নাম (যেমন: চাল, তেল, Lux) অথবা বারকোড লিখুন..."
              className="w-full min-h-[48px] pl-11 pr-4 rounded-xl border border-slate-300 text-sm sm:text-base focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="button"
            onClick={() => setIsScannerOpen(true)}
            className="min-h-[48px] px-4 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            বারকোড স্ক্যান
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => {
              setSelectedCategoryId('all');
              setVisibleLimit(PAGE_SIZE);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              selectedCategoryId === 'all'
                ? 'bg-blue-700 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            সব ক্যাটাগরি
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setSelectedCategoryId(cat.id);
                setVisibleLimit(PAGE_SIZE);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                selectedCategoryId === cat.id
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {cat.nameBn}
            </button>
          ))}
        </div>

        {feedback && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-medium flex flex-wrap items-center justify-between gap-2 border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <span>{feedback.text}</span>
            {feedback.type === 'warn' &&
              perms.canAddProducts &&
              prefillBarcode &&
              !isOnline &&
              onSavePendingBarcode && (
                <button
                  type="button"
                  onClick={() => {
                    void onSavePendingBarcode(prefillBarcode).then(() => {
                      setFeedback({
                        type: 'ok',
                        text: `"${prefillBarcode}" বারকোডটি অনলাইনে পরে যোগ করার জন্য সেভ করা হয়েছে।`,
                      });
                      setPrefillBarcode('');
                    });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold cursor-pointer"
                >
                  পরে যোগ করার জন্য সেভ করুন
                </button>
              )}
            {feedback.type === 'warn' && perms.canAddProducts && prefillBarcode && (
              <button
                type="button"
                onClick={() => setIsFormOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                {isOnline ? 'এই বারকোডে পণ্য যোগ করুন' : 'অফলাইনে পণ্যটি যোগ করুন'}
              </button>
            )}
          </div>
        )}

        {pendingProductMutations.length > 0 && (
          <div className="rounded-xl px-4 py-3 bg-amber-50 border border-amber-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                <Cloud className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  {toBnDigits(pendingProductMutations.length)}টি পণ্য অফলাইনে সেভ রয়েছে (নেট চালু হলে অটো সিঙ্ক হবে)
                </span>
              </div>
              {isOnline && onRetryPendingProducts && (
                <button
                  type="button"
                  onClick={() => void onRetryPendingProducts()}
                  className="px-3 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  এখনই সিঙ্ক করুন
                </button>
              )}
            </div>
            {pendingProductMutations.some((m) => m.syncError) && (
              <div className="space-y-1.5 pt-1 border-t border-amber-200">
                {pendingProductMutations
                  .filter((m) => m.syncError)
                  .map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs text-red-700 bg-white border border-red-200 rounded-lg px-2.5 py-1.5"
                    >
                      <span>
                        <strong>{m.input.nameBn}:</strong> {m.syncError}
                      </span>
                      {onRemovePendingProductMutation && (
                        <button
                          type="button"
                          onClick={() => void onRemovePendingProductMutation(m.id)}
                          className="text-red-700 font-semibold hover:underline cursor-pointer"
                        >
                          অফলাইন কিউ থেকে বাদ দিন
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        {perms.canAddProducts && isOnline && pendingBarcodes.length > 0 && (
          <div className="rounded-xl px-4 py-3 bg-blue-50 border border-blue-200 space-y-2">
            <div className="text-xs font-bold text-blue-900">
              অফলাইনে স্ক্যান করা অজানা বারকোড ({toBnDigits(pendingBarcodes.length)}টি) — এখন যোগ করতে পারেন:
            </div>
            <div className="flex flex-wrap gap-2">
              {pendingBarcodes.map((item) => (
                <div
                  key={item.barcode}
                  className="inline-flex items-center gap-1.5 bg-white border border-blue-200 rounded-lg px-2.5 py-1.5 text-xs"
                >
                  <span className="font-mono-num font-semibold text-slate-800">{item.barcode}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProduct(null);
                      setPrefillBarcode(item.barcode);
                      setIsFormOpen(true);
                    }}
                    className="text-blue-700 font-semibold hover:underline cursor-pointer"
                  >
                    যোগ করুন
                  </button>
                  {onRemovePendingBarcode && (
                    <button
                      type="button"
                      onClick={() => void onRemovePendingBarcode(item.barcode)}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label="বাদ দিন"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {visibleProducts.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <Package className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h3 className="text-base font-bold text-slate-800">কোনো পণ্য পাওয়া যায়নি</h3>
            <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
              {products.length === 0
                ? 'এখনও কোনো পণ্য যোগ করা হয়নি। অ্যাডমিন প্যানেল থেকে দোকানের পণ্য যোগ করা শুরু করুন।'
                : 'অনুসন্ধান শব্দ বা ক্যাটাগরি পরিবর্তন করে আবার চেষ্টা করুন।'}
            </p>
          </div>
        ) : (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
                    <th className="py-3 px-4">পণ্যের নাম</th>
                    <th className="py-3 px-4">ক্যাটাগরি ও একক</th>
                    <th className="py-3 px-4">বারকোড</th>
                    {canViewPurchasePrice && <th className="py-3 px-4 text-right">পাইকারি মূল্য</th>}
                    <th className="py-3 px-4 text-right">বিক্রির দাম</th>
                    <th className="py-3 px-4 text-right">স্টক</th>
                    {hasAnyRowAction && <th className="py-3 px-4 text-right">অ্যাকশন</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {visibleProducts.map((p) => {
                    const isLowStock = p.hasStock && p.stockQty <= p.lowStockThreshold;
                    return (
                      <tr key={p.id} className="hover:bg-blue-50/40 transition-colors">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            {p.imageUrl ? (
                              <img
                                src={p.imageUrl}
                                alt={p.nameBn}
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                                <Package className="w-5 h-5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-slate-900">{p.nameBn}</span>
                                {p.pendingSync && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                    অফলাইন · সিঙ্ক বাকি
                                  </span>
                                )}
                              </div>
                              {p.nameEn && <div className="text-xs text-slate-500">{p.nameEn}</div>}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {p.categoryName} <span aria-hidden="true">·</span> {p.unit}
                        </td>
                        <td className="py-3 px-4 font-mono-num text-xs text-slate-600">
                          {p.barcode || '—'}
                        </td>
                        {canViewPurchasePrice && (
                          <td className="py-3 px-4 text-right font-mono-num font-bold text-slate-900 text-base">
                            {formatBDT(p.purchasePrice)}
                          </td>
                        )}
                        <td className="py-3 px-4 text-right font-mono-num font-bold text-blue-700 text-base">
                          {formatBDT(p.sellingPrice)}
                        </td>
                        <td className="py-3 px-4 text-right text-sm">
                          {p.hasStock ? (
                            <span
                              className={`font-bold whitespace-nowrap ${
                                isLowStock ? 'text-amber-700' : 'text-slate-800'
                              }`}
                            >
                              {formatNumberBn(p.stockQty)} {p.unit}
                              {isLowStock && ' (কম)'}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-xs">আনলিমিটেড</span>
                          )}
                        </td>
                        {hasAnyRowAction && (
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              {perms.canEditProducts && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingProduct(p);
                                    setPrefillBarcode('');
                                    setIsFormOpen(true);
                                  }}
                                  className="p-2 rounded-lg text-blue-700 hover:bg-blue-50 cursor-pointer"
                                  title="সম্পাদনা"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                              )}
                              {perms.canDeleteProducts && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDelete(p)}
                                  className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                                  title="মুছুন"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="lg:hidden divide-y divide-slate-100">
              {visibleProducts.map((p) => {
                const isLowStock = p.hasStock && p.stockQty <= p.lowStockThreshold;
                return (
                  <div key={p.id} className="p-4 space-y-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h4 className="font-bold text-slate-900 text-base">{p.nameBn}</h4>
                        {p.pendingSync && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold">
                            অফলাইন · সিঙ্ক বাকি
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                        {p.nameEn && (
                          <>
                            <span>{p.nameEn}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{p.categoryName}</span>
                        <span aria-hidden="true">·</span>
                        <span>একক: {p.unit}</span>
                      </div>
                    </div>

                    {/* Prominent Side-by-Side Wholesale & Sale Prices */}
                    <div
                      className={`grid ${
                        canViewPurchasePrice ? 'grid-cols-2' : 'grid-cols-1'
                      } gap-2.5`}
                    >
                      {canViewPurchasePrice && (
                        <div className="rounded-xl bg-slate-100 border border-slate-200 px-3 py-2">
                          <div className="text-[11px] font-semibold text-slate-600">
                            পাইকারি মূল্য
                          </div>
                          <div className="text-base font-bold text-slate-900 font-mono-num mt-0.5">
                            {formatBDT(p.purchasePrice)}
                          </div>
                        </div>
                      )}
                      <div className="rounded-xl bg-blue-50 border border-blue-200 px-3 py-2">
                        <div className="text-[11px] font-semibold text-blue-700">বিক্রির দাম</div>
                        <div className="text-base font-bold text-blue-700 font-mono-num mt-0.5">
                          {formatBDT(p.sellingPrice)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-0.5">
                      <div className="flex flex-wrap items-center gap-3">
                        {p.barcode && (
                          <span className="inline-flex items-center gap-1 font-mono-num">
                            <Barcode className="w-3.5 h-3.5 text-slate-400" />
                            {p.barcode}
                          </span>
                        )}
                        {p.hasStock && (
                          <span
                            className={`text-sm font-bold whitespace-nowrap ${
                              isLowStock ? 'text-amber-700' : 'text-slate-800'
                            }`}
                          >
                            স্টক: {formatNumberBn(p.stockQty)} {p.unit}
                            {isLowStock ? ' (কম)' : ''}
                          </span>
                        )}
                      </div>

                      {hasAnyRowAction && (
                        <div className="flex items-center gap-1.5">
                          {perms.canEditProducts && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(p);
                                setPrefillBarcode('');
                                setIsFormOpen(true);
                              }}
                              className="min-h-[40px] px-3.5 rounded-xl bg-blue-50 text-blue-700 font-semibold inline-flex items-center gap-1 cursor-pointer active:scale-[0.98] transition-transform"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              এডিট
                            </button>
                          )}
                          {perms.canDeleteProducts && (
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(p)}
                              className="min-h-[40px] px-3 rounded-xl bg-red-50 text-red-600 inline-flex items-center cursor-pointer active:scale-[0.98] transition-transform"
                              aria-label="মুছুন"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredProducts.length > visibleLimit && (
              <div className="p-4 text-center border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                  className="px-5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  আরও পণ্য দেখুন ({toBnDigits(filteredProducts.length - visibleLimit)}টি বাকি)
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <ProductFormModal
        isOpen={isFormOpen}
        editingProduct={editingProduct}
        initialBarcode={prefillBarcode}
        categories={categories}
        existingProducts={products}
        settings={settings}
        isOnline={isOnline}
        canViewProfit={canViewPurchasePrice}
        actor={actor}
        onClose={() => setIsFormOpen(false)}
        onQueueOfflineProduct={onQueueOfflineProduct}
        onSaved={(msg) => {
          setFeedback({ type: 'ok', text: msg });
          if (prefillBarcode && onRemovePendingBarcode) {
            void onRemovePendingBarcode(prefillBarcode);
          }
        }}
      />

      <BarcodeScannerModal
        isOpen={isScannerOpen}
        title="বারকোড দিয়ে পণ্য খুঁজুন"
        settings={settings}
        onClose={() => {
          setIsScannerOpen(false);
          onClearScanPrompt?.();
        }}
        onScan={handleScanLookup}
      />

      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 modal-backdrop-fast flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white sm:rounded-2xl rounded-t-3xl border border-slate-200 max-w-sm w-full p-5 sm:p-6 space-y-4 shadow-xl modal-sheet-fast">
            <div className="flex items-center gap-3 text-red-600">
              <AlertCircle className="w-6 h-6 shrink-0" />
              <h4 className="text-base font-bold text-slate-900">পণ্য মুছে ফেলতে চান?</h4>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              <strong>"{confirmDelete.nameBn}"</strong> পণ্যটি স্থায়ীভাবে ডাটাবেস থেকে মুছে যাবে।
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 cursor-pointer active:scale-[0.98] transition-transform"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold cursor-pointer active:scale-[0.98] transition-transform"
              >
                {isDeleting ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, মুছে ফেলুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
