import firebaseConfig from '../../firebase-applet-config.json';
import { normalizePhone } from './format';
import { buildMemoPdfBlob } from './memoCanvas';
import { type StoreSettings, type VipCustomer, type VipMemo } from '../types/store';

const FULL_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const DRIVE_SCOPE =
  'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive';
const DEFAULT_FOLDER_NAME = 'OMAR FOOD VIP Memos';
const VIP_DB_FILENAME = 'omar_food_vip_database.json';

// Access token kept strictly in JS memory (never persisted to localStorage/sessionStorage)
let inMemoryAccessToken: string | null = null;
let grantedScopes: string[] = [];
let tokenExpiresAt = 0;
let cachedFolderKey: string | null = null;
let cachedFolderId: string | null = null;
let cachedFolderName: string | null = null;
let cachedDbFileId: string | null = null;
let gsiLoadPromise: Promise<void> | null = null;

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GoogleDriveErrorBody {
  error?: {
    code?: number;
    message?: string;
    errors?: { reason?: string; message?: string }[];
  };
}

export interface DriveVipDatabaseSnapshot {
  version: number;
  updatedAt: string;
  customers: VipCustomer[];
  memos: VipMemo[];
}

export interface DriveFolderInfo {
  folderId: string;
  folderName: string;
  canWrite: boolean;
}

export class DriveActionError extends Error {
  enableUrl?: string;
  projectId?: string;
  reason?: string;
  rawMessage?: string;

  constructor(
    message: string,
    opts?: {
      enableUrl?: string;
      projectId?: string;
      reason?: string;
      rawMessage?: string;
    }
  ) {
    super(message);
    this.name = 'DriveActionError';
    this.enableUrl = opts?.enableUrl;
    this.projectId = opts?.projectId;
    this.reason = opts?.reason;
    this.rawMessage = opts?.rawMessage;
  }
}

export function getConfiguredGcpProjectInfo(): { projectId: string; projectNumber: string } {
  const cfg = firebaseConfig as { projectId?: string; oAuthClientId?: string; messagingSenderId?: string };
  const projectId = cfg.projectId || 'gen-lang-client-0501666328';
  const clientNum = cfg.oAuthClientId?.split('-')[0] || cfg.messagingSenderId || '';
  return { projectId, projectNumber: clientNum };
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            include_granted_scopes?: boolean;
            callback: (resp: GoogleTokenResponse) => void;
            error_callback?: (err: { type?: string }) => void;
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        };
      };
    };
  }
}

export function isDriveConnectedInMemory(): boolean {
  return Boolean(inMemoryAccessToken && Date.now() < tokenExpiresAt - 15000);
}

export function hasFullDriveScope(): boolean {
  return grantedScopes.includes(FULL_DRIVE_SCOPE);
}

export function invalidateDriveFolderCache(): void {
  cachedFolderKey = null;
  cachedFolderId = null;
  cachedFolderName = null;
  cachedDbFileId = null;
}

export function disconnectDriveMemory(): void {
  inMemoryAccessToken = null;
  grantedScopes = [];
  tokenExpiresAt = 0;
  invalidateDriveFolderCache();
}

/**
 * Extracts a Google Drive folder ID from common share links or raw folder IDs:
 * - https://drive.google.com/drive/folders/<ID>?usp=sharing
 * - https://drive.google.com/drive/u/0/folders/<ID>?usp=drive_link
 * - https://drive.google.com/drive/mobile/folders/<ID>
 * - https://drive.google.com/folderview?id=<ID>
 * - https://drive.google.com/open?id=<ID>
 * - Raw folder ID
 */
export function extractDriveFolderId(folderUrlOrId?: string | null): string | null {
  const cleaned = (folderUrlOrId || '').trim().replace(/^["']+|["']+$/g, '');
  if (!cleaned) return null;

  let decoded = cleaned;
  try {
    decoded = decodeURIComponent(cleaned);
  } catch {
    decoded = cleaned;
  }

  for (const candidate of [cleaned, decoded]) {
    const folderMatch = candidate.match(/\/folders\/([a-zA-Z0-9_-]{10,128})/);
    if (folderMatch?.[1]) {
      return folderMatch[1];
    }

    const idParamMatch = candidate.match(/[?&]id=([a-zA-Z0-9_-]{10,128})/);
    if (idParamMatch?.[1]) {
      return idParamMatch[1];
    }
  }

  if (/^[a-zA-Z0-9_-]{10,128}$/.test(cleaned)) {
    return cleaned;
  }

  return null;
}

function looksLikeDriveFileLink(folderUrlOrId?: string | null): boolean {
  const raw = (folderUrlOrId || '').trim();
  return /\/file\/d\/[a-zA-Z0-9_-]+/.test(raw);
}

function loadGsiScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gsiLoadPromise) return gsiLoadPromise;

  gsiLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gsiLoadPromise = null;
      reject(new Error('Google Identity script load failed'));
    };
    document.head.appendChild(script);
  });
  return gsiLoadPromise;
}

function requestTokenOnce(
  clientId: string,
  promptMode: '' | 'consent' | 'select_account consent'
): Promise<GoogleTokenResponse> {
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    return Promise.reject(new Error('Google OAuth লাইব্রেরি লোড হয়নি।'));
  }

  return new Promise<GoogleTokenResponse>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      include_granted_scopes: true,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(
            new Error(
              resp.error_description || resp.error || 'Google Drive অনুমতি পাওয়া যায়নি।'
            )
          );
          return;
        }
        resolve(resp);
      },
      error_callback: () => {
        reject(new Error('Google Drive সংযোগ বাতিল করা হয়েছে বা পপআপ ব্লক হয়েছে।'));
      },
    });
    client.requestAccessToken({ prompt: promptMode });
  });
}

export async function connectGoogleDrive(
  interactive = true,
  forceAccountSwitch = false
): Promise<string> {
  if (!forceAccountSwitch && isDriveConnectedInMemory() && inMemoryAccessToken && hasFullDriveScope()) {
    return inMemoryAccessToken;
  }
  if (!interactive) {
    throw new Error('DRIVE_NOT_CONNECTED');
  }
  if (!navigator.onLine) {
    throw new Error('Google Drive ব্যবহারের জন্য ইন্টারনেট সংযোগ প্রয়োজন।');
  }

  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
  if (!clientId) {
    throw new Error('OAuth Client ID কনফিগার করা নেই।');
  }

  await loadGsiScript();

  if (forceAccountSwitch) {
    disconnectDriveMemory();
  }

  let resp = await requestTokenOnce(
    clientId,
    forceAccountSwitch ? 'select_account consent' : ''
  );

  // If Google silently returned an older restricted token without full `drive` scope
  // (for example, cached from earlier `drive.file`-only consent), re-prompt with consent so shared folder links work.
  const scopes = (resp.scope || '').split(/\s+/).filter(Boolean);
  if (scopes.length > 0 && !scopes.includes(FULL_DRIVE_SCOPE)) {
    resp = await requestTokenOnce(clientId, 'consent');
  }

  inMemoryAccessToken = resp.access_token || null;
  grantedScopes = (resp.scope || '').split(/\s+/).filter(Boolean);
  const expiresSec = Number(resp.expires_in) || 3500;
  tokenExpiresAt = Date.now() + expiresSec * 1000;

  if (!inMemoryAccessToken) {
    throw new Error('Google Drive টোকেন পাওয়া যায়নি।');
  }
  return inMemoryAccessToken;
}

async function parseGoogleApiError(res: Response): Promise<{ reason: string; message: string }> {
  try {
    const body = (await res.json()) as GoogleDriveErrorBody;
    const reason = body?.error?.errors?.[0]?.reason || '';
    const message = body?.error?.message || body?.error?.errors?.[0]?.message || '';
    return { reason, message };
  } catch {
    return { reason: '', message: '' };
  }
}

async function throwDriveHttpError(res: Response, fallbackMsg: string, folderIdHint?: string): Promise<never> {
  if (res.status === 401) {
    disconnectDriveMemory();
    throw new DriveActionError(
      'Google Drive সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার সংযুক্ত হোন।',
      { reason: 'unauthorized' }
    );
  }

  const { reason, message } = await parseGoogleApiError(res);
  const { projectId, projectNumber } = getConfiguredGcpProjectInfo();
  const msgLower = message.toLowerCase();

  if (
    reason === 'accessNotConfigured' ||
    msgLower.includes('drive api has not been used') ||
    msgLower.includes('api has not been used in project') ||
    (msgLower.includes('drive.googleapis.com') &&
      (msgLower.includes('disabled') || msgLower.includes('not been used')))
  ) {
    disconnectDriveMemory();
    const urlMatch = message.match(/https:\/\/console\.[^\s"'<>]+/);
    const projMatch = message.match(/project\s+(\d+)/i);
    const detectedProj = projMatch?.[1] || projectNumber || projectId;
    const enableUrl =
      urlMatch?.[0] ||
      `https://console.cloud.google.com/apis/library/drive.googleapis.com?project=${encodeURIComponent(
        projectId
      )}`;

    throw new DriveActionError(
      `Google Cloud প্রজেক্ট "${projectId}" (Project #: ${detectedProj})-এ Google Drive API এখনও চালু নেই অথবা কিছুক্ষণ আগে চালু করলে ১-২ মিনিট সময় লাগতে পারে। নিচের বাটনে ক্লিক করে ঠিক এই প্রজেক্টেই Drive API Enable করে আবার চেষ্টা করুন। (${message || reason})`,
      {
        enableUrl,
        projectId: detectedProj,
        reason: reason || 'accessNotConfigured',
        rawMessage: message,
      }
    );
  }

  if (reason === 'insufficientPermissions' || reason === 'insufficientScopes') {
    disconnectDriveMemory();
    throw new DriveActionError(
      `শেয়ার করা ফোল্ডার ব্যবহারের জন্য সম্পূর্ণ Google Drive অনুমতি প্রয়োজন। অনুগ্রহ করে আবার ক্লিক করে সব পারমিশন টিক দিয়ে Allow দিন। (${message || reason})`,
      { reason, rawMessage: message }
    );
  }

  if (res.status === 404 || res.status === 403) {
    const folderLabel = folderIdHint ? ` (${folderIdHint})` : '';
    throw new DriveActionError(
      `এই ফোল্ডারটি${folderLabel} বর্তমান Google অ্যাকাউন্ট থেকে পাওয়া যায়নি বা লেখার অনুমতি নেই। যে Gmail অ্যাকাউন্ট দিয়ে আপনি সংযুক্ত হয়েছেন সেটি ফোল্ডারটির Owner অথবা Editor হতে হবে (অথবা Share -> Anyone with the link -> Editor দিন)। প্রয়োজনে "Google অ্যাকাউন্ট বদলান" চাপুন। (${message || `HTTP ${res.status}`})`,
      { reason: reason || `http_${res.status}`, rawMessage: message }
    );
  }

  throw new DriveActionError(
    message ? `${fallbackMsg} (${message})` : `${fallbackMsg} (HTTP ${res.status})`,
    { reason, rawMessage: message }
  );
}

async function verifySharedFolder(
  token: string,
  folderId: string,
  depth = 0
): Promise<DriveFolderInfo> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      folderId
    )}?fields=id,name,mimeType,trashed,capabilities(canAddChildren),shortcutDetails(targetId,targetMimeType)&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!res.ok) {
    await throwDriveHttpError(res, 'Google Drive ফোল্ডার যাচাই করা যায়নি।', folderId);
  }

  const data = (await res.json()) as {
    id?: string;
    name?: string;
    mimeType?: string;
    trashed?: boolean;
    capabilities?: { canAddChildren?: boolean };
    shortcutDetails?: { targetId?: string; targetMimeType?: string };
  };

  if (data.trashed) {
    throw new Error('প্রদত্ত Google Drive ফোল্ডারটি Trash-এ রয়েছে। অনুগ্রহ করে সক্রিয় ফোল্ডার দিন।');
  }

  // Follow Google Drive folder shortcut transparently
  if (
    data.mimeType === 'application/vnd.google-apps.shortcut' &&
    data.shortcutDetails?.targetId &&
    depth < 2
  ) {
    return verifySharedFolder(token, data.shortcutDetails.targetId, depth + 1);
  }

  if (data.mimeType !== 'application/vnd.google-apps.folder') {
    throw new Error('প্রদত্ত লিংকটি কোনো Google Drive ফোল্ডার নয়। অনুগ্রহ করে সঠিক ফোল্ডারের শেয়ার লিংক দিন।');
  }

  if (data.capabilities?.canAddChildren === false) {
    throw new Error(
      'এই ফোল্ডারে আপনার শুধুমাত্র "Viewer/Commenter" অ্যাক্সেস আছে, ফাইল সেভ করার অনুমতি নেই। Google Drive-এ ফোল্ডারের Share সেটিংস থেকে "Editor" পারমিশন দিন।'
    );
  }

  return {
    folderId: data.id || folderId,
    folderName: data.name || DEFAULT_FOLDER_NAME,
    canWrite: true,
  };
}

async function ensureTargetDriveFolder(
  token: string,
  folderUrlOrId?: string | null
): Promise<DriveFolderInfo> {
  const trimmedInput = (folderUrlOrId || '').trim();
  if (looksLikeDriveFileLink(trimmedInput)) {
    throw new Error(
      'আপনি একটি ফাইলের লিংক দিয়েছেন। অনুগ্রহ করে একটি Google Drive ফোল্ডারের Share Link দিন (/folders/...)'
    );
  }

  const customId = extractDriveFolderId(trimmedInput);
  if (trimmedInput && !customId) {
    throw new Error(
      'Google Drive ফোল্ডার লিংকটি সঠিক নয়। ফোল্ডারের Share Link দিন (যেমন: https://drive.google.com/drive/folders/...)।'
    );
  }

  const targetKey = customId ? `custom:${customId}` : 'default';
  if (cachedFolderKey !== targetKey) {
    invalidateDriveFolderCache();
    cachedFolderKey = targetKey;
  }

  if (cachedFolderId && cachedFolderName) {
    return {
      folderId: cachedFolderId,
      folderName: cachedFolderName,
      canWrite: true,
    };
  }

  if (customId) {
    const info = await verifySharedFolder(token, customId);
    cachedFolderId = info.folderId;
    cachedFolderName = info.folderName;
    return info;
  }

  const q = encodeURIComponent(
    `name = '${DEFAULT_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!listRes.ok) {
    await throwDriveHttpError(listRes, 'Google Drive ফোল্ডার খোঁজা যায়নি।');
  }
  const listData = (await listRes.json()) as { files?: { id: string; name?: string }[] };
  if (listData.files && listData.files.length > 0) {
    cachedFolderId = listData.files[0].id;
    cachedFolderName = listData.files[0].name || DEFAULT_FOLDER_NAME;
    return {
      folderId: cachedFolderId,
      folderName: cachedFolderName,
      canWrite: true,
    };
  }

  const createRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: DEFAULT_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  if (!createRes.ok) {
    await throwDriveHttpError(createRes, 'Google Drive ফোল্ডার তৈরি করা যায়নি।');
  }
  const created = (await createRes.json()) as { id: string; name?: string };
  cachedFolderId = created.id;
  cachedFolderName = created.name || DEFAULT_FOLDER_NAME;
  return {
    folderId: cachedFolderId,
    folderName: cachedFolderName,
    canWrite: true,
  };
}

/**
 * Interactive verification of a user-pasted Google Drive folder share link.
 */
export async function testDriveFolderLink(
  folderUrlOrId: string,
  forceAccountSwitch = false
): Promise<DriveFolderInfo> {
  const token = await connectGoogleDrive(true, forceAccountSwitch);
  invalidateDriveFolderCache();
  return ensureTargetDriveFolder(token, folderUrlOrId);
}

async function findVipDatabaseFileId(token: string, folderId: string): Promise<string | null> {
  if (cachedDbFileId) return cachedDbFileId;

  const q = encodeURIComponent(
    `'${folderId}' in parents and name = '${VIP_DB_FILENAME}' and trashed = false`
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    await throwDriveHttpError(res, 'Google Drive-এ VIP ডাটাবেস খোঁজা যায়নি।', folderId);
  }
  const data = (await res.json()) as { files?: { id: string }[] };
  cachedDbFileId = data.files?.[0]?.id || null;
  return cachedDbFileId;
}

function sanitizeCustomerForDrive(c: VipCustomer): VipCustomer {
  const cleanPhone = normalizePhone(c.phone);
  return {
    id: c.id || `vip_${cleanPhone.replace(/[^0-9]/g, '')}`,
    phone: cleanPhone || c.phone.trim(),
    name: c.name.trim(),
    address: (c.address || '').trim(),
    totalMemos: Math.max(0, Number(c.totalMemos) || 0),
    lastMemoAt: typeof c.lastMemoAt === 'string' ? c.lastMemoAt : '',
    createdAt: typeof c.createdAt === 'string' ? c.createdAt : '',
    updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : new Date().toISOString(),
    createdBy: c.createdBy || 'drive-sync',
    pendingSync: false,
  };
}

function sanitizeMemoForDrive(m: VipMemo): VipMemo {
  return {
    id: m.id,
    memoNumber: m.memoNumber,
    customerId: m.customerId,
    customerPhone: normalizePhone(m.customerPhone) || m.customerPhone,
    customerName: m.customerName,
    customerAddress: m.customerAddress || '',
    memoDateIso: m.memoDateIso,
    items: Array.isArray(m.items) ? m.items : [],
    subtotal: Number(m.subtotal) || 0,
    discount: Number(m.discount) || 0,
    deliveryCharge: Number(m.deliveryCharge) || 0,
    grandTotal: Number(m.grandTotal) || 0,
    staffId: m.staffId || 'store-admin',
    staffName: m.staffName || 'OMAR FOOD',
    driveFileId: m.driveFileId || '',
    driveFolderId: m.driveFolderId || '',
    driveBackedUpAt: m.driveBackedUpAt || '',
    createdBy: m.createdBy || 'drive-sync',
    pendingSync: false,
  };
}

export function mergeVipCustomers(a: VipCustomer[], b: VipCustomer[]): VipCustomer[] {
  const byId = new Map<string, VipCustomer>();
  for (const raw of [...a, ...b]) {
    if (!raw?.phone) continue;
    const cleanPhone = normalizePhone(raw.phone);
    const id = raw.id || `vip_${cleanPhone.replace(/[^0-9]/g, '')}`;
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, sanitizeCustomerForDrive({ ...raw, id, phone: cleanPhone }));
    } else {
      byId.set(id, {
        ...prev,
        name: raw.name?.trim() || prev.name,
        address: raw.address?.trim() || prev.address,
        totalMemos: Math.max(prev.totalMemos || 0, raw.totalMemos || 0),
        updatedAt:
          typeof raw.updatedAt === 'string' &&
          typeof prev.updatedAt === 'string' &&
          raw.updatedAt > prev.updatedAt
            ? raw.updatedAt
            : prev.updatedAt,
      });
    }
  }
  return Array.from(byId.values());
}

export function mergeVipMemos(a: VipMemo[], b: VipMemo[]): VipMemo[] {
  const byId = new Map<string, VipMemo>();
  for (const raw of [...a, ...b]) {
    if (!raw?.id) continue;
    const prev = byId.get(raw.id);
    if (!prev) {
      byId.set(raw.id, { ...raw });
    } else {
      byId.set(raw.id, {
        ...prev,
        ...raw,
        driveFileId: raw.driveFileId || prev.driveFileId || '',
        driveFolderId: raw.driveFolderId || prev.driveFolderId || '',
        driveBackedUpAt: raw.driveBackedUpAt || prev.driveBackedUpAt || '',
        pendingSync: Boolean(prev.pendingSync && raw.pendingSync),
      });
    }
  }
  const merged = Array.from(byId.values());
  merged.sort((x, y) => (y.memoDateIso || '').localeCompare(x.memoDateIso || ''));
  return merged;
}

/**
 * Fetches VIP customers and VIP memos directly from the configured Google Drive folder.
 */
export async function loadVipDataFromDrive(
  interactive = true,
  folderUrlOrId?: string | null,
  forceAccountSwitch = false
): Promise<{
  existsOnDrive: boolean;
  fileId: string | null;
  folderId: string;
  folderName: string;
  customers: VipCustomer[];
  memos: VipMemo[];
}> {
  const token = await connectGoogleDrive(interactive, forceAccountSwitch);
  const folder = await ensureTargetDriveFolder(token, folderUrlOrId);
  const fileId = await findVipDatabaseFileId(token, folder.folderId);

  if (!fileId) {
    return {
      existsOnDrive: false,
      fileId: null,
      folderId: folder.folderId,
      folderName: folder.folderName,
      customers: [],
      memos: [],
    };
  }

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    await throwDriveHttpError(res, 'Google Drive থেকে VIP ডাটাবেস ডাউনলোড করা যায়নি।', folder.folderId);
  }

  const parsed = (await res.json()) as Partial<DriveVipDatabaseSnapshot>;
  const customers = Array.isArray(parsed.customers)
    ? parsed.customers.map(sanitizeCustomerForDrive)
    : [];
  const memos = Array.isArray(parsed.memos) ? parsed.memos.map(sanitizeMemoForDrive) : [];

  return {
    existsOnDrive: true,
    fileId,
    folderId: folder.folderId,
    folderName: folder.folderName,
    customers,
    memos,
  };
}

/**
 * Checks whether the VIP database JSON file already exists in the target Google Drive folder.
 */
export async function checkDriveVipDatabaseExists(
  interactive = false,
  folderUrlOrId?: string | null
): Promise<{ exists: boolean; folderName: string; folderId: string }> {
  const token = await connectGoogleDrive(interactive);
  const folder = await ensureTargetDriveFolder(token, folderUrlOrId);
  const fileId = await findVipDatabaseFileId(token, folder.folderId);
  return {
    exists: Boolean(fileId),
    folderName: folder.folderName,
    folderId: folder.folderId,
  };
}

/**
 * Saves/Updates VIP customers and memos JSON database inside the target Google Drive folder.
 */
export async function saveVipDataToDrive(
  customers: VipCustomer[],
  memos: VipMemo[],
  interactive = true,
  folderUrlOrId?: string | null
): Promise<{
  fileId: string;
  folderId: string;
  folderName: string;
  customers: VipCustomer[];
  memos: VipMemo[];
}> {
  const token = await connectGoogleDrive(interactive);
  const folder = await ensureTargetDriveFolder(token, folderUrlOrId);
  const existingId = await findVipDatabaseFileId(token, folder.folderId);

  let finalCustomers = customers.map(sanitizeCustomerForDrive);
  let finalMemos = memos.map(sanitizeMemoForDrive);

  if (existingId) {
    try {
      const remote = await loadVipDataFromDrive(false, folderUrlOrId);
      finalCustomers = mergeVipCustomers(remote.customers, finalCustomers);
      finalMemos = mergeVipMemos(remote.memos, finalMemos);
    } catch {
      // proceed with passed snapshot if read fails transiently
    }
  }

  const payload: DriveVipDatabaseSnapshot = {
    version: 1,
    updatedAt: new Date().toISOString(),
    customers: finalCustomers,
    memos: finalMemos,
  };
  const jsonString = JSON.stringify(payload, null, 2);

  if (existingId) {
    const patchRes = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=media&supportsAllDrives=true&fields=id`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: jsonString,
      }
    );
    if (!patchRes.ok) {
      await throwDriveHttpError(patchRes, 'Google Drive VIP ডাটাবেস আপডেট করা যায়নি।', folder.folderId);
    }
    const updated = (await patchRes.json()) as { id: string };
    cachedDbFileId = updated.id;
    return {
      fileId: updated.id,
      folderId: folder.folderId,
      folderName: folder.folderName,
      customers: finalCustomers,
      memos: finalMemos,
    };
  }

  const metadata = {
    name: VIP_DB_FILENAME,
    mimeType: 'application/json',
    parents: [folder.folderId],
    appProperties: {
      omarVipDatabase: 'true',
    },
  };
  const boundary = `omar_vip_db_${Date.now()}`;
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${jsonString}\r\n` +
    `--${boundary}--`;

  const createRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  if (!createRes.ok) {
    await throwDriveHttpError(createRes, 'Google Drive-এ VIP ডাটাবেস ফাইল তৈরি করা যায়নি।', folder.folderId);
  }
  const created = (await createRes.json()) as { id: string };
  cachedDbFileId = created.id;
  return {
    fileId: created.id,
    folderId: folder.folderId,
    folderName: folder.folderName,
    customers: finalCustomers,
    memos: finalMemos,
  };
}

async function findExistingMemoFile(
  token: string,
  folderId: string,
  memoId: string
): Promise<string | null> {
  const q = encodeURIComponent(
    `'${folderId}' in parents and appProperties has { key='omarMemoId' and value='${memoId}' } and trashed = false`
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { files?: { id: string }[] };
  return data.files?.[0]?.id || null;
}

export async function backupVipMemoPdfToDrive(
  memo: VipMemo,
  settings: StoreSettings | null,
  interactive = true,
  folderUrlOrId?: string | null
): Promise<{ driveFileId: string; driveFolderId: string; driveBackedUpAt: string }> {
  const effectiveFolderLink = (folderUrlOrId ?? settings?.driveFolderLink ?? '').trim();
  const token = await connectGoogleDrive(interactive);
  const folder = await ensureTargetDriveFolder(token, effectiveFolderLink);

  // Skip re-upload if memo is already backed up in this exact target folder
  if (memo.driveFileId && memo.driveBackedUpAt && memo.driveFolderId === folder.folderId) {
    return {
      driveFileId: memo.driveFileId,
      driveFolderId: memo.driveFolderId,
      driveBackedUpAt: memo.driveBackedUpAt,
    };
  }

  // Deduplication check inside the target folder by appProperties.omarMemoId
  const existingFileId = await findExistingMemoFile(token, folder.folderId, memo.id);
  if (existingFileId) {
    return {
      driveFileId: existingFileId,
      driveFolderId: folder.folderId,
      driveBackedUpAt: memo.driveBackedUpAt || new Date().toISOString(),
    };
  }

  const pdfBlob = buildMemoPdfBlob(
    {
      memoNumber: memo.memoNumber,
      dateIso: memo.memoDateIso,
      customerName: memo.customerName,
      customerAddress: memo.customerAddress,
      customerPhone: memo.customerPhone,
      items: memo.items,
      subtotal: memo.subtotal,
      discount: memo.discount,
      deliveryCharge: memo.deliveryCharge,
      grandTotal: memo.grandTotal,
      staffName: memo.staffName,
    },
    settings
  );

  const safeNum = memo.memoNumber.replace(/[^a-zA-Z0-9_-]/g, '');
  const safePhone = memo.customerPhone.replace(/[^0-9]/g, '');
  const fileName = `OMAR_FOOD_Memo_${safeNum}_${safePhone}.pdf`;

  const embeddedPayload = JSON.stringify({
    omarFoodMemoV1: sanitizeMemoForDrive({
      ...memo,
      driveFolderId: folder.folderId,
    }),
  });

  const metadata = {
    name: fileName,
    mimeType: 'application/pdf',
    description: embeddedPayload,
    parents: [folder.folderId],
    appProperties: {
      omarMemoId: memo.id,
      customerPhone: safePhone,
    },
  };

  const boundary = `omar_food_boundary_${Date.now()}`;
  const metaPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`;
  const mediaHeader = `--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`;
  const closing = `\r\n--${boundary}--`;
  const multipartBody = new Blob([metaPart, mediaHeader, pdfBlob, closing], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: multipartBody,
    }
  );

  if (!uploadRes.ok) {
    await throwDriveHttpError(uploadRes, 'Google Drive-এ PDF আপলোড ব্যর্থ হয়েছে।');
  }

  const uploaded = (await uploadRes.json()) as { id: string };
  return {
    driveFileId: uploaded.id,
    driveFolderId: folder.folderId,
    driveBackedUpAt: new Date().toISOString(),
  };
}

export interface DriveRecoverableEntry {
  key: string;
  memo: VipMemo | null;
  driveFileId: string;
  fileName: string;
  webViewLink?: string;
  createdTime?: string;
  source: 'database' | 'pdf-embedded' | 'pdf-legacy';
  parsedMemoNumber?: string;
  parsedPhone?: string;
}

/**
 * Scans the target Google Drive folder for BOTH `omar_food_vip_database.json` and backed-up
 * memo PDFs (with embedded `omarFoodMemoV1` metadata or legacy PDF filenames) so any deleted
 * memo can be recovered and reprinted directly without manually downloading PDF files.
 */
export async function scanDriveRecoverableMemos(
  folderUrlOrId?: string | null,
  interactive = true,
  forceAccountSwitch = false
): Promise<{
  folderId: string;
  folderName: string;
  customers: VipCustomer[];
  entries: DriveRecoverableEntry[];
}> {
  const token = await connectGoogleDrive(interactive, forceAccountSwitch);
  const folder = await ensureTargetDriveFolder(token, folderUrlOrId);

  let dbCustomers: VipCustomer[] = [];
  let dbMemos: VipMemo[] = [];

  const dbFileId = await findVipDatabaseFileId(token, folder.folderId);
  if (dbFileId) {
    const dbRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${dbFileId}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!dbRes.ok) {
      await throwDriveHttpError(
        dbRes,
        'Google Drive থেকে VIP ডাটাবেস ডাউনলোড করা যায়নি।',
        folder.folderId
      );
    }
    const parsed = (await dbRes.json()) as Partial<DriveVipDatabaseSnapshot>;
    dbCustomers = Array.isArray(parsed.customers)
      ? parsed.customers.map(sanitizeCustomerForDrive)
      : [];
    dbMemos = Array.isArray(parsed.memos) ? parsed.memos.map(sanitizeMemoForDrive) : [];
  }

  const pdfQuery = encodeURIComponent(
    `'${folder.folderId}' in parents and mimeType = 'application/pdf' and trashed = false`
  );
  const pdfRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${pdfQuery}&fields=files(id,name,description,webViewLink,createdTime,appProperties)&pageSize=200&orderBy=createdTime desc&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!pdfRes.ok) {
    await throwDriveHttpError(
      pdfRes,
      'Google Drive ফোল্ডারের মেমো তালিকা পড়া যায়নি।',
      folder.folderId
    );
  }

  const pdfData = (await pdfRes.json()) as {
    files?: {
      id: string;
      name?: string;
      description?: string;
      webViewLink?: string;
      createdTime?: string;
      appProperties?: Record<string, string>;
    }[];
  };

  const entryByMemoId = new Map<string, DriveRecoverableEntry>();
  const legacyEntries: DriveRecoverableEntry[] = [];

  for (const m of dbMemos) {
    entryByMemoId.set(m.id, {
      key: m.id,
      memo: m,
      driveFileId: m.driveFileId || '',
      fileName: `OMAR_FOOD_Memo_${m.memoNumber}.pdf`,
      createdTime: m.driveBackedUpAt || m.memoDateIso,
      source: 'database',
    });
  }

  for (const file of pdfData.files || []) {
    let embeddedMemo: VipMemo | null = null;
    if (file.description) {
      try {
        const parsedDesc = JSON.parse(file.description) as { omarFoodMemoV1?: VipMemo };
        if (parsedDesc?.omarFoodMemoV1?.id) {
          embeddedMemo = sanitizeMemoForDrive({
            ...parsedDesc.omarFoodMemoV1,
            driveFileId: file.id,
            driveFolderId: folder.folderId,
            driveBackedUpAt:
              parsedDesc.omarFoodMemoV1.driveBackedUpAt || file.createdTime || new Date().toISOString(),
          });
        }
      } catch {
        embeddedMemo = null;
      }
    }

    if (embeddedMemo) {
      const existing = entryByMemoId.get(embeddedMemo.id);
      entryByMemoId.set(embeddedMemo.id, {
        key: embeddedMemo.id,
        memo: {
          ...(existing?.memo || embeddedMemo),
          ...embeddedMemo,
          driveFileId: file.id,
          driveFolderId: folder.folderId,
        },
        driveFileId: file.id,
        fileName: file.name || `OMAR_FOOD_Memo_${embeddedMemo.memoNumber}.pdf`,
        webViewLink: file.webViewLink,
        createdTime: file.createdTime || embeddedMemo.memoDateIso,
        source: existing ? 'database' : 'pdf-embedded',
      });
      continue;
    }

    const appMemoId = file.appProperties?.omarMemoId;
    if (appMemoId && entryByMemoId.has(appMemoId)) {
      const cur = entryByMemoId.get(appMemoId)!;
      entryByMemoId.set(appMemoId, {
        ...cur,
        driveFileId: file.id,
        fileName: file.name || cur.fileName,
        webViewLink: file.webViewLink || cur.webViewLink,
        memo: cur.memo
          ? {
              ...cur.memo,
              driveFileId: file.id,
              driveFolderId: folder.folderId,
            }
          : null,
      });
      continue;
    }

    const name = file.name || 'Memo.pdf';
    const isOmarPdf = Boolean(appMemoId) || name.startsWith('OMAR_FOOD_Memo_');
    if (isOmarPdf) {
      const nameMatch = name.match(/^OMAR_FOOD_Memo_([^_]+)_([^.]+)\.pdf$/i);
      legacyEntries.push({
        key: `pdf_${file.id}`,
        memo: null,
        driveFileId: file.id,
        fileName: name,
        webViewLink: file.webViewLink,
        createdTime: file.createdTime,
        source: 'pdf-legacy',
        parsedMemoNumber: nameMatch?.[1] || '',
        parsedPhone: file.appProperties?.customerPhone || nameMatch?.[2] || '',
      });
    }
  }

  const allEntries = [...Array.from(entryByMemoId.values()), ...legacyEntries];
  allEntries.sort((a, b) => {
    const tA = a.memo?.memoDateIso || a.createdTime || '';
    const tB = b.memo?.memoDateIso || b.createdTime || '';
    return tB.localeCompare(tA);
  });

  // Derive missing VipCustomer records from embedded memo snapshots if database JSON didn't exist yet
  const derivedCustomers: VipCustomer[] = allEntries
    .filter((e): e is DriveRecoverableEntry & { memo: VipMemo } => Boolean(e.memo))
    .map((e) => ({
      id: e.memo.customerId,
      phone: e.memo.customerPhone,
      name: e.memo.customerName,
      address: e.memo.customerAddress || '',
      totalMemos: 1,
      lastMemoAt: e.memo.memoDateIso,
      createdAt: e.memo.memoDateIso,
      updatedAt: e.memo.memoDateIso,
      createdBy: 'drive-recovery',
      pendingSync: false,
    }));

  return {
    folderId: folder.folderId,
    folderName: folder.folderName,
    customers: mergeVipCustomers(dbCustomers, derivedCustomers),
    entries: allEntries,
  };
}
