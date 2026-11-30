import html2canvas from 'html2canvas';
import { buildThermalMemoPngBase64, type MemoRenderData } from './memoCanvas';
import { isAndroidNative, paperSizeToMm, PosPrinterNative } from './nativeBridge';
import { saveOfflineKey } from './offlineDb';
import {
  type PrinterDeviceInfo,
  type StoreSettings,
  type ThermalPaperSize,
} from '../types/store';

// Standard ESC/POS BLE GATT thermal printer service UUIDs (covers Xprinter, Rongta, ZJiang, Sunmi, Gprinter, Hoin, HM-10, Nordic UART)
const BLE_PRINTER_SERVICE_UUIDS: string[] = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000af30-0000-1000-8000-00805f9b34fb',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  '00001800-0000-1000-8000-00805f9b34fb',
  '00001801-0000-1000-8000-00805f9b34fb',
];

export interface BluetoothPrinterStatus {
  connected: boolean;
  savedPrinter: PrinterDeviceInfo | null;
  transport: 'native-spp' | 'native-wifi' | 'web-bluetooth' | 'none';
}

interface BleNavigatorDevice {
  id: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<BleGattServer>;
    disconnect: () => void;
  };
  addEventListener: (event: string, listener: () => void) => void;
}

interface BleGattServer {
  connected: boolean;
  getPrimaryServices: () => Promise<BleGattService[]>;
}

interface BleGattService {
  uuid: string;
  getCharacteristics: () => Promise<BleGattCharacteristic[]>;
}

interface BleGattCharacteristic {
  uuid: string;
  properties: {
    write: boolean;
    writeWithoutResponse: boolean;
  };
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      filters?: { namePrefix?: string; services?: string[] }[];
      optionalServices?: string[];
    }) => Promise<BleNavigatorDevice>;
    getDevices?: () => Promise<BleNavigatorDevice[]>;
  };
}

let activeBleDevice: BleNavigatorDevice | null = null;
let activeBleChar: BleGattCharacteristic | null = null;
let cachedSavedPrinter: PrinterDeviceInfo | null = null;
const statusListeners = new Set<() => void>();

function notifyListeners() {
  statusListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribePrinterStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as NavigatorWithBluetooth;
  return Boolean(nav.bluetooth && typeof nav.bluetooth.requestDevice === 'function');
}

export function getCachedPrinterStatus(): BluetoothPrinterStatus {
  if (activeBleDevice?.gatt?.connected && activeBleChar) {
    return {
      connected: true,
      savedPrinter: cachedSavedPrinter || {
        type: 'bluetooth',
        mode: 'web-bluetooth',
        name: activeBleDevice.name || 'Bluetooth POS Printer',
        address: activeBleDevice.id,
      },
      transport: 'web-bluetooth',
    };
  }

  if (isAndroidNative() && cachedSavedPrinter) {
    return {
      connected: true,
      savedPrinter: cachedSavedPrinter,
      transport: cachedSavedPrinter.type === 'wifi' ? 'native-wifi' : 'native-spp',
    };
  }

  return {
    connected: false,
    savedPrinter: cachedSavedPrinter,
    transport: 'none',
  };
}

export async function refreshSavedPrinterStatus(
  fallbackOfflinePrinter?: PrinterDeviceInfo | null
): Promise<BluetoothPrinterStatus> {
  if (fallbackOfflinePrinter && !cachedSavedPrinter) {
    cachedSavedPrinter = fallbackOfflinePrinter;
  }

  if (isAndroidNative()) {
    try {
      const res = await PosPrinterNative.getSavedPrinter();
      cachedSavedPrinter = res?.printer || null;
      notifyListeners();
      return getCachedPrinterStatus();
    } catch {
      // fall back to local cached info
    }
  }

  // Try silent reconnect via Web Bluetooth getDevices() if a web-bluetooth printer was previously saved
  if (
    cachedSavedPrinter?.mode === 'web-bluetooth' &&
    (!activeBleDevice || !activeBleDevice.gatt?.connected)
  ) {
    await trySilentReconnectWebBluetooth(cachedSavedPrinter.address).catch(() => {});
  }

  notifyListeners();
  return getCachedPrinterStatus();
}

async function resolveWritableCharacteristic(server: BleGattServer): Promise<BleGattCharacteristic> {
  const services = await server.getPrimaryServices();
  let fallbackChar: BleGattCharacteristic | null = null;

  for (const svc of services) {
    try {
      const chars = await svc.getCharacteristics();
      for (const c of chars) {
        if (c.properties.writeWithoutResponse) {
          return c;
        }
        if (c.properties.write && !fallbackChar) {
          fallbackChar = c;
        }
      }
    } catch {
      // skip protected GATT services (0x1800 / 0x1801)
    }
  }

  if (!fallbackChar) {
    throw new Error(
      'এই Bluetooth প্রিন্টারে কোনো লেখাযোগ্য Print Channel পাওয়া যায়নি। Android APK মোডে Classic Bluetooth (SPP) ব্যবহার করুন।'
    );
  }
  return fallbackChar;
}

async function bindBleDevice(device: BleNavigatorDevice): Promise<PrinterDeviceInfo> {
  if (!device.gatt) {
    throw new Error('এই ডিভাইসে GATT সংযোগ সমর্থিত নয়।');
  }
  const server = await device.gatt.connect();
  const writable = await resolveWritableCharacteristic(server);

  activeBleDevice = device;
  activeBleChar = writable;

  device.addEventListener('gattserverdisconnected', () => {
    if (activeBleDevice?.id === device.id) {
      activeBleChar = null;
      notifyListeners();
    }
  });

  const info: PrinterDeviceInfo = {
    type: 'bluetooth',
    mode: 'web-bluetooth',
    name: device.name || 'Bluetooth Thermal Printer',
    address: device.id,
  };
  cachedSavedPrinter = info;
  await saveOfflineKey('savedPrinter', info);
  notifyListeners();
  return info;
}

export async function trySilentReconnectWebBluetooth(targetAddress?: string): Promise<boolean> {
  const nav = navigator as NavigatorWithBluetooth;
  if (!nav.bluetooth?.getDevices) return false;
  try {
    const devices = await nav.bluetooth.getDevices();
    const match = targetAddress
      ? devices.find((d) => d.id === targetAddress)
      : devices[0];
    if (!match) return false;
    await bindBleDevice(match);
    return true;
  } catch {
    return false;
  }
}

export async function setupWebBluetoothPrinter(): Promise<PrinterDeviceInfo> {
  if (!isWebBluetoothSupported()) {
    throw new Error(
      'এই ব্রাউজারে Web Bluetooth চালু নেই। Android Chrome ব্রাউজার অথবা OMAR FOOD Android APK ব্যবহার করুন।'
    );
  }

  const nav = navigator as NavigatorWithBluetooth;
  const device = await nav.bluetooth!.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_PRINTER_SERVICE_UUIDS,
  });

  return bindBleDevice(device);
}

export async function setActiveNativeSavedPrinter(device: PrinterDeviceInfo | null): Promise<void> {
  cachedSavedPrinter = device;
  await saveOfflineKey('savedPrinter', device);
  notifyListeners();
}

export async function disconnectAnyPrinter(): Promise<void> {
  if (activeBleDevice?.gatt?.connected) {
    try {
      activeBleDevice.gatt.disconnect();
    } catch {
      // ignore
    }
  }
  activeBleDevice = null;
  activeBleChar = null;
  cachedSavedPrinter = null;

  if (isAndroidNative()) {
    await PosPrinterNative.disconnectPrinter().catch(() => {});
  }
  await saveOfflineKey('savedPrinter', null);
  notifyListeners();
}

/**
 * Captures the live 80mm (576px) or 58mm (384px) receipt DOM node as a crisp
 * 1-bit high-contrast Black & White image + ESC/POS GS v 0 raster command buffer.
 * Falls back cleanly to canvas synthesis if html2canvas encounters a host limitation.
 */
export async function captureElementToMonochromeEscPos(
  element: HTMLElement | null,
  paperSize: ThermalPaperSize,
  fallbackData: MemoRenderData,
  settings: StoreSettings | null
): Promise<{ base64Png: string; escPosBytes: Uint8Array; widthPx: number }> {
  const targetWidth = paperSize === '58mm' ? 384 : 576;

  let sourceCanvas: HTMLCanvasElement | null = null;

  if (element) {
    try {
      if (typeof document !== 'undefined' && 'fonts' in document) {
        await document.fonts.ready.catch(() => {});
      }
      sourceCanvas = await html2canvas(element, {
        backgroundColor: '#ffffff',
        scale: 2,
        useCORS: true,
        logging: false,
        windowWidth: element.scrollWidth || targetWidth,
        windowHeight: element.scrollHeight || 1200,
        onclone: (clonedDoc) => {
          // Sanitize Tailwind v4 oklch/oklab rules in cloned stylesheets so html2canvas never fails to parse CSS colors
          const styleSheets = clonedDoc.querySelectorAll('style');
          styleSheets.forEach((styleTag) => {
            if (
              styleTag.textContent &&
              (styleTag.textContent.includes('oklch') || styleTag.textContent.includes('oklab'))
            ) {
              styleTag.textContent = styleTag.textContent
                .replace(/oklch\([^)]*\)/g, '#000000')
                .replace(/oklab\([^)]*\)/g, '#000000');
            }
          });
        },
      });
    } catch {
      sourceCanvas = null;
    }
  }

  let bwCanvas: HTMLCanvasElement;

  if (sourceCanvas && sourceCanvas.width > 0 && sourceCanvas.height > 0) {
    const scaleFactor = targetWidth / sourceCanvas.width;
    const targetHeight = Math.max(120, Math.round(sourceCanvas.height * scaleFactor));

    bwCanvas = document.createElement('canvas');
    bwCanvas.width = targetWidth;
    bwCanvas.height = targetHeight;
    const ctx = bwCanvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, 0, 0, targetWidth, targetHeight);

    // High-contrast 1-bit monochrome thresholding so Bengali typography & borders print solidly
    const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
    const px = imgData.data;
    for (let i = 0; i < px.length; i += 4) {
      const lum = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
      const bw = lum < 190 ? 0 : 255;
      px[i] = bw;
      px[i + 1] = bw;
      px[i + 2] = bw;
      px[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  } else {
    // High-contrast fallback canvas renderer
    const fallbackPng = buildThermalMemoPngBase64(fallbackData, settings, paperSize);
    const escPosBytes = await pngBase64ToEscPos(fallbackPng, targetWidth);
    return { base64Png: fallbackPng, escPosBytes, widthPx: targetWidth };
  }

  const base64Png = bwCanvas.toDataURL('image/png').split(',')[1] || '';
  const escPosBytes = canvasToEscPosBytes(bwCanvas);
  return { base64Png, escPosBytes, widthPx: targetWidth };
}

async function pngBase64ToEscPos(base64Png: string, targetWidth: number): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = targetWidth;
      c.height = Math.max(100, Math.round((img.height * targetWidth) / Math.max(1, img.width)));
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve(canvasToEscPosBytes(c));
    };
    img.onerror = () => resolve(new Uint8Array([0x1b, 0x40]));
    img.src = `data:image/png;base64,${base64Png}`;
  });
}

function canvasToEscPosBytes(canvas: HTMLCanvasElement): Uint8Array {
  const width = canvas.width;
  const height = canvas.height;
  const widthBytes = Math.ceil(width / 8);
  const ctx = canvas.getContext('2d')!;
  const pixels = ctx.getImageData(0, 0, width, height).data;

  const chunks: number[] = [];
  // ESC @ (Reset printer)
  chunks.push(0x1b, 0x40);

  // Send raster image in bands of 200 rows so printer buffer never overflows
  const bandHeight = 200;
  for (let startY = 0; startY < height; startY += bandHeight) {
    const rows = Math.min(bandHeight, height - startY);
    const xL = widthBytes & 0xff;
    const xH = (widthBytes >> 8) & 0xff;
    const yL = rows & 0xff;
    const yH = (rows >> 8) & 0xff;

    // GS v 0 m xL xH yL yH (raster bit image normal density m=0)
    chunks.push(0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH);

    for (let y = 0; y < rows; y++) {
      const rowOffset = (startY + y) * width;
      for (let byteIdx = 0; byteIdx < widthBytes; byteIdx++) {
        let byteVal = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = byteIdx * 8 + bit;
          if (x < width) {
            const idx = (rowOffset + x) * 4;
            const lum = pixels[idx] * 0.299 + pixels[idx + 1] * 0.587 + pixels[idx + 2] * 0.114;
            if (lum < 180) {
              byteVal |= 0x80 >> bit;
            }
          }
        }
        chunks.push(byteVal);
      }
    }
  }

  // Feed 4 lines + partial paper cut
  chunks.push(0x1b, 0x64, 0x04);
  chunks.push(0x1d, 0x56, 0x42, 0x00);
  return new Uint8Array(chunks);
}

async function writeBleBytesChunked(
  char: BleGattCharacteristic,
  bytes: Uint8Array
): Promise<void> {
  const writeSlice = async (slice: Uint8Array) => {
    const buffer = slice.slice().buffer;
    if (char.properties.writeWithoutResponse && char.writeValueWithoutResponse) {
      await char.writeValueWithoutResponse(buffer);
    } else if (char.writeValueWithResponse) {
      await char.writeValueWithResponse(buffer);
    } else if (char.writeValue) {
      await char.writeValue(buffer);
    } else {
      throw new Error('Bluetooth print write method unavailable');
    }
  };

  let chunkSize = 100;
  let offset = 0;
  while (offset < bytes.length) {
    const end = Math.min(offset + chunkSize, bytes.length);
    const slice = bytes.subarray(offset, end);
    try {
      await writeSlice(slice);
      offset = end;
      await new Promise((r) => setTimeout(r, 14));
    } catch (err) {
      if (chunkSize > 20) {
        chunkSize = 20;
      } else {
        throw err;
      }
    }
  }
}

export async function printCapturedThermalMemo(
  element: HTMLElement | null,
  paperSize: ThermalPaperSize,
  fallbackData: MemoRenderData,
  settings: StoreSettings | null
): Promise<{ printerName: string; transport: string }> {
  // Attempt transparent Web Bluetooth reconnect if saved earlier in Web mode
  if (
    !activeBleChar &&
    cachedSavedPrinter?.mode === 'web-bluetooth' &&
    isWebBluetoothSupported()
  ) {
    await trySilentReconnectWebBluetooth(cachedSavedPrinter.address).catch(() => {});
  }

  const { base64Png, escPosBytes } = await captureElementToMonochromeEscPos(
    element,
    paperSize,
    fallbackData,
    settings
  );

  // 1. Prefer active Web Bluetooth BLE connection if paired
  if (activeBleDevice?.gatt?.connected && activeBleChar) {
    await writeBleBytesChunked(activeBleChar, escPosBytes);
    return {
      printerName: activeBleDevice.name || cachedSavedPrinter?.name || 'Bluetooth Printer',
      transport: 'Web Bluetooth',
    };
  }

  // 2. Native Capacitor Android Classic Bluetooth SPP / Wi-Fi Socket
  if (isAndroidNative()) {
    const saved = await PosPrinterNative.getSavedPrinter();
    if (saved?.printer) {
      await PosPrinterNative.printBitmapBase64({
        base64Png,
        paperWidthMm: paperSizeToMm(paperSize),
      });
      return {
        printerName: saved.printer.name,
        transport: saved.printer.type === 'wifi' ? 'Wi-Fi' : 'Bluetooth SPP',
      };
    }
  }

  throw new Error(
    'কোনো Bluetooth বা Wi-Fi প্রিন্টার সংযুক্ত নেই। উপরের "Bluetooth Printer Setup" বাটন থেকে আপনার প্রিন্টার সংযুক্ত করুন।'
  );
}
