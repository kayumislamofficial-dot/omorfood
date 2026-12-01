import { useEffect, useState } from 'react';
import { PackagePlus, PlusCircle, Save, X } from 'lucide-react';
import { formatBDT } from '../lib/format';
import { type OfflineProductInput } from '../lib/offlineDb';
import { createProduct, isTransientNetworkError } from '../services/storeService';
import {
  PRODUCT_UNITS,
  type AppActorRole,
  type Category,
  type Product,
} from '../types/store';

export interface CustomProductDraft {
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
}

interface CustomProductModalProps {
  isOpen: boolean;
  categories: Category[];
  canSaveToDatabase: boolean;
  canViewProfit?: boolean;
  isOnline: boolean;
  actor: { staffId: string; name: string; role: AppActorRole };
  onClose: () => void;
  onAddToInvoice: (draft: CustomProductDraft) => void;
  onSavedToDb?: (msg: string) => void;
  onQueueOfflineProduct?: (
    action: 'create' | 'update',
    input: OfflineProductInput,
    editingProduct: Product | null
  ) => Promise<void>;
}

export function CustomProductModal({
  isOpen,
  categories,
  canSaveToDatabase,
  canViewProfit = true,
  isOnline,
  actor,
  onClose,
  onAddToInvoice,
  onSavedToDb,
  onQueueOfflineProduct,
}: CustomProductModalProps) {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState<string>('পিস');
  const [unitPrice, setUnitPrice] = useState('');
  const [saveToDb, setSaveToDb] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setQuantity('1');
    setUnit('পিস');
    setUnitPrice('');
    setSaveToDb(false);
    setCategoryId(categories[0]?.id || '');
    setPurchasePrice('');
    setErrorMsg('');
  }, [isOpen, categories]);

  if (!isOpen) return null;

  const qtyNum = Math.max(0, Number(quantity) || 0);
  const priceNum = Math.max(0, Number(unitPrice) || 0);
  const totalPrice = qtyNum * priceNum;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanName = name.trim();
    if (!cleanName) {
      setErrorMsg('কাস্টম পণ্যের নাম লিখুন।');
      return;
    }
    if (qtyNum <= 0) {
      setErrorMsg('পরিমাণ অবশ্যই ০-এর বেশি হতে হবে।');
      return;
    }

    if (saveToDb) {
      if (!canSaveToDatabase) {
        setErrorMsg('আপনার অ্যাকাউন্টে মূল ডাটাবেসে পণ্য সেভ করার অনুমতি নেই।');
        return;
      }
      const cat = categories.find((c) => c.id === categoryId);
      if (!cat) {
        setErrorMsg('ডাটাবেসে সেভ করতে একটি ক্যাটাগরি নির্বাচন করুন।');
        return;
      }
      const productPayload: OfflineProductInput = {
        nameBn: cleanName,
        nameEn: '',
        barcode: '',
        purchasePrice: canViewProfit ? Math.max(0, Number(purchasePrice) || 0) : 0,
        sellingPrice: priceNum,
        categoryId: cat.id,
        categoryName: cat.nameBn,
        unit,
        hasStock: false,
        stockQty: 0,
        lowStockThreshold: 0,
        imageUrl: '',
      };

      setIsSaving(true);
      try {
        if ((!isOnline || !navigator.onLine) && onQueueOfflineProduct) {
          await onQueueOfflineProduct('create', productPayload, null);
          onSavedToDb?.(`"${cleanName}" অফলাইনে পণ্য তালিকায় সেভ হয়েছে (নেট চালু হলে অটো সিঙ্ক হবে)।`);
        } else {
          await createProduct(productPayload, actor);
          onSavedToDb?.(`"${cleanName}" মূল পণ্যের ডাটাবেসেও সংরক্ষিত হয়েছে।`);
        }
      } catch (err) {
        if (isTransientNetworkError(err) && onQueueOfflineProduct) {
          await onQueueOfflineProduct('create', productPayload, null);
          onSavedToDb?.(`"${cleanName}" অফলাইনে পণ্য তালিকায় সেভ হয়েছে (নেট চালু হলে অটো সিঙ্ক হবে)।`);
        } else {
          setErrorMsg(err instanceof Error ? err.message : 'ডাটাবেসে সেভ করা যায়নি।');
          setIsSaving(false);
          return;
        }
      }
      setIsSaving(false);
    }

    onAddToInvoice({
      name: cleanName,
      quantity: qtyNum,
      unit,
      unitPrice: priceNum,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 modal-backdrop-fast flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg sm:rounded-2xl rounded-t-3xl border border-slate-200 shadow-2xl overflow-hidden modal-sheet-fast">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-emerald-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
              <PackagePlus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">কাস্টম পণ্য যোগ করুন</h3>
              <p className="text-xs text-slate-500">
                ডাটাবেসে না থাকা যেকোনো পণ্য শুধু এই মেমোর জন্য যোগ করুন
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[38px] min-h-[38px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
            aria-label="বন্ধ করুন"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {errorMsg && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              পণ্যের নাম *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="যেমন: খোলা চিনি / বিশেষ প্যাকেজ"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              autoFocus
              required
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">পরিমাণ *</label>
              <input
                type="number"
                step="any"
                min="0.01"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-600"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">একক</label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full min-h-[44px] px-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {PRODUCT_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">দর (৳) *</label>
              <input
                type="number"
                step="any"
                min="0"
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                placeholder="০"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-600"
                required
              />
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">মোট টাকা (Total Price):</span>
            <span className="text-lg font-bold text-blue-700 font-mono-num">
              {formatBDT(totalPrice)}
            </span>
          </div>

          {canSaveToDatabase && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 space-y-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveToDb}
                  onChange={(e) => setSaveToDb(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-blue-700 cursor-pointer"
                />
                <div className="text-xs">
                  <span className="font-bold text-slate-900 block">
                    আলাদাভাবে মূল Product Database-এও সেভ করুন (ঐচ্ছিক)
                  </span>
                  <span className="text-slate-600">
                    টিক না দিলে এই পণ্যটি মূল ডাটাবেসে যুক্ত হবে না, শুধু এই ইনভয়েসে থাকবে।
                  </span>
                </div>
              </label>

              {saveToDb && (
                <div
                  className={`grid grid-cols-1 ${
                    canViewProfit ? 'sm:grid-cols-2' : ''
                  } gap-3 pt-2 border-t border-blue-200/70`}
                >
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      ক্যাটাগরি
                    </label>
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nameBn}
                        </option>
                      ))}
                    </select>
                  </div>
                  {canViewProfit && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        পাইকারি মূল্য (৳)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={purchasePrice}
                        onChange={(e) => setPurchasePrice(e.target.value)}
                        placeholder="০"
                        className="w-full min-h-[42px] px-2.5 rounded-lg border border-slate-300 text-xs font-bold font-mono-num bg-white"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold cursor-pointer"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {saveToDb ? <Save className="w-4 h-4" /> : <PlusCircle className="w-4 h-4" />}
              {isSaving ? 'সেভ হচ্ছে...' : 'মেমোতে যোগ করুন'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
