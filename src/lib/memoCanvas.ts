import { jsPDF } from 'jspdf';
import {
  formatMemoDateOnlyBn,
  formatNumberBn,
  numberToBengaliWords,
  toBnDigits,
} from './format';
import {
  resolveStoreSettings,
  type StoreSettings,
  type ThermalPaperSize,
} from '../types/store';

export interface MemoRenderItem {
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
}

export interface MemoRenderData {
  memoNumber: string;
  dateIso?: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  items: MemoRenderItem[];
  subtotal: number;
  discount: number;
  deliveryCharge: number;
  grandTotal: number;
  staffName: string;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/);
  if (words.length === 0 || !text.trim()) return [''];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Generates a high-DPI Bengali/English Memo PDF Blob matching the reference OMAR FOOD layout
 * (NO "ক্যাশ মেমো" text anywhere, Manager 01742126366 separated from bKash/Nagad 01999057181).
 */
export function buildMemoPdfBlob(
  data: MemoRenderData,
  settings: StoreSettings | null
): Blob {
  const cfg = resolveStoreSettings(settings);
  const itemsPerPage = 16;
  const chunks: MemoRenderItem[][] = [];
  for (let i = 0; i < data.items.length; i += itemsPerPage) {
    chunks.push(data.items.slice(i, i + itemsPerPage));
  }
  if (chunks.length === 0) chunks.push([]);

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const W = 1240;
  const H = 1754;
  const BLUE = '#1E3A8A';
  const BLUE_SOFT = '#EFF6FF';

  chunks.forEach((pageItems, pageIdx) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    // Outer frame
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 3;
    ctx.strokeRect(48, 48, W - 96, H - 96);

    // Bismillah header
    ctx.fillStyle = BLUE;
    ctx.textAlign = 'center';
    ctx.font = '600 22px "Hind Siliguri", sans-serif';
    ctx.fillText('বিসমিল্লাহির রাহমানির রাহিম', W / 2, 92);

    // Top-left Motto Box (matching paper memo)
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 2;
    ctx.strokeRect(78, 114, 380, 148);
    ctx.font = '500 18px "Hind Siliguri", sans-serif';
    ctx.textAlign = 'left';
    const mottoLines = wrapLines(ctx, cfg.memoHeaderMotto, 354);
    mottoLines.slice(0, 5).forEach((ln, idx) => {
      ctx.fillText(ln, 92, 142 + idx * 25);
    });

    // Center-Right Store Title: OMAR FOOD / ওমর ফুড
    ctx.textAlign = 'center';
    ctx.font = '700 54px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      cfg.storeName.toUpperCase().includes('OMAR')
        ? `ওমর ফুড · ${cfg.storeName}`
        : `${cfg.storeName} · OMAR FOOD`,
      790,
      168
    );
    ctx.font = '600 26px "Hind Siliguri", sans-serif';
    ctx.fillText(cfg.storeAddress, 790, 208);

    // Contact numbers separated clearly (NO bKash/Nagad next to Manager 01742126366)
    ctx.font = '600 20px "Hind Siliguri", "JetBrains Mono", sans-serif';
    ctx.fillText(
      `${cfg.managerName} (${cfg.managerDesignation}): ${cfg.managerPhone}`,
      790,
      242
    );
    ctx.fillText(`${cfg.paymentLabel}: ${cfg.paymentNumber}`, 790, 270);

    // Customer Box
    const boxY = 296;
    const boxH = 128;
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(78, boxY, W - 156, boxH);
    ctx.beginPath();
    ctx.moveTo(78, boxY + 64);
    ctx.lineTo(W - 78, boxY + 64);
    ctx.moveTo(810, boxY);
    ctx.lineTo(810, boxY + boxH);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = BLUE;
    ctx.font = '700 23px "Hind Siliguri", sans-serif';
    ctx.fillText('নামঃ', 96, boxY + 41);
    ctx.fillText('ঠিকানাঃ', 96, boxY + 105);
    ctx.fillText('তারিখঃ', 828, boxY + 41);
    ctx.fillText('ফোনঃ', 828, boxY + 105);

    ctx.fillStyle = '#0F172A';
    ctx.font = '600 23px "Hind Siliguri", sans-serif';
    ctx.fillText(data.customerName || 'নগদ ক্রেতা', 175, boxY + 41);
    ctx.fillText(data.customerAddress || '—', 200, boxY + 105);
    ctx.fillText(formatMemoDateOnlyBn(data.dateIso), 920, boxY + 41);
    ctx.fillText(data.customerPhone || '—', 920, boxY + 105);

    // Memo Ref line above table
    ctx.textAlign = 'right';
    ctx.fillStyle = BLUE;
    ctx.font = '600 18px "Hind Siliguri", sans-serif';
    ctx.fillText(
      `মেমো নং: ${toBnDigits(data.memoNumber)}  |  পৃষ্ঠা ${toBnDigits(pageIdx + 1)}/${toBnDigits(chunks.length)}`,
      W - 78,
      boxY + boxH + 28
    );

    // Table matching reference: ক্র:নং | মালের বিবরণ | পরিমাণ | দর | টাকা
    const tblX = 78;
    const tblY = boxY + boxH + 40;
    const tblW = W - 156;
    const colWidths = [100, 500, 170, 150, tblW - 920];
    const rowH = 54;
    const headerH = 56;
    const displayRows = Math.max(pageItems.length, 15);
    const tblH = headerH + displayRows * rowH;

    // Header fill
    ctx.fillStyle = BLUE_SOFT;
    ctx.fillRect(tblX, tblY, tblW, headerH);

    // Table border & vertical dividers
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(tblX, tblY, tblW, tblH);

    let cx = tblX;
    for (let c = 0; c < colWidths.length - 1; c++) {
      cx += colWidths[c];
      ctx.beginPath();
      ctx.moveTo(cx, tblY);
      ctx.lineTo(cx, tblY + tblH);
      ctx.stroke();
    }

    // Header text
    const headers = ['ক্র:নং', 'মালের বিবরণ', 'পরিমাণ', 'দর', 'টাকা'];
    ctx.fillStyle = BLUE;
    ctx.font = '700 22px "Hind Siliguri", sans-serif';
    cx = tblX;
    headers.forEach((h, idx) => {
      ctx.textAlign = idx === 1 ? 'left' : 'center';
      const tx = idx === 1 ? cx + 18 : cx + colWidths[idx] / 2;
      ctx.fillText(h, tx, tblY + 37);
      cx += colWidths[idx];
    });

    // Horizontal lines & item rows
    for (let r = 0; r < displayRows; r++) {
      const yTop = tblY + headerH + r * rowH;
      ctx.strokeStyle = BLUE;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(tblX, yTop);
      ctx.lineTo(tblX + tblW, yTop);
      ctx.stroke();

      const item = pageItems[r];
      const serial = pageIdx * itemsPerPage + r + 1;
      const yText = yTop + 36;

      ctx.fillStyle = BLUE;
      ctx.font = '600 21px "Hind Siliguri", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(toBnDigits(serial), tblX + colWidths[0] / 2, yText);

      if (item) {
        ctx.fillStyle = '#0F172A';
        ctx.font = '600 21px "Hind Siliguri", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(item.name.slice(0, 44), tblX + colWidths[0] + 16, yText);

        ctx.textAlign = 'center';
        ctx.fillText(
          `${formatNumberBn(item.quantity)} ${item.unit}`,
          tblX + colWidths[0] + colWidths[1] + colWidths[2] / 2,
          yText
        );

        ctx.textAlign = 'right';
        ctx.fillText(
          formatNumberBn(item.unitPrice),
          tblX + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] - 14,
          yText
        );

        ctx.font = '700 21px "Hind Siliguri", sans-serif';
        ctx.fillText(formatNumberBn(item.totalPrice), tblX + tblW - 14, yText);
      }
    }

    // Bottom Summary Box on last page
    const sumY = tblY + tblH + 16;
    if (pageIdx === chunks.length - 1) {
      ctx.textAlign = 'left';
      ctx.fillStyle = BLUE;
      ctx.font = '600 22px "Hind Siliguri", sans-serif';
      const inWords = `কথায়: ${numberToBengaliWords(data.grandTotal)}`;
      const wordLines = wrapLines(ctx, inWords, 660);
      wordLines.slice(0, 2).forEach((ln, idx) => {
        ctx.fillText(ln, tblX, sumY + 36 + idx * 30);
      });

      // Right totals stack
      const totX = tblX + 680;
      const totW = tblW - 680;
      ctx.strokeStyle = BLUE;
      ctx.lineWidth = 2;
      let curY = sumY;
      const totRows: { label: string; value: string; bold?: boolean }[] = [
        { label: 'মোট', value: `${formatNumberBn(data.subtotal)} ৳` },
      ];
      if (data.discount > 0) {
        totRows.push({ label: 'ছাড়', value: `- ${formatNumberBn(data.discount)} ৳` });
      }
      if (data.deliveryCharge > 0) {
        totRows.push({ label: 'ডেলিভারি চার্জ', value: `+ ${formatNumberBn(data.deliveryCharge)} ৳` });
      }
      totRows.push({
        label: 'সর্বমোট =',
        value: `${formatNumberBn(data.grandTotal)} ৳`,
        bold: true,
      });

      totRows.forEach((tr) => {
        ctx.fillStyle = tr.bold ? BLUE_SOFT : '#FFFFFF';
        ctx.fillRect(totX, curY, totW, 42);
        ctx.strokeRect(totX, curY, totW, 42);
        ctx.fillStyle = tr.bold ? BLUE : '#0F172A';
        ctx.font = tr.bold ? '700 23px "Hind Siliguri", sans-serif' : '600 20px "Hind Siliguri", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(tr.label, totX + 14, curY + 29);
        ctx.textAlign = 'right';
        ctx.fillText(tr.value, totX + totW - 14, curY + 29);
        curY += 42;
      });
    }

    // Footer Signature & Motto Row (matching bottom of photo)
    const footY = H - 102;
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(88, footY - 28);
    ctx.lineTo(290, footY - 28);
    ctx.moveTo(W - 290, footY - 28);
    ctx.lineTo(W - 88, footY - 28);
    ctx.stroke();

    ctx.fillStyle = BLUE;
    ctx.font = '700 22px "Hind Siliguri", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('ক্রেতার স্বাক্ষর', 115, footY);

    ctx.textAlign = 'center';
    ctx.font = '600 18px "Hind Siliguri", sans-serif';
    ctx.fillText(cfg.memoFooterMotto, W / 2, footY - 4);

    ctx.textAlign = 'right';
    ctx.font = '700 22px "Hind Siliguri", sans-serif';
    ctx.fillText('বিক্রেতার স্বাক্ষর', W - 110, footY);

    const imgData = canvas.toDataURL('image/jpeg', 0.92);
    if (pageIdx > 0) pdf.addPage();
    pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  });

  return pdf.output('blob');
}

/**
 * Renders high-contrast monochrome thermal receipt PNG base64 (for 58mm=384px or 80mm=576px)
 * so ESC/POS printers render crisp Bengali Unicode without encoding bugs.
 */
export function buildThermalMemoPngBase64(
  data: MemoRenderData,
  settings: StoreSettings | null,
  overridePaper?: ThermalPaperSize
): string {
  const cfg = resolveStoreSettings(settings);
  const paper = overridePaper || cfg.paperSize;
  const width = paper === '58mm' ? 384 : 576;
  const pad = paper === '58mm' ? 10 : 14;
  const scale = paper === '58mm' ? 0.84 : 1;

  // Measure height first
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = width;
  tempCanvas.height = 2400;
  const mctx = tempCanvas.getContext('2d')!;
  mctx.font = `600 ${Math.round(18 * scale)}px "Hind Siliguri", sans-serif`;

  let estHeight = 320;
  for (const item of data.items) {
    const lines = wrapLines(mctx, item.name, width - pad * 2);
    estHeight += lines.length * Math.round(24 * scale) + Math.round(28 * scale);
  }
  estHeight += 280;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.max(460, estHeight);
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';

  let y = Math.round(22 * scale);

  const drawCenter = (text: string, size: number, bold = true) => {
    ctx.textAlign = 'center';
    ctx.font = `${bold ? 700 : 500} ${Math.round(size * scale)}px "Hind Siliguri", "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(text, width / 2, y);
    y += Math.round((size + 8) * scale);
  };

  const drawRule = (dash = false) => {
    ctx.lineWidth = 1.5;
    ctx.setLineDash(dash ? [6, 4] : []);
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(width - pad, y);
    ctx.stroke();
    ctx.setLineDash([]);
    y += Math.round(16 * scale);
  };

  drawCenter('বিসমিল্লাহির রাহমানির রাহিম', 16, false);
  drawCenter(
    cfg.storeName.toUpperCase().includes('OMAR')
      ? `ওমর ফুড (${cfg.storeName})`
      : `${cfg.storeName} (OMAR FOOD)`,
    28,
    true
  );
  drawCenter(cfg.storeAddress, 18, true);
  drawCenter(`${cfg.managerName} (${cfg.managerDesignation}): ${cfg.managerPhone}`, 16, true);
  drawCenter(`${cfg.paymentLabel}: ${cfg.paymentNumber}`, 16, true);
  y += 4;
  drawRule(false);

  ctx.textAlign = 'left';
  ctx.font = `600 ${Math.round(17 * scale)}px "Hind Siliguri", sans-serif`;
  ctx.fillText(`মেমো নং: ${toBnDigits(data.memoNumber)}`, pad, y);
  ctx.textAlign = 'right';
  ctx.fillText(`তারিখ: ${formatMemoDateOnlyBn(data.dateIso)}`, width - pad, y);
  y += Math.round(24 * scale);

  ctx.textAlign = 'left';
  ctx.fillText(`নাম: ${data.customerName || 'নগদ ক্রেতা'}`, pad, y);
  y += Math.round(23 * scale);
  if (data.customerPhone) {
    ctx.fillText(`ফোন: ${data.customerPhone}`, pad, y);
    y += Math.round(23 * scale);
  }
  if (data.customerAddress) {
    const addrLines = wrapLines(ctx, `ঠিকানা: ${data.customerAddress}`, width - pad * 2);
    addrLines.forEach((ln) => {
      ctx.fillText(ln, pad, y);
      y += Math.round(22 * scale);
    });
  }
  y += 4;
  drawRule(false);

  // Table header
  ctx.font = `700 ${Math.round(17 * scale)}px "Hind Siliguri", sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('ক্র:নং ও মালের বিবরণ', pad, y);
  ctx.textAlign = 'right';
  ctx.fillText('টাকা', width - pad, y);
  y += Math.round(20 * scale);
  drawRule(true);

  data.items.forEach((item, idx) => {
    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(18 * scale)}px "Hind Siliguri", sans-serif`;
    const itemLines = wrapLines(ctx, `${toBnDigits(idx + 1)}. ${item.name}`, width - pad * 2);
    itemLines.forEach((ln) => {
      ctx.fillText(ln, pad, y);
      y += Math.round(22 * scale);
    });

    ctx.font = `500 ${Math.round(17 * scale)}px "Hind Siliguri", sans-serif`;
    ctx.fillText(
      `   ${formatNumberBn(item.quantity)} ${item.unit} × ${formatNumberBn(item.unitPrice)}`,
      pad,
      y
    );
    ctx.textAlign = 'right';
    ctx.font = `700 ${Math.round(18 * scale)}px "Hind Siliguri", sans-serif`;
    ctx.fillText(`${formatNumberBn(item.totalPrice)} ৳`, width - pad, y);
    y += Math.round(26 * scale);
  });

  drawRule(false);

  const drawTotalRow = (label: string, val: string, big = false) => {
    ctx.font = `${big ? 700 : 600} ${Math.round((big ? 22 : 18) * scale)}px "Hind Siliguri", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(label, pad, y);
    ctx.textAlign = 'right';
    ctx.fillText(val, width - pad, y);
    y += Math.round((big ? 28 : 24) * scale);
  };

  drawTotalRow('মোট:', `${formatNumberBn(data.subtotal)} ৳`);
  if (data.discount > 0) drawTotalRow('ছাড়:', `- ${formatNumberBn(data.discount)} ৳`);
  if (data.deliveryCharge > 0) drawTotalRow('ডেলিভারি চার্জ:', `+ ${formatNumberBn(data.deliveryCharge)} ৳`);
  drawTotalRow('সর্বমোট =', `${formatNumberBn(data.grandTotal)} ৳`, true);

  ctx.textAlign = 'left';
  ctx.font = `600 ${Math.round(16 * scale)}px "Hind Siliguri", sans-serif`;
  wrapLines(ctx, `কথায়: ${numberToBengaliWords(data.grandTotal)}`, width - pad * 2).forEach((ln) => {
    ctx.fillText(ln, pad, y);
    y += Math.round(21 * scale);
  });

  y += 6;
  drawRule(true);

  ctx.textAlign = 'left';
  ctx.font = `600 ${Math.round(16 * scale)}px "Hind Siliguri", sans-serif`;
  ctx.fillText('ক্রেতার স্বাক্ষর', pad, y + 18);
  ctx.textAlign = 'right';
  ctx.fillText('বিক্রেতার স্বাক্ষর', width - pad, y + 18);
  y += Math.round(42 * scale);

  drawCenter(cfg.memoFooterMotto, 15, false);

  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = width;
  finalCanvas.height = Math.min(canvas.height, y + 12);
  const fctx = finalCanvas.getContext('2d')!;
  fctx.fillStyle = '#FFFFFF';
  fctx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);
  fctx.drawImage(canvas, 0, 0);

  return finalCanvas.toDataURL('image/png').split(',')[1] || '';
}
