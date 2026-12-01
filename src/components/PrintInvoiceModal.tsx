import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Bluetooth,
  BluetoothConnected,
  Download,
  FileText,
  Printer,
  Receipt,
  RefreshCw,
  Smartphone,
  Unplug,
  X,
} from 'lucide-react';
import {
  disconnectAnyPrinter,
  getCachedPrinterStatus,
  isWebBluetoothSupported,
  printCapturedThermalMemo,
  refreshSavedPrinterStatus,
  setActiveNativeSavedPrinter,
  setupWebBluetoothPrinter,
  subscribePrinterStatus,
  type BluetoothPrinterStatus,
} from '../lib/bluetoothPrinter';
import { toBnDigits } from '../lib/format';
import { buildMemoPdfBlob, type MemoRenderData } from '../lib/memoCanvas';
import { isAndroidNative, PosPrinterNative } from '../lib/nativeBridge';
import {
  resolveStoreSettings,
  type CalculatorRow,
  type PrintLayoutMode,
  type PrinterDeviceInfo,
  type StoreSettings,
  type ThermalPaperSize,
  type VipMemo,
} from '../types/store';
import { MemoPreviewSheet } from './MemoPreviewSheet';

interface PrintInvoiceModalProps {
  isOpen: boolean;
  rows?: CalculatorRow[];
  discount?: number;
  deliveryCharge?: number;
  vipMemo?: VipMemo | null;
  customerInfo?: { name: string; address: string; phone: string };
  settings: StoreSettings | null;
  staffName: string;
  autoPrintOnSave?: boolean;
  onToggleAutoPrint?: (enabled: boolean) => void;
  onPrinted?: (printedAtIso: string) => void;
  onClose: () => void;
}

export function PrintInvoiceModal({
  isOpen,
  rows = [],
  discount = 0,
  deliveryCharge = 0,
  vipMemo = null,
  customerInfo,
  settings,
  staffName,
  autoPrintOnSave = false,
  onToggleAutoPrint,
  onPrinted,
  onClose,
}: PrintInvoiceModalProps) {
  const cfg = resolveStoreSettings(settings);
  const [layoutMode, setLayoutMode] = useState<PrintLayoutMode>('a4');
  const [paperWidth, setPaperWidth] = useState<ThermalPaperSize>(cfg.paperSize);
  const [tempBuyerName, setTempBuyerName] = useState('');
  const [tempBuyerAddress, setTempBuyerAddress] = useState('');
  const [tempBuyerPhone, setTempBuyerPhone] = useState('');
  const [printerStatus, setPrinterStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [isThermalPrinting, setIsThermalPrinting] = useState(false);

  // Unified Bluetooth Setup & Status State
  const [btStatus, setBtStatus] = useState<BluetoothPrinterStatus>(() => getCachedPrinterStatus());
  const [showBtSetup, setShowBtSetup] = useState(false);
  const [isBtBusy, setIsBtBusy] = useState(false);
  const [nativeDevices, setNativeDevices] = useState<PrinterDeviceInfo[]>([]);

  const [livePrintedAtIso, setLivePrintedAtIso] = useState<string>(
    () => vipMemo?.lastPrintedAt || new Date().toISOString()
  );

  const thermalCaptureRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const unsub = subscribePrinterStatus(() => {
      setBtStatus(getCachedPrinterStatus());
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setLivePrintedAtIso(vipMemo?.lastPrintedAt || new Date().toISOString());
    void refreshSavedPrinterStatus().then(setBtStatus);
  }, [isOpen, vipMemo?.id, vipMemo?.lastPrintedAt]);

  const now = useMemo(() => new Date(), [isOpen]);
  const generatedSlipNo = useMemo(() => {
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return `OMR-${hh}${mm}${ss}`;
  }, [now]);

  const memoData: MemoRenderData = useMemo(() => {
    if (vipMemo) {
      return {
        memoNumber: vipMemo.memoNumber,
        dateIso: vipMemo.memoDateIso,
        printedAtIso: livePrintedAtIso,
        customerName: vipMemo.customerName,
        customerAddress: vipMemo.customerAddress,
        customerPhone: vipMemo.customerPhone,
        items: vipMemo.items,
        subtotal: vipMemo.subtotal,
        discount: vipMemo.discount,
        deliveryCharge: vipMemo.deliveryCharge,
        grandTotal: vipMemo.grandTotal,
        staffName: vipMemo.staffName,
      };
    }

    const items = rows
      .filter((r) => (r.isCustom ? r.customName.trim().length > 0 : r.product !== null) && r.quantity > 0)
      .map((r) => {
        const name = r.isCustom ? r.customName.trim() : r.product!.nameBn;
        const unitPrice = Math.max(0, Number(r.unitPrice) || 0);
        const qty = Math.max(0, Number(r.quantity) || 0);
        return {
          name,
          quantity: qty,
          unit: r.unit || r.product?.unit || 'পিস',
          unitPrice,
          totalPrice: unitPrice * qty,
        };
      });

    const subtotal = items.reduce((sum, it) => sum + it.totalPrice, 0);
    const safeDiscount = Math.max(0, Math.min(subtotal, discount));
    const safeDelivery = Math.max(0, deliveryCharge);
    const grandTotal = Math.max(0, subtotal - safeDiscount + safeDelivery);

    return {
      memoNumber: generatedSlipNo,
      dateIso: now.toISOString(),
      printedAtIso: livePrintedAtIso,
      customerName: tempBuyerName.trim() || customerInfo?.name || '',
      customerAddress: tempBuyerAddress.trim() || customerInfo?.address || '',
      customerPhone: tempBuyerPhone.trim() || customerInfo?.phone || '',
      items,
      subtotal,
      discount: safeDiscount,
      deliveryCharge: safeDelivery,
      grandTotal,
      staffName,
    };
  }, [
    vipMemo,
    rows,
    discount,
    deliveryCharge,
    generatedSlipNo,
    now,
    livePrintedAtIso,
    tempBuyerName,
    tempBuyerAddress,
    tempBuyerPhone,
    customerInfo,
    staffName,
  ]);

  if (!isOpen) return null;

  const stampLivePrintTime = (): MemoRenderData => {
    const nowIso = new Date().toISOString();
    flushSync(() => {
      setLivePrintedAtIso(nowIso);
    });
    onPrinted?.(nowIso);
    return {
      ...memoData,
      printedAtIso: nowIso,
    };
  };

  const handleSystemPrint = () => {
    stampLivePrintTime();
    window.print();
  };

  const handleDownloadPdf = () => {
    const stampedData = stampLivePrintTime();
    const blob = buildMemoPdfBlob(stampedData, settings);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `OMAR_FOOD_Memo_${stampedData.memoNumber}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleConnectWebBluetooth = async () => {
    setPrinterStatus(null);
    setIsBtBusy(true);
    try {
      const info = await setupWebBluetoothPrinter();
      setBtStatus(getCachedPrinterStatus());
      setShowBtSetup(false);
      setPrinterStatus({
        type: 'ok',
        text: `Web Bluetooth প্রিন্টার "${info.name}" সংযুক্ত ও সেভ হয়েছে!`,
      });
    } catch (err) {
      setPrinterStatus({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Web Bluetooth প্রিন্টার সংযুক্ত করা যায়নি।',
      });
    } finally {
      setIsBtBusy(false);
    }
  };

  const handleLoadNativePairedOrScan = async (scanNew: boolean) => {
    setPrinterStatus(null);
    if (!isAndroidNative()) {
      await handleConnectWebBluetooth();
      return;
    }
    setIsBtBusy(true);
    try {
      const res = scanNew
        ? await PosPrinterNative.scanBluetoothPrinters()
        : await PosPrinterNative.listBluetoothPrinters();
      setNativeDevices(res.printers || []);
      if (!res.printers || res.printers.length === 0) {
        setPrinterStatus({
          type: 'err',
          text: scanNew
            ? 'কাছাকাছি কোনো Bluetooth প্রিন্টার পাওয়া যায়নি। প্রিন্টারটি চালু আছে কিনা দেখুন।'
            : 'কোনো Paired Bluetooth প্রিন্টার পাওয়া যায়নি। "নতুন স্ক্যান" চাপুন অথবা ফোনের Bluetooth সেটিংস থেকে Pair করুন।',
        });
      }
    } catch (err) {
      setPrinterStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bluetooth ডিভাইস খোঁজা যায়নি।',
      });
    } finally {
      setIsBtBusy(false);
    }
  };

  const handleSelectNativeDevice = async (device: PrinterDeviceInfo) => {
    setPrinterStatus(null);
    setIsBtBusy(true);
    try {
      await PosPrinterNative.connectBluetooth({ address: device.address, name: device.name });
      await setActiveNativeSavedPrinter({ ...device, mode: 'native-spp' });
      setBtStatus(getCachedPrinterStatus());
      setShowBtSetup(false);
      setPrinterStatus({
        type: 'ok',
        text: `Bluetooth SPP প্রিন্টার "${device.name}" (${paperWidth}) সংযুক্ত ও সেভ হয়েছে!`,
      });
    } catch (err) {
      setPrinterStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bluetooth প্রিন্টারে সংযোগ পাওয়া যায়নি।',
      });
    } finally {
      setIsBtBusy(false);
    }
  };

  const handleDisconnectPrinter = async () => {
    setIsBtBusy(true);
    try {
      await disconnectAnyPrinter();
      setBtStatus(getCachedPrinterStatus());
      setPrinterStatus({
        type: 'ok',
        text: 'Bluetooth প্রিন্টার সংযোগ বিচ্ছিন্ন করা হয়েছে।',
      });
    } finally {
      setIsBtBusy(false);
    }
  };

  const handleThermalPrint = async () => {
    setPrinterStatus(null);
    if (!btStatus.connected) {
      // If browser without any connected Bluetooth printer, open Bluetooth setup or allow system print
      if (!isAndroidNative() && !isWebBluetoothSupported()) {
        stampLivePrintTime();
        setLayoutMode('thermal');
        setTimeout(() => window.print(), 80);
        return;
      }
      setShowBtSetup(true);
      setPrinterStatus({
        type: 'err',
        text: 'আগে নিচের "Bluetooth Printer Setup" থেকে আপনার 80mm প্রিন্টার সংযুক্ত করুন।',
      });
      return;
    }

    setIsThermalPrinting(true);
    try {
      const stampedData = stampLivePrintTime();
      const result = await printCapturedThermalMemo(
        thermalCaptureRef.current,
        paperWidth,
        stampedData,
        settings
      );
      setPrinterStatus({
        type: 'ok',
        text: `${result.printerName} (${result.transport}, ${paperWidth})-এ বাংলা মেমো ইমেজ সফলভাবে প্রিন্ট হয়েছে।`,
      });
    } catch (err) {
      setPrinterStatus({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'POS প্রিন্টারে প্রিন্ট করা যায়নি। প্রিন্টারটি চালু ও সংযুক্ত আছে কিনা দেখুন।',
      });
    } finally {
      setIsThermalPrinting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 modal-backdrop-fast flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white sm:rounded-2xl rounded-t-3xl border border-slate-200 shadow-2xl max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden modal-sheet-fast">
        {/* Top Controls (Hidden on Print) */}
        <div className="no-print px-3.5 sm:px-5 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 bg-slate-50">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                {vipMemo
                  ? `VIP মেমো প্রিন্ট (${toBnDigits(vipMemo.memoNumber)})`
                  : 'OMAR FOOD মেমো প্রিভিউ ও প্রিন্ট'}
              </h3>
              {/* Connected / Disconnected Status Badge */}
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                  btStatus.connected
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-300'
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
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {vipMemo
                ? 'সংরক্ষিত VIP কাস্টমার মেমো — রিপ্রিন্ট ও PDF ডাউনলোডের জন্য প্রস্তুত'
                : 'সাধারণ হিসাব (ডাটাবেসে সেভ হয় না)'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Bluetooth Printer Setup Button */}
            <button
              type="button"
              onClick={() => {
                setShowBtSetup((v) => !v);
                if (!showBtSetup && isAndroidNative() && nativeDevices.length === 0) {
                  void handleLoadNativePairedOrScan(false);
                }
              }}
              className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] transition-transform ${
                btStatus.connected
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-blue-300 bg-white text-blue-800 hover:bg-blue-50'
              }`}
            >
              {btStatus.connected ? (
                <BluetoothConnected className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Bluetooth className="w-3.5 h-3.5 text-blue-700" />
              )}
              Bluetooth Setup
            </button>

            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
              <button
                type="button"
                onClick={() => setLayoutMode('a4')}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  layoutMode === 'a4'
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                মেমো
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('thermal')}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  layoutMode === 'thermal'
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                {paperWidth}
              </button>
            </div>

            <select
              value={paperWidth}
              onChange={(e) => setPaperWidth(e.target.value as ThermalPaperSize)}
              aria-label="থার্মাল পেপার সাইজ"
              className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
            >
              <option value="80mm">80mm</option>
              <option value="58mm">58mm</option>
            </select>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={memoData.items.length === 0}
              className="min-h-[42px] px-3 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] transition-transform"
            >
              <Download className="w-3.5 h-3.5" />
              PDF
            </button>

            <button
              type="button"
              onClick={() => void handleThermalPrint()}
              disabled={memoData.items.length === 0 || isThermalPrinting}
              className="min-h-[42px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] transition-transform"
            >
              <Smartphone className="w-3.5 h-3.5" />
              {isThermalPrinting ? 'প্রিন্ট হচ্ছে...' : 'POS প্রিন্ট'}
            </button>

            <button
              type="button"
              onClick={handleSystemPrint}
              disabled={memoData.items.length === 0}
              className="min-h-[42px] px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] transition-transform"
            >
              <Printer className="w-3.5 h-3.5" />
              প্রিন্ট
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-w-[42px] min-h-[42px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 flex items-center justify-center cursor-pointer ml-auto sm:ml-0"
              aria-label="বন্ধ করুন"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Auto-Print on Save Strip */}
        {onToggleAutoPrint && (
          <div className="no-print px-4 sm:px-5 py-2 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-slate-600">
              <strong className="text-slate-900">Auto-Print on Save:</strong> চালু থাকলে নতুন VIP
              মেমো সেভ করার সাথে সাথে পপআপ ছাড়াই Bluetooth প্রিন্টারে প্রিন্ট হবে।
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoPrintOnSave}
              onClick={() => onToggleAutoPrint(!autoPrintOnSave)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full font-bold transition-colors cursor-pointer ${
                autoPrintOnSave
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
              }`}
            >
              <span>{autoPrintOnSave ? 'Auto-Print ON' : 'Auto-Print OFF'}</span>
              <span
                className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                  autoPrintOnSave ? 'bg-emerald-800 justify-end' : 'bg-slate-400 justify-start'
                }`}
              >
                <span className="w-3 h-3 rounded-full bg-white block" />
              </span>
            </button>
          </div>
        )}

        {/* Collapsible Bluetooth Setup Drawer (Supports Web Bluetooth BLE + Android Serial SPP) */}
        {showBtSetup && (
          <div className="no-print px-4 sm:px-5 py-3.5 border-b border-blue-200 bg-blue-50/70 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-blue-950 flex items-center gap-1.5">
                <Bluetooth className="w-4 h-4 text-blue-700" />
                Bluetooth 80mm POS প্রিন্টার সেটআপ (একবার সেভ করলেই স্বয়ংক্রিয়ভাবে মনে রাখবে)
              </div>
              {btStatus.connected && (
                <button
                  type="button"
                  onClick={() => void handleDisconnectPrinter()}
                  disabled={isBtBusy}
                  className="px-2.5 py-1 rounded-lg bg-white border border-red-200 text-red-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  সংযোগ বিচ্ছিন্ন
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isWebBluetoothSupported() && (
                <button
                  type="button"
                  onClick={() => void handleConnectWebBluetooth()}
                  disabled={isBtBusy}
                  className="min-h-[38px] px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Bluetooth className="w-3.5 h-3.5" />
                  {isBtBusy ? 'খোঁজা হচ্ছে...' : 'Web Bluetooth (BLE) প্রিন্টার খুঁজুন'}
                </button>
              )}

              {isAndroidNative() && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleLoadNativePairedOrScan(false)}
                    disabled={isBtBusy}
                    className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <BluetoothConnected className="w-3.5 h-3.5" />
                    Paired Bluetooth (SPP)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLoadNativePairedOrScan(true)}
                    disabled={isBtBusy}
                    className="min-h-[38px] px-3.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isBtBusy ? 'animate-spin' : ''}`} />
                    নতুন Bluetooth স্ক্যান
                  </button>
                </>
              )}
            </div>

            {nativeDevices.length > 0 && (
              <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-40 overflow-y-auto">
                {nativeDevices.map((dev) => (
                  <div
                    key={dev.address}
                    className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{dev.name}</div>
                      <div className="text-[11px] font-mono-num text-slate-500">{dev.address}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSelectNativeDevice(dev)}
                      disabled={isBtBusy}
                      className="px-3 py-1.5 rounded-lg bg-blue-700 text-white font-semibold cursor-pointer"
                    >
                      সংযুক্ত করুন
                    </button>
                  </div>
                ))}
              </div>
            )}

            {!isWebBluetoothSupported() && !isAndroidNative() && (
              <p className="text-[11px] text-amber-800">
                এই ব্রাউজারে সরাসরি Web Bluetooth API নেই। Android ফোনে Chrome ব্রাউজার অথবা OMAR
                FOOD APK অ্যাপ থেকে Bluetooth 80mm প্রিন্টার সংযুক্ত করা যাবে।
              </p>
            )}
          </div>
        )}

        {printerStatus && (
          <div
            className={`no-print px-5 py-2.5 text-xs font-semibold border-b ${
              printerStatus.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            {printerStatus.text}
          </div>
        )}

        {/* Quick Optional Buyer Inputs for Temporary Calculator Prints */}
        {!vipMemo && (
          <div className="no-print px-4 sm:px-5 py-2.5 border-b border-slate-100 bg-white grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={tempBuyerName}
              onChange={(e) => setTempBuyerName(e.target.value)}
              placeholder="ক্রেতার নাম (ঐচ্ছিক)"
              className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <input
              type="text"
              value={tempBuyerAddress}
              onChange={(e) => setTempBuyerAddress(e.target.value)}
              placeholder="ঠিকানা (ঐচ্ছিক)"
              className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <input
              type="tel"
              value={tempBuyerPhone}
              onChange={(e) => setTempBuyerPhone(e.target.value)}
              placeholder="ফোন নম্বর (ঐচ্ছিক)"
              className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-mono-num focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        )}

        {/* Printable Sheet Preview: block container prevents flex viewport height stretching & outer border clipping */}
        <div className="flex-1 overflow-y-auto bg-slate-100 p-3 sm:p-6 block">
          <MemoPreviewSheet
            id="omor-print-root"
            memoData={memoData}
            settings={settings}
            layoutMode={layoutMode}
            paperWidth={paperWidth}
          />
        </div>

        {/* Hidden high-contrast B&W 80mm/58mm capture sheet used by html2canvas for POS thermal printing */}
        <div
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 pointer-events-none select-none bg-white"
        >
          <MemoPreviewSheet
            ref={thermalCaptureRef}
            memoData={memoData}
            settings={settings}
            layoutMode="thermal"
            paperWidth={paperWidth}
            highContrastBw
          />
        </div>
      </div>
    </div>
  );
}
