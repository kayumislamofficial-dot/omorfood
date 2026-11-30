import { Capacitor, registerPlugin } from '@capacitor/core';
import { type PrinterDeviceInfo, type ThermalPaperSize } from '../types/store';

export interface FastScannerPlugin {
  openScanner(options: {
    beepEnabled: boolean;
    vibrateEnabled: boolean;
  }): Promise<{ barcode: string; cancelled?: boolean }>;
}

export interface PosPrinterPlugin {
  listBluetoothPrinters(): Promise<{ printers: PrinterDeviceInfo[] }>;
  scanBluetoothPrinters(): Promise<{ printers: PrinterDeviceInfo[] }>;
  discoverWifiPrinters(options?: { port?: number }): Promise<{ printers: PrinterDeviceInfo[] }>;
  openBluetoothSettings(): Promise<{ opened: boolean }>;
  connectBluetooth(options: {
    address: string;
    name: string;
  }): Promise<{ connected: boolean; name: string; address: string; type: 'bluetooth' }>;
  connectWifi(options: {
    host: string;
    port: number;
    name?: string;
  }): Promise<{ connected: boolean; name: string; address: string; port: number; type: 'wifi' }>;
  getSavedPrinter(): Promise<{ printer: PrinterDeviceInfo | null }>;
  disconnectPrinter(): Promise<{ disconnected: boolean }>;
  printBitmapBase64(options: {
    base64Png: string;
    paperWidthMm: number;
  }): Promise<{ printed: boolean }>;
  printTestReceipt(options: {
    paperWidthMm: number;
    storeName: string;
  }): Promise<{ printed: boolean }>;
}

export interface StoreDatabasePlugin {
  syncProducts(options: { productsJson: string }): Promise<{ count: number }>;
  upsertVipCustomer(options: { customerJson: string }): Promise<{ saved: boolean }>;
  saveVipMemo(options: { memoJson: string }): Promise<{ saved: boolean }>;
  markMemoSynced(options: {
    id: string;
    driveFileId: string;
    driveFolderId: string;
    driveBackedUpAt: string;
  }): Promise<{ updated: boolean }>;
}

export const FastScannerNative = registerPlugin<FastScannerPlugin>('FastScanner');
export const PosPrinterNative = registerPlugin<PosPrinterPlugin>('PosPrinter');
export const StoreDatabaseNative = registerPlugin<StoreDatabasePlugin>('StoreDatabase');

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function paperSizeToMm(size: ThermalPaperSize): number {
  return size === '58mm' ? 58 : 80;
}

export function paperSizeToPxWidth(size: ThermalPaperSize): number {
  return size === '58mm' ? 384 : 576;
}
