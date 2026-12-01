const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatNumberBn(value: number, decimals?: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const formatted =
    typeof decimals === 'number'
      ? safe.toLocaleString('en-US', {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        })
      : safe.toLocaleString('en-US', {
          maximumFractionDigits: 2,
        });
  return toBnDigits(formatted);
}

export function formatBDT(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const hasFraction = Math.abs(safe % 1) > 0.001;
  const formatted = safe.toLocaleString('en-US', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `৳ ${toBnDigits(formatted)}`;
}

export function normalizeBarcode(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_\-.]/g, '');
}

export function isValidBarcodeFormat(barcode: string): boolean {
  if (!barcode) return true;
  return /^[a-zA-Z0-9_\-.]{1,64}$/.test(barcode);
}

export function normalizePhone(raw: string): string {
  const trimmed = raw
    .replace(/[০-৯]/g, (ch) => String('০১২৩৪৫৬৭৮৯'.indexOf(ch)))
    .replace(/[^\d+]/g, '');
  if (trimmed.startsWith('+880')) {
    return `0${trimmed.slice(4)}`;
  }
  if (trimmed.startsWith('880') && trimmed.length >= 13) {
    return `0${trimmed.slice(3)}`;
  }
  return trimmed.replace(/\+/g, '');
}

export function buildSearchKeywords(nameBn: string, nameEn: string, barcode: string): string {
  const combined = `${nameBn.trim()} ${nameEn.trim()} ${barcode.trim()}`.toLowerCase().trim();
  return combined.slice(0, 300) || 'product';
}

export function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  return trimmed.startsWith('https://') || trimmed.startsWith('/assets/');
}

export function formatBnDateTime(ts: unknown): string {
  let date: Date | null = null;
  if (ts && typeof ts === 'object' && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === 'number' || typeof ts === 'string') {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }

  if (!date) return 'এখনই';

  return new Intl.DateTimeFormat('bn-BD', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatMemoDateOnlyBn(ts: unknown): string {
  let date: Date | null = null;
  if (ts && typeof ts === 'object' && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === 'number' || typeof ts === 'string') {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  const safe = date || new Date();
  const dd = String(safe.getDate()).padStart(2, '0');
  const mm = String(safe.getMonth() + 1).padStart(2, '0');
  const yyyy = String(safe.getFullYear());
  return toBnDigits(`${dd}/${mm}/${yyyy}`);
}

export function formatMemoDateTimeBn(ts: unknown): string {
  let date: Date | null = null;
  if (ts && typeof ts === 'object' && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === 'number' || typeof ts === 'string') {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  const safe = date || new Date();
  const dd = String(safe.getDate()).padStart(2, '0');
  const mm = String(safe.getMonth() + 1).padStart(2, '0');
  const yyyy = String(safe.getFullYear());
  const h24 = safe.getHours();
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  const hh = String(h12).padStart(2, '0');
  const min = String(safe.getMinutes()).padStart(2, '0');
  const sec = String(safe.getSeconds()).padStart(2, '0');
  return `${toBnDigits(`${dd}/${mm}/${yyyy}, ${hh}:${min}:${sec}`)} ${ampm}`;
}

const BN_NUM_WORDS: Record<number, string> = {
  0: 'শূন্য',
  1: 'এক', 2: 'দুই', 3: 'তিন', 4: 'চার', 5: 'পাঁচ', 6: 'ছয়', 7: 'সাত', 8: 'আট', 9: 'নয়', 10: 'দশ',
  11: 'এগারো', 12: 'বারো', 13: 'তেরো', 14: 'চৌদ্দ', 15: 'পনেরো', 16: 'ষোলো', 17: 'সতেরো', 18: 'আঠারো', 19: 'উনিশ', 20: 'বিশ',
  21: 'একুশ', 22: 'বাইশ', 23: 'তেইশ', 24: 'চব্বিশ', 25: 'পঁচিশ', 26: 'ছাব্বিশ', 27: 'সাতাশ', 28: 'আটাশ', 29: 'ঊনত্রিশ', 30: 'ত্রিশ',
  31: 'একত্রিশ', 32: 'বত্রিশ', 33: 'তেত্রিশ', 34: 'চৌত্রিশ', 35: 'পঁয়ত্রিশ', 36: 'ছত্রিশ', 37: 'সাঁইত্রিশ', 38: 'আটত্রিশ', 39: 'ঊনচল্লিশ', 40: 'চল্লিশ',
  41: 'একচল্লিশ', 42: 'বিয়াল্লিশ', 43: 'তেতাল্লিশ', 44: 'চুয়াল্লিশ', 45: 'পঁয়তাল্লিশ', 46: 'ছেচল্লিশ', 47: 'সাতচল্লিশ', 48: 'আটচল্লিশ', 49: 'ঊনপঞ্চাশ', 50: 'পঞ্চাশ',
  51: 'একান্ন', 52: 'বায়ান্ন', 53: 'তিপ্পান্ন', 54: 'চুয়ান্ন', 55: 'পঞ্চান্ন', 56: 'ছাপ্পান্ন', 57: 'সাতান্ন', 58: 'আটান্ন', 59: 'ঊনষাট', 60: 'ষাট',
  61: 'একষট্টি', 62: 'বাষট্টি', 63: 'তেষট্টি', 64: 'চৌষট্টি', 65: 'পঁয়ষট্টি', 66: 'ছেষট্টি', 67: 'সাতষট্টি', 68: 'আটষট্টি', 69: 'ঊনসত্তর', 70: 'সত্তর',
  71: 'একাত্তর', 72: 'বাহাত্তর', 73: 'তিয়াত্তর', 74: 'চুয়াত্তর', 75: 'পঁচাত্তর', 76: 'ছিয়াত্তর', 77: 'সাতাত্তর', 78: 'আটাত্তর', 79: 'ঊনআশি', 80: 'আশি',
  81: 'একাশি', 82: 'বিরাশি', 83: 'তিরাশি', 84: 'চুরাশি', 85: 'পঁচাশি', 86: 'ছিয়াশি', 87: 'সাতাশি', 88: 'আটাশি', 89: 'ঊননব্বই', 90: 'নব্বই',
  91: 'একানব্বই', 92: 'বিরানব্বই', 93: 'তিরানব্বই', 94: 'চুরানব্বই', 95: 'পঁচানব্বই', 96: 'ছিয়ানব্বই', 97: 'সাতানব্বই', 98: 'আটানব্বই', 99: 'নিরানব্বই',
};

function twoDigitBn(n: number): string {
  return BN_NUM_WORDS[n] || toBnDigits(n);
}

function upTo999Bn(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (hundreds > 0) {
    parts.push(`${twoDigitBn(hundreds)} শত`);
  }
  if (rem > 0) {
    parts.push(twoDigitBn(rem));
  }
  return parts.join(' ');
}

export function numberToBengaliWords(amount: number): string {
  const whole = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0));
  if (whole === 0) return 'শূন্য টাকা মাত্র';

  const parts: string[] = [];
  let n = whole;

  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  if (crore > 0) parts.push(`${upTo999Bn(crore)} কোটি`);

  const lakh = Math.floor(n / 100000);
  n %= 100000;
  if (lakh > 0) parts.push(`${twoDigitBn(lakh)} লক্ষ`);

  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (thousand > 0) parts.push(`${twoDigitBn(thousand)} হাজার`);

  if (n > 0) parts.push(upTo999Bn(n));

  return `${parts.join(' ')} টাকা মাত্র`;
}
