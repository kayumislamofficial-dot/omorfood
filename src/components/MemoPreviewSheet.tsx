import { forwardRef } from 'react';
import {
  formatMemoDateOnlyBn,
  formatNumberBn,
  numberToBengaliWords,
  toBnDigits,
} from '../lib/format';
import { type MemoRenderData } from '../lib/memoCanvas';
import {
  resolveStoreSettings,
  type PrintLayoutMode,
  type StoreSettings,
  type ThermalPaperSize,
} from '../types/store';

interface MemoPreviewSheetProps {
  id?: string;
  memoData: MemoRenderData;
  settings: StoreSettings | null;
  layoutMode: PrintLayoutMode;
  paperWidth: ThermalPaperSize;
  /** Forces pure high-contrast #000000 black ink on #ffffff paper for crisp 80mm/58mm thermal bitmap capture */
  highContrastBw?: boolean;
}

export const MemoPreviewSheet = forwardRef<HTMLDivElement, MemoPreviewSheetProps>(
  function MemoPreviewSheet(
    { id, memoData, settings, layoutMode, paperWidth, highContrastBw = false },
    ref
  ) {
    const cfg = resolveStoreSettings(settings);

    const storeTitleDisplay = cfg.storeName.toUpperCase().includes('OMAR')
      ? `ওমর ফুড · ${cfg.storeName}`
      : `${cfg.storeName} · OMAR FOOD`;

    const displayRowCount = Math.max(
      memoData.items.length,
      layoutMode === 'a4' ? 12 : memoData.items.length
    );

    const inkPrimary = highContrastBw ? '#000000' : '#1e3a8a';
    const inkBody = highContrastBw ? '#000000' : '#0f172a';
    const headerFill = highContrastBw ? '#f3f4f6' : '#eff6ff';
    const isThermal = layoutMode === 'thermal';

    return (
      <div
        ref={ref}
        id={id}
        style={{
          backgroundColor: '#ffffff',
          color: inkBody,
          borderColor: inkPrimary,
          height: 'auto',
          overflow: 'visible',
          boxSizing: 'border-box',
        }}
        className={`mx-auto bg-white border-2 shadow-sm ${
          isThermal
            ? `thermal-mode ${
                paperWidth === '58mm' ? 'thermal-58 w-[264px]' : 'thermal-80 w-[384px]'
              } p-3 text-[12px]`
            : 'w-full max-w-[780px] p-5 sm:p-8 text-sm'
        }`}
      >
        {/* Top Bismillah Line */}
        <div
          style={{ color: inkPrimary }}
          className="text-center font-semibold text-xs mb-2"
        >
          বিসমিল্লাহির রাহমানির রাহিম
        </div>

        {!isThermal ? (
          <div className="grid grid-cols-12 gap-3 items-stretch mb-3">
            {/* Top-left bordered Motto Box from paper memo */}
            <div
              style={{ borderColor: inkPrimary, color: inkPrimary }}
              className="col-span-5 border-2 p-2.5 text-[11px] leading-relaxed font-medium flex items-center"
            >
              {cfg.memoHeaderMotto}
            </div>

            {/* Store Name + Address + Separated Contacts */}
            <div className="col-span-7 text-center flex flex-col justify-center">
              <h1
                style={{ color: inkPrimary }}
                className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight"
              >
                {storeTitleDisplay}
              </h1>
              <p style={{ color: inkPrimary }} className="text-sm font-semibold mt-0.5">
                {cfg.storeAddress}
              </p>
              <div className="mt-1.5 space-y-0.5 text-xs font-mono-num">
                <div style={{ color: inkBody }} className="font-bold">
                  {cfg.managerName} ({cfg.managerDesignation}): {cfg.managerPhone}
                </div>
                <div style={{ color: inkPrimary }} className="font-semibold">
                  {cfg.paymentLabel}: {cfg.paymentNumber}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div
            style={{ borderColor: inkPrimary }}
            className="text-center border-b-2 pb-2 mb-2"
          >
            <h1 style={{ color: inkPrimary }} className="text-xl font-bold leading-snug">
              {storeTitleDisplay}
            </h1>
            <p style={{ color: inkPrimary }} className="text-xs font-semibold">
              {cfg.storeAddress}
            </p>
            <p style={{ color: inkBody }} className="text-xs font-bold font-mono-num mt-0.5">
              {cfg.managerName} ({cfg.managerDesignation}): {cfg.managerPhone}
            </p>
            <p style={{ color: inkPrimary }} className="text-xs font-bold font-mono-num">
              {cfg.paymentLabel}: {cfg.paymentNumber}
            </p>
          </div>
        )}

        {/* Customer Box */}
        <div
          style={{ borderColor: inkPrimary }}
          className={`border-2 mb-2 ${
            isThermal ? 'text-xs' : 'grid grid-cols-12 text-xs'
          }`}
        >
          {!isThermal ? (
            <>
              <div
                style={{ borderColor: inkPrimary }}
                className="col-span-7 border-r-2"
              >
                <div
                  style={{ borderColor: inkPrimary }}
                  className="px-2.5 py-1.5 flex gap-1.5 border-b"
                >
                  <span style={{ color: inkPrimary }} className="font-bold shrink-0">
                    নামঃ
                  </span>
                  <span style={{ color: inkBody }} className="font-semibold break-words">
                    {memoData.customerName || 'নগদ ক্রেতা'}
                  </span>
                </div>
                <div className="px-2.5 py-1.5 flex gap-1.5">
                  <span style={{ color: inkPrimary }} className="font-bold shrink-0">
                    ঠিকানাঃ
                  </span>
                  <span style={{ color: inkBody }} className="break-words">
                    {memoData.customerAddress || '—'}
                  </span>
                </div>
              </div>
              <div className="col-span-5">
                <div
                  style={{ borderColor: inkPrimary }}
                  className="px-2.5 py-1.5 flex gap-1.5 border-b"
                >
                  <span style={{ color: inkPrimary }} className="font-bold shrink-0">
                    তারিখঃ
                  </span>
                  <span style={{ color: inkBody }} className="font-mono-num">
                    {formatMemoDateOnlyBn(memoData.dateIso)}
                  </span>
                </div>
                <div className="px-2.5 py-1.5 flex gap-1.5">
                  <span style={{ color: inkPrimary }} className="font-bold shrink-0">
                    ফোনঃ
                  </span>
                  <span style={{ color: inkBody }} className="font-mono-num">
                    {memoData.customerPhone || '—'}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div>
              <div
                style={{ borderColor: inkPrimary }}
                className="px-2 py-1 flex justify-between gap-2 border-b font-semibold"
              >
                <span style={{ color: inkPrimary }} className="font-bold">
                  মেমো: {toBnDigits(memoData.memoNumber)}
                </span>
                <span className="font-mono-num">{formatMemoDateOnlyBn(memoData.dateIso)}</span>
              </div>
              <div
                style={{ borderColor: inkPrimary }}
                className={`px-2 py-1 font-semibold ${
                  memoData.customerPhone || memoData.customerAddress ? 'border-b' : ''
                }`}
              >
                <span style={{ color: inkPrimary }} className="font-bold">
                  নামঃ{' '}
                </span>
                <span>{memoData.customerName || 'নগদ ক্রেতা'}</span>
              </div>
              {memoData.customerPhone && (
                <div
                  style={{ borderColor: inkPrimary }}
                  className={`px-2 py-1 font-mono-num font-semibold ${
                    memoData.customerAddress ? 'border-b' : ''
                  }`}
                >
                  <span style={{ color: inkPrimary }} className="font-bold">
                    ফোনঃ{' '}
                  </span>
                  <span>{memoData.customerPhone}</span>
                </div>
              )}
              {memoData.customerAddress && (
                <div className="px-2 py-1 font-semibold">
                  <span style={{ color: inkPrimary }} className="font-bold">
                    ঠিকানাঃ{' '}
                  </span>
                  <span>{memoData.customerAddress}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {!isThermal && (
          <div
            style={{ color: inkPrimary }}
            className="flex justify-between text-[11px] font-semibold mb-1.5 px-0.5"
          >
            <span>প্রস্তুতকারক: {memoData.staffName}</span>
            <span className="font-mono-num">মেমো নং: {toBnDigits(memoData.memoNumber)}</span>
          </div>
        )}

        {/* Table matching exact paper memo columns: ক্র:নং | মালের বিবরণ | পরিমাণ | দর | টাকা */}
        <table
          style={{ borderColor: inkPrimary }}
          className="w-full border-2 border-collapse"
        >
          <thead>
            <tr
              style={{
                backgroundColor: headerFill,
                color: inkPrimary,
                borderColor: inkPrimary,
              }}
              className="border-b-2"
            >
              <th
                style={{ borderColor: inkPrimary }}
                className="py-1.5 px-1 text-center font-bold border-r w-8"
              >
                ক্র:নং
              </th>
              <th
                style={{ borderColor: inkPrimary }}
                className="py-1.5 px-1.5 text-left font-bold border-r"
              >
                মালের বিবরণ
              </th>
              <th
                style={{ borderColor: inkPrimary }}
                className="py-1.5 px-1 text-center font-bold border-r whitespace-nowrap"
              >
                পরিমাণ
              </th>
              <th
                style={{ borderColor: inkPrimary }}
                className="py-1.5 px-1 text-right font-bold border-r whitespace-nowrap"
              >
                দর
              </th>
              <th className="py-1.5 px-1.5 text-right font-bold whitespace-nowrap">টাকা</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: displayRowCount }).map((_, idx) => {
              const item = memoData.items[idx];
              return (
                <tr
                  key={idx}
                  style={{ borderColor: inkPrimary }}
                  className="border-b h-7"
                >
                  <td
                    style={{ color: inkPrimary, borderColor: inkPrimary }}
                    className="py-1 px-1 text-center font-mono-num border-r font-semibold"
                  >
                    {toBnDigits(idx + 1)}
                  </td>
                  <td
                    style={{ color: inkBody, borderColor: inkPrimary }}
                    className="py-1 px-1.5 border-r font-semibold"
                  >
                    {item ? item.name : ''}
                  </td>
                  <td
                    style={{ color: inkBody, borderColor: inkPrimary }}
                    className="py-1 px-1 text-center font-mono-num whitespace-nowrap border-r font-semibold"
                  >
                    {item ? `${formatNumberBn(item.quantity)} ${item.unit}` : ''}
                  </td>
                  <td
                    style={{ color: inkBody, borderColor: inkPrimary }}
                    className="py-1 px-1 text-right font-mono-num whitespace-nowrap border-r font-semibold"
                  >
                    {item ? formatNumberBn(item.unitPrice) : ''}
                  </td>
                  <td
                    style={{ color: inkBody }}
                    className="py-1 px-1.5 text-right font-bold font-mono-num whitespace-nowrap"
                  >
                    {item ? formatNumberBn(item.totalPrice) : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Totals & In Words */}
        <div
          className={`mt-2.5 flex justify-between gap-2 items-start ${
            isThermal ? 'flex-col' : 'flex-col sm:flex-row gap-3'
          }`}
        >
          <div style={{ color: inkPrimary }} className="text-xs font-semibold pt-1">
            <span>কথায়: </span>
            <span style={{ color: inkBody }}>{numberToBengaliWords(memoData.grandTotal)}</span>
          </div>

          <div
            style={{ borderColor: inkPrimary }}
            className={`border-2 text-xs ${isThermal ? 'w-full' : 'w-full sm:w-64'}`}
          >
            <div
              style={{ borderColor: inkPrimary }}
              className="px-2.5 py-1 flex justify-between border-b"
            >
              <span style={{ color: inkPrimary }} className="font-semibold">
                মোট
              </span>
              <span className="font-mono-num font-semibold">
                {formatNumberBn(memoData.subtotal)} ৳
              </span>
            </div>
            {memoData.discount > 0 && (
              <div
                style={{ borderColor: inkPrimary }}
                className="px-2.5 py-1 flex justify-between border-b"
              >
                <span style={{ color: inkPrimary }} className="font-semibold">
                  ছাড়
                </span>
                <span className="font-mono-num font-semibold">
                  - {formatNumberBn(memoData.discount)} ৳
                </span>
              </div>
            )}
            {memoData.deliveryCharge > 0 && (
              <div
                style={{ borderColor: inkPrimary }}
                className="px-2.5 py-1 flex justify-between border-b"
              >
                <span style={{ color: inkPrimary }} className="font-semibold">
                  ডেলিভারি চার্জ
                </span>
                <span className="font-mono-num font-semibold">
                  + {formatNumberBn(memoData.deliveryCharge)} ৳
                </span>
              </div>
            )}
            <div
              style={{ backgroundColor: headerFill, color: inkPrimary }}
              className="px-2.5 py-1.5 flex justify-between text-sm font-bold"
            >
              <span>সর্বমোট =</span>
              <span className="font-mono-num">{formatNumberBn(memoData.grandTotal)} ৳</span>
            </div>
          </div>
        </div>

        {/* Bottom Signatures + Footer Motto matching paper memo */}
        <div
          style={{ color: inkPrimary }}
          className="mt-7 pt-2 flex items-end justify-between gap-2 text-xs font-bold"
        >
          <div
            style={{ borderColor: inkPrimary }}
            className="border-t pt-1 px-1.5 text-center shrink-0"
          >
            ক্রেতার স্বাক্ষর
          </div>
          <div
            style={{ borderColor: inkPrimary }}
            className="text-[10px] font-semibold text-center px-2 py-0.5 rounded-full border leading-tight"
          >
            {cfg.memoFooterMotto}
          </div>
          <div
            style={{ borderColor: inkPrimary }}
            className="border-t pt-1 px-1.5 text-center shrink-0"
          >
            বিক্রেতার স্বাক্ষর
          </div>
        </div>
      </div>
    );
  }
);
