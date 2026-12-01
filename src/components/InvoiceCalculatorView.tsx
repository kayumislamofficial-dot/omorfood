import { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Calculator,
  Camera,
  Eraser,
  Minus,
  Plus,
  PlusCircle,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { formatBDT, normalizeBarcode, toBnDigits } from '../lib/format';
import { type OfflineProductInput } from '../lib/offlineDb';
import { getRolePermissions } from '../lib/permissions';
import { buildProductIndex, lookupProductByBarcode } from '../lib/productIndex';
import { triggerScanFeedback } from '../lib/soundFeedback';
import {
  PRODUCT_UNITS,
  resolveStoreSettings,
  type AppActorRole,
  type CalculatorRow,
  type Category,
  type Product,
  type StoreSettings,
} from '../types/store';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { CustomProductModal, type CustomProductDraft } from './CustomProductModal';
import { PrintInvoiceModal } from './PrintInvoiceModal';
import { ProductSelectModal } from './ProductSelectModal';

export interface InvoiceDraftTransfer {
  rows: CalculatorRow[];
  discount: number;
  deliveryCharge: number;
}

interface InvoiceCalculatorViewProps {
  products: Product[];
  categories: Category[];
  settings: StoreSettings | null;
  actor: { staffId: string; name: string; role: AppActorRole };
  isOnline: boolean;
  autoPrintOnSave?: boolean;
  onToggleAutoPrint?: (enabled: boolean) => void;
  onConvertToVipMemo: (draft: InvoiceDraftTransfer) => void;
  onQueueOfflineProduct?: (
    action: 'create' | 'update',
    input: OfflineProductInput,
    editingProduct: Product | null
  ) => Promise<void>;
}

export function createEmptyCalculatorRow(): CalculatorRow {
  return {
    rowId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    product: null,
    isCustom: false,
    customName: '',
    unit: 'পিস',
    unitPrice: 0,
    quantity: 1,
  };
}

export function InvoiceCalculatorView({
  products,
  categories,
  settings,
  actor,
  isOnline,
  autoPrintOnSave = false,
  onToggleAutoPrint,
  onConvertToVipMemo,
  onQueueOfflineProduct,
}: InvoiceCalculatorViewProps) {
  const cfg = resolveStoreSettings(settings);
  const perms = getRolePermissions(actor.role);
  const productIndex = useMemo(() => buildProductIndex(products), [products]);

  const [rows, setRows] = useState<CalculatorRow[]>(() => [
    createEmptyCalculatorRow(),
    createEmptyCalculatorRow(),
    createEmptyCalculatorRow(),
  ]);
  const [discountInput, setDiscountInput] = useState<string>('');
  const [deliveryChargeInput, setDeliveryChargeInput] = useState<string>('');
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [isQuickScanOpen, setIsQuickScanOpen] = useState(false);
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  const [quickBarcodeText, setQuickBarcodeText] = useState('');
  const [scanMessage, setScanMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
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
    () =>
      activeRows.reduce((sum, r) => {
        const price = Math.max(0, Number(r.unitPrice) || 0);
        return sum + price * r.quantity;
      }, 0),
    [activeRows]
  );

  const discountAmount = useMemo(() => {
    const parsed = Number(discountInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.min(subtotal, parsed);
  }, [discountInput, subtotal]);

  const deliveryChargeAmount = useMemo(() => {
    const parsed = Number(deliveryChargeInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return parsed;
  }, [deliveryChargeInput]);

  const grandTotal = Math.max(0, subtotal - discountAmount + deliveryChargeAmount);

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
    setScanMessage(null);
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
      if (emptyIdx >= 0) {
        return prev.map((r, i) => (i === emptyIdx ? nextRow : r));
      }
      return [...prev, nextRow];
    });
    setScanMessage({
      type: 'ok',
      text: `কাস্টম পণ্য "${draft.name}" হিসাবে যোগ করা হয়েছে (মূল ডাটাবেসে পরিবর্তন হয়নি)।`,
    });
  };

  const addScannedProduct = (rawCode: string) => {
    const cleaned = normalizeBarcode(rawCode);
    if (!cleaned) return;
    const match = lookupProductByBarcode(productIndex, cleaned);
    if (!match) {
      setScanMessage({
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
      if (emptyIdx >= 0) {
        return prev.map((r, i) => (i === emptyIdx ? nextRow : r));
      }
      return [...prev, nextRow];
    });

    setScanMessage({
      type: 'ok',
      text: `${match.nameBn} হিসাবে যোগ করা হয়েছে (${formatBDT(match.sellingPrice)})`,
    });
    setQuickBarcodeText('');
  };

  const handleStepQty = (rowId: string, delta: number) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowId !== rowId) return r;
        const next = Math.max(0.1, Number((r.quantity + delta).toFixed(3)));
        return { ...r, quantity: next };
      })
    );
  };

  const handleManualQty = (rowId: string, rawVal: string) => {
    if (rawVal === '') {
      setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, quantity: 0 } : r)));
      return;
    }
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, quantity: parsed } : r)));
  };

  const handleEditUnitPrice = (rowId: string, rawVal: string) => {
    if (rawVal === '') {
      setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, unitPrice: 0 } : r)));
      return;
    }
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, unitPrice: parsed } : r)));
  };

  const handleEditUnit = (rowId: string, unit: string) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, unit } : r)));
  };

  const handleRemoveRow = (rowId: string) => {
    setRows((prev) => {
      if (prev.length <= 1) {
        return [createEmptyCalculatorRow()];
      }
      return prev.filter((r) => r.rowId !== rowId);
    });
  };

  const handleAddRow = () => {
    setRows((prev) => [...prev, createEmptyCalculatorRow()]);
  };

  const handleClearAll = () => {
    setRows([createEmptyCalculatorRow(), createEmptyCalculatorRow(), createEmptyCalculatorRow()]);
    setDiscountInput('');
    setDeliveryChargeInput('');
    setScanMessage(null);
    setQuickBarcodeText('');
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-blue-700 text-xs font-semibold mb-1">
              <Calculator className="w-4 h-4" />
              তাৎক্ষণিক হিসাব ক্যালকুলেটর (অস্থায়ী — সেভ হয় না)
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
              স্মার্ট ইনভয়েস বিল্ডার ও ক্যালকুলেটর
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              পণ্য বাছাই করুন, কাস্টম পণ্য যোগ করুন এবং প্রতিটি সারির দর ও পরিমাণ প্রয়োজনমতো পরিবর্তন করুন।
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCustomModalOpen(true)}
              className="min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer active:scale-[0.98] transition-transform"
            >
              <PlusCircle className="w-4 h-4" />
              কাস্টম পণ্য
            </button>
            <button
              type="button"
              onClick={() => setIsQuickScanOpen(true)}
              className="min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer active:scale-[0.98] transition-transform"
            >
              <Camera className="w-4 h-4" />
              স্ক্যান
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer active:scale-[0.98] transition-transform"
            >
              <Eraser className="w-4 h-4" />
              সব মুছুন
            </button>
            <button
              type="button"
              onClick={() => setIsPrintOpen(true)}
              disabled={activeRows.length === 0}
              className="min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer active:scale-[0.98] transition-transform"
            >
              <Printer className="w-4 h-4" />
              প্রিন্ট
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            addScannedProduct(quickBarcodeText);
          }}
          className="mt-4 pt-4 border-t border-slate-100 flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={quickBarcodeText}
              onChange={(e) => setQuickBarcodeText(e.target.value)}
              placeholder="বারকোড নম্বর লিখে বা USB স্ক্যানারে স্ক্যান করে Enter চাপুন..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={!quickBarcodeText.trim()}
            className="min-h-[44px] px-5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 disabled:opacity-50 text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            বারকোডে যোগ করুন
          </button>
        </form>

        {scanMessage && (
          <div
            className={`mt-3 rounded-xl px-3.5 py-2.5 text-xs font-medium border ${
              scanMessage.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            {scanMessage.text}
          </div>
        )}
      </div>

      {/* Product Rows with Editable Unit Price & Unit */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="hidden md:grid md:grid-cols-12 gap-3 px-5 py-3 bg-blue-50/70 border-b border-slate-200 text-xs font-bold text-blue-900">
          <div className="col-span-1">ক্র:নং</div>
          <div className="col-span-4">মালের বিবরণ ও একক</div>
          <div className="col-span-2 text-right">দর (সম্পাদনাযোগ্য)</div>
          <div className="col-span-2 text-center">পরিমাণ</div>
          <div className="col-span-2 text-right">টাকা</div>
          <div className="col-span-1 text-right">মুছুন</div>
        </div>

        <div className="divide-y divide-slate-100">
          {rows.map((row, index) => {
            const hasItem = row.isCustom ? row.customName.trim().length > 0 : row.product !== null;
            const displayName = row.isCustom ? row.customName : row.product?.nameBn || '';
            const rowSubtotal = hasItem ? Math.max(0, row.unitPrice) * Math.max(0, row.quantity) : 0;

            return (
              <div
                key={row.rowId}
                className="p-4 sm:px-5 sm:py-4 grid grid-cols-1 md:grid-cols-12 gap-3 md:items-center hover:bg-slate-50/70 transition-colors"
              >
                <div className="md:col-span-1 flex items-center justify-between md:justify-start">
                  <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs font-mono-num">
                    {toBnDigits(index + 1)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveRow(row.rowId)}
                    className="md:hidden min-w-[36px] min-h-[36px] rounded-lg text-red-600 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                    aria-label="সারি মুছুন"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Product Name + Unit + Choose */}
                <div className="md:col-span-4 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {hasItem ? (
                      <>
                        <div className="font-semibold text-sm text-slate-900 truncate">
                          {displayName}
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[11px] text-slate-500">
                            {row.isCustom ? 'কাস্টম পণ্য' : row.product?.categoryName}
                          </span>
                          <select
                            value={row.unit}
                            onChange={(e) => handleEditUnit(row.rowId, e.target.value)}
                            className="px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-[11px] font-semibold text-slate-700"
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
                      </>
                    ) : (
                      <div className="text-sm text-slate-400 font-medium">
                        পণ্য বাছুন বা কাস্টম যোগ করুন
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveRowId(row.rowId)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      hasItem
                        ? 'border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                        : 'bg-blue-700 text-white hover:bg-blue-800'
                    }`}
                  >
                    {hasItem ? 'পরিবর্তন' : 'পণ্য বাছুন'}
                  </button>
                </div>

                {/* Editable Unit Price (only affects this invoice) */}
                <div className="md:col-span-2 flex md:justify-end items-center justify-between gap-2">
                  <span className="md:hidden text-xs font-semibold text-slate-600">দর (৳):</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    disabled={!hasItem}
                    value={hasItem ? (row.unitPrice === 0 ? '0' : row.unitPrice) : ''}
                    onChange={(e) => handleEditUnitPrice(row.rowId, e.target.value)}
                    placeholder="—"
                    className="w-32 md:w-full max-w-[115px] min-h-[44px] px-2.5 rounded-xl border border-slate-300 bg-white text-right text-sm font-bold font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:bg-slate-50"
                    aria-label="একক দর"
                  />
                </div>

                {/* Quantity Controls */}
                <div className="md:col-span-2 flex items-center justify-between md:justify-center gap-1.5">
                  <span className="md:hidden text-xs font-semibold text-slate-600">পরিমাণ:</span>
                  <div className="inline-flex items-center rounded-xl border border-slate-300 bg-white overflow-hidden">
                    <button
                      type="button"
                      disabled={!hasItem}
                      onClick={() => handleStepQty(row.rowId, -1)}
                      className="min-w-[40px] min-h-[44px] flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                      aria-label="পরিমাণ কমান"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      disabled={!hasItem}
                      value={row.quantity === 0 ? '' : row.quantity}
                      onChange={(e) => handleManualQty(row.rowId, e.target.value)}
                      className="w-14 min-h-[44px] text-center text-sm font-bold font-mono-num text-slate-900 focus:outline-none disabled:bg-slate-50"
                      aria-label="পরিমাণ"
                    />
                    <button
                      type="button"
                      disabled={!hasItem}
                      onClick={() => handleStepQty(row.rowId, 1)}
                      className="min-w-[40px] min-h-[44px] flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                      aria-label="পরিমাণ বাড়ান"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Subtotal */}
                <div className="md:col-span-2 flex md:block items-center justify-between">
                  <span className="md:hidden text-xs text-slate-500">টাকা:</span>
                  <div className="md:text-right font-mono-num text-sm font-bold text-blue-700">
                    {hasItem ? formatBDT(rowSubtotal) : '৳ ০'}
                  </div>
                </div>

                {/* Remove Button (Desktop) */}
                <div className="hidden md:flex md:col-span-1 justify-end">
                  <button
                    type="button"
                    onClick={() => handleRemoveRow(row.rowId)}
                    className="min-w-[38px] min-h-[38px] rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center cursor-pointer"
                    title="সারি মুছুন"
                    aria-label="সারি মুছুন"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleAddRow}
              className="min-h-[40px] px-4 rounded-xl border border-blue-300 bg-white hover:bg-blue-50 text-blue-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              নতুন সারি
            </button>
            <button
              type="button"
              onClick={() => setIsCustomModalOpen(true)}
              className="min-h-[40px] px-4 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              কাস্টম পণ্য যোগ
            </button>
          </div>
          <span className="text-xs text-slate-500">
            সক্রিয় পণ্য: <strong className="text-slate-900 font-mono-num">{toBnDigits(activeRows.length)}</strong>টি
          </span>
        </div>
      </div>

      {/* Totals with Discount & Optional Delivery Charge */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-end">
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ছাড় / ডিসকাউন্ট (৳, ঐচ্ছিক)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  placeholder="০"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ডেলিভারি চার্জ (৳, ঐচ্ছিক)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={deliveryChargeInput}
                  onChange={(e) => setDeliveryChargeInput(e.target.value)}
                  placeholder="০"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
            <p className="text-xs text-slate-500">
              সতর্কতা: সাধারণ ক্যালকুলেটর হিসাব অস্থায়ী — ডাটাবেসে সেভ হয় না। মূল পণ্যের দামও অপরিবর্তিত থাকে। স্থায়ী মেমো রাখতে "VIP মেমো হিসেবে সেভ" ব্যবহার করুন।
            </p>
          </div>

          <div className="bg-blue-50/70 rounded-2xl border border-blue-200/80 p-5 space-y-2">
            <div className="flex items-center justify-between text-sm text-slate-700">
              <span>মোট উপমোট (Subtotal)</span>
              <span className="font-mono-num font-semibold">{formatBDT(subtotal)}</span>
            </div>
            <div className="flex items-center justify-between text-sm text-slate-700">
              <span>ছাড় (-)</span>
              <span className="font-mono-num font-semibold text-slate-900">
                - {formatBDT(discountAmount)}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm text-slate-700">
              <span>ডেলিভারি চার্জ (+)</span>
              <span className="font-mono-num font-semibold text-slate-900">
                + {formatBDT(deliveryChargeAmount)}
              </span>
            </div>
            <div className="pt-2.5 border-t border-blue-200 flex items-center justify-between">
              <span className="text-base font-bold text-blue-900">সর্বমোট (Grand Total)</span>
              <span className="text-2xl sm:text-3xl font-bold text-blue-700 font-mono-num">
                {formatBDT(grandTotal)}
              </span>
            </div>
            <div className="pt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={activeRows.length === 0}
                onClick={() =>
                  onConvertToVipMemo({
                    rows: activeRows,
                    discount: discountAmount,
                    deliveryCharge: deliveryChargeAmount,
                  })
                }
                className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-blue-300 bg-white hover:bg-blue-50 disabled:opacity-50 text-blue-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <BookmarkPlus className="w-4 h-4" />
                VIP মেমো সেভ
              </button>
              <button
                type="button"
                onClick={() => setIsPrintOpen(true)}
                disabled={activeRows.length === 0}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                মেমো প্রিন্ট
              </button>
            </div>
          </div>
        </div>
      </div>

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
        onSavedToDb={(msg) => setScanMessage({ type: 'ok', text: msg })}
        onQueueOfflineProduct={onQueueOfflineProduct}
      />

      <BarcodeScannerModal
        isOpen={isQuickScanOpen}
        title="হিসাবে যোগ করতে বারকোড স্ক্যান করুন"
        settings={settings}
        onClose={() => setIsQuickScanOpen(false)}
        onScan={(code) => {
          setIsQuickScanOpen(false);
          addScannedProduct(code);
        }}
      />

      <PrintInvoiceModal
        isOpen={isPrintOpen}
        rows={rows}
        discount={discountAmount}
        deliveryCharge={deliveryChargeAmount}
        settings={settings}
        staffName={actor.name}
        autoPrintOnSave={autoPrintOnSave}
        onToggleAutoPrint={onToggleAutoPrint}
        onClose={() => setIsPrintOpen(false)}
      />
    </div>
  );
}
