import { useEffect, useRef, useState } from 'react';
import {
  Bluetooth,
  BluetoothConnected,
  CheckCircle2,
  Edit3,
  FolderTree,
  HardDrive,
  History,
  KeyRound,
  Lock,
  Mail,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Settings,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  Volume2,
  Wifi,
} from 'lucide-react';
import {
  disconnectAnyPrinter,
  getCachedPrinterStatus,
  isWebBluetoothSupported,
  refreshSavedPrinterStatus,
  setActiveNativeSavedPrinter,
  setupWebBluetoothPrinter,
  subscribePrinterStatus,
} from '../lib/bluetoothPrinter';
import { formatBDT, formatBnDateTime, toBnDigits } from '../lib/format';
import { DriveActionError, testDriveFolderLink } from '../lib/googleDrive';
import {
  isAndroidNative,
  paperSizeToMm,
  PosPrinterNative,
} from '../lib/nativeBridge';
import {
  buildOwnerCredentialsRecord,
  DEFAULT_OWNER_USERNAME,
  verifyMasterOwnerCredentials,
} from '../lib/ownerAuth';
import { getRoleLabel, STAFF_ROLE_LABELS } from '../lib/permissions';
import { saveOfflineKey, type PendingStaffMutation } from '../lib/offlineDb';
import {
  createStaffProfile,
  deleteAuthorizedEmail,
  deleteCategory,
  deleteStaffProfile,
  generateStaffId,
  normalizeStaffCode,
  saveAuthorizedEmail,
  saveCategory,
  saveStoreSettings,
  seedStarterCategories,
  updateStaffProfile,
} from '../services/storeService';
import {
  normalizeStaffRole,
  resolveStoreSettings,
  type AuthorizedEmail,
  type Category,
  type OwnerCredentialsRecord,
  type PriceHistoryEntry,
  type PrinterDeviceInfo,
  type Product,
  type StaffProfile,
  type StaffRole,
  type StoreSettings,
  type ThermalPaperSize,
  type VipMemo,
} from '../types/store';

// ---------------------------------------------------------------------------
// 1. Category Manager
// ---------------------------------------------------------------------------
export function CategoriesManager({
  categories,
  products,
}: {
  categories: Category[];
  products: Product[];
}) {
  const [nameBn, setNameBn] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [sortOrder, setSortOrder] = useState('1');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const countByCat = (catId: string) => products.filter((p) => p.categoryId === catId).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!navigator.onLine) {
      setMsg({ type: 'err', text: 'অফলাইন অবস্থায় ক্যাটাগরি সংরক্ষণ করা যাবে না।' });
      return;
    }
    setIsSaving(true);
    try {
      await saveCategory({
        id: editingId || undefined,
        nameBn,
        nameEn,
        sortOrder: Number(sortOrder) || 0,
      });
      setMsg({
        type: 'ok',
        text: editingId ? 'ক্যাটাগরি আপডেট হয়েছে।' : 'নতুন ক্যাটাগরি যোগ হয়েছে।',
      });
      setNameBn('');
      setNameEn('');
      setSortOrder(String(categories.length + 2));
      setEditingId(null);
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'ক্যাটাগরি সংরক্ষণ করা যায়নি।',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (cat: Category) => {
    setMsg(null);
    if (!navigator.onLine) {
      setMsg({ type: 'err', text: 'অফলাইন অবস্থায় ক্যাটাগরি মোছা যাবে না।' });
      return;
    }
    try {
      await deleteCategory(cat.id, countByCat(cat.id));
      setMsg({ type: 'ok', text: `"${cat.nameBn}" ক্যাটাগরি মুছে ফেলা হয়েছে।` });
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'ক্যাটাগরি মোছা যায়নি।',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <FolderTree className="w-5 h-5 text-blue-700" />
            <h2 className="text-xl font-bold text-slate-900">ক্যাটাগরি ম্যানেজমেন্ট</h2>
          </div>
          {categories.length === 0 && (
            <button
              type="button"
              onClick={() => void seedStarterCategories()}
              className="min-h-[40px] px-4 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold cursor-pointer"
            >
              প্রাথমিক ৮টি ক্যাটাগরি যোগ করুন
            </button>
          )}
        </div>

        {msg && (
          <div
            className={`mb-4 rounded-xl px-4 py-2.5 text-xs font-medium border ${
              msg.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {msg.text}
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-5">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              ক্যাটাগরির বাংলা নাম *
            </label>
            <input
              type="text"
              value={nameBn}
              onChange={(e) => setNameBn(e.target.value)}
              placeholder="যেমন: চাল ও ডাল"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              required
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              ইংরেজি নাম (ঐচ্ছিক)
            </label>
            <input
              type="text"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              placeholder="e.g. Rice & Lentils"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div className="sm:col-span-1">
            <label className="block text-xs font-semibold text-slate-700 mb-1">ক্রম</label>
            <input
              type="number"
              min="0"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="w-full min-h-[44px] px-2.5 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div className="sm:col-span-2 flex gap-2">
            <button
              type="submit"
              disabled={isSaving}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {editingId ? 'আপডেট' : 'যোগ'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setNameBn('');
                  setNameEn('');
                }}
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                বাতিল
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
        {categories.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">কোনো ক্যাটাগরি নেই।</div>
        ) : (
          categories.map((cat) => (
            <div
              key={cat.id}
              className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50"
            >
              <div>
                <div className="font-semibold text-slate-900">{cat.nameBn}</div>
                <div className="text-xs text-slate-500">
                  {cat.nameEn ? `${cat.nameEn} · ` : ''}পণ্য সংখ্যা: {toBnDigits(countByCat(cat.id))}টি
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(cat.id);
                    setNameBn(cat.nameBn);
                    setNameEn(cat.nameEn);
                    setSortOrder(String(cat.sortOrder));
                  }}
                  className="p-2 rounded-lg text-blue-700 hover:bg-blue-50 cursor-pointer"
                  title="সম্পাদনা"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(cat)}
                  className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                  title="মুছুন"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Manage Staff (Name + Unique Staff ID + 4 RBAC Roles) & Authorized Devices
// ---------------------------------------------------------------------------
const STAFF_ROLES_ORDER: StaffRole[] = ['viewer', 'editor', 'manager', 'admin'];

export function StaffManager({
  staffList,
  authorizedEmails,
  currentStaffId,
  isAuthorizedDevice = true,
  isOnline = true,
  pendingStaffCount = 0,
  onQueueOfflineStaff,
  onRetrySyncStaff,
}: {
  staffList: StaffProfile[];
  authorizedEmails: AuthorizedEmail[];
  currentStaffId: string;
  isAuthorizedDevice?: boolean;
  isOnline?: boolean;
  pendingStaffCount?: number;
  onQueueOfflineStaff?: (mutation: Omit<PendingStaffMutation, 'queuedAt'>) => Promise<void>;
  onRetrySyncStaff?: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [staffCode, setStaffCode] = useState('');
  const [role, setRole] = useState<StaffRole>('editor');
  const [editingStaff, setEditingStaff] = useState<StaffProfile | null>(null);
  const [staffMsg, setStaffMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isSavingStaff, setIsSavingStaff] = useState(false);

  const [emailInput, setEmailInput] = useState('');
  const [emailLabel, setEmailLabel] = useState('');
  const [emailRole, setEmailRole] = useState<StaffRole>('editor');
  const [emailMsg, setEmailMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const canSyncFirestore = isOnline && navigator.onLine && isAuthorizedDevice;

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffMsg(null);
    const cleanName = name.trim();
    const cleanCode = normalizeStaffCode(staffCode);
    if (!cleanName) {
      setStaffMsg({ type: 'err', text: 'স্টাফের নাম লিখুন।' });
      return;
    }
    if (!cleanCode) {
      setStaffMsg({ type: 'err', text: 'একটি ইউনিক Staff ID লিখুন (যেমন: STF-101)।' });
      return;
    }

    const duplicate = staffList.find(
      (s) =>
        s.id !== editingStaff?.id &&
        (s.staffCode || s.id).trim().toLowerCase() === cleanCode.toLowerCase()
    );
    if (duplicate) {
      setStaffMsg({
        type: 'err',
        text: `Staff ID "${cleanCode}" ইতিমধ্যে "${duplicate.name}" ব্যবহার করছেন। ভিন্ন একটি Staff ID দিন।`,
      });
      return;
    }

    setIsSavingStaff(true);
    try {
      if (!canSyncFirestore && onQueueOfflineStaff) {
        const targetId = editingStaff?.id || generateStaffId();
        await onQueueOfflineStaff({
          id: targetId,
          action: editingStaff ? 'update' : 'create',
          name: cleanName,
          staffCode: cleanCode,
          role,
          isActive: editingStaff ? editingStaff.isActive : true,
        });
        setStaffMsg({
          type: 'ok',
          text: isAuthorizedDevice
            ? `"${cleanName}" (${cleanCode}) অফলাইনে সেভ হয়েছে। নেট অন হলে Firebase-এ সিঙ্ক হবে।`
            : `"${cleanName}" (${cleanCode}) লোকাল তালিকায় সেভ হয়েছে। Google ক্লাউড সংযুক্ত করলে Firebase-এ সিঙ্ক হবে।`,
        });
        setEditingStaff(null);
        setName('');
        setStaffCode('');
        setRole('editor');
        return;
      }

      if (editingStaff) {
        await updateStaffProfile({
          staffId: editingStaff.id,
          name: cleanName,
          staffCode: cleanCode,
          role,
          isActive: editingStaff.isActive,
        });
        setStaffMsg({
          type: 'ok',
          text: `"${cleanName}" (${cleanCode})-এর তথ্য ও দায়িত্ব আপডেট হয়েছে।`,
        });
        setEditingStaff(null);
      } else {
        await createStaffProfile({ name: cleanName, staffCode: cleanCode, role });
        setStaffMsg({
          type: 'ok',
          text: `নতুন স্টাফ "${cleanName}" (ID: ${cleanCode}) — ${STAFF_ROLE_LABELS[role].en} হিসেবে সংরক্ষিত হয়েছে।`,
        });
      }
      setName('');
      setStaffCode('');
      setRole('editor');
    } catch (err) {
      setStaffMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'সংরক্ষণ করা যায়নি।',
      });
    } finally {
      setIsSavingStaff(false);
    }
  };

  const toggleStaffStatus = async (staff: StaffProfile) => {
    setStaffMsg(null);
    if (staff.id === currentStaffId && staff.isActive) {
      setStaffMsg({ type: 'err', text: 'নিজের চলমান অ্যাকাউন্ট নিজে বন্ধ করা যাবে না।' });
      return;
    }
    const cleanCode = staff.staffCode || staff.id;
    try {
      if (!canSyncFirestore && onQueueOfflineStaff) {
        await onQueueOfflineStaff({
          id: staff.id,
          action: 'update',
          name: staff.name,
          staffCode: cleanCode,
          role: normalizeStaffRole(staff.role),
          isActive: !staff.isActive,
        });
        setStaffMsg({
          type: 'ok',
          text: `"${staff.name}"-এর অবস্থা লোকালভাবে পরিবর্তন হয়েছে (অনলাইনে সিঙ্ক হবে)।`,
        });
        return;
      }
      await updateStaffProfile({
        staffId: staff.id,
        name: staff.name,
        staffCode: cleanCode,
        role: normalizeStaffRole(staff.role),
        isActive: !staff.isActive,
      });
      setStaffMsg({
        type: 'ok',
        text: staff.isActive
          ? `"${staff.name}"-এর অ্যাক্সেস বন্ধ করা হয়েছে।`
          : `"${staff.name}"-এর অ্যাক্সেস পুনরায় চালু করা হয়েছে।`,
      });
    } catch (err) {
      setStaffMsg({ type: 'err', text: err instanceof Error ? err.message : 'আপডেট করা যায়নি।' });
    }
  };

  const handleDeleteStaff = async (staff: StaffProfile) => {
    setStaffMsg(null);
    if (!canSyncFirestore && onQueueOfflineStaff) {
      await onQueueOfflineStaff({
        id: staff.id,
        action: 'delete',
        name: staff.name,
        staffCode: staff.staffCode || staff.id,
        role: normalizeStaffRole(staff.role),
        isActive: false,
      });
      setStaffMsg({ type: 'ok', text: `"${staff.name}" তালিকা থেকে সরানো হয়েছে।` });
      return;
    }
    try {
      await deleteStaffProfile(staff.id);
      setStaffMsg({ type: 'ok', text: `"${staff.name}" Firebase থেকে মুছে ফেলা হয়েছে।` });
    } catch (err) {
      setStaffMsg({ type: 'err', text: err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।' });
    }
  };

  const handleAddAuthorizedEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailMsg(null);
    if (!canSyncFirestore) {
      setEmailMsg({
        type: 'err',
        text: 'নতুন Google ইমেইল অনুমোদন করতে অনলাইন ও Google ক্লাউড সংযোগ প্রয়োজন।',
      });
      return;
    }
    try {
      await saveAuthorizedEmail({
        email: emailInput,
        label: emailLabel,
        role: emailRole,
        isActive: true,
      });
      setEmailMsg({ type: 'ok', text: 'স্টাফের ডিভাইস ইমেইল অনুমোদিত হয়েছে।' });
      setEmailInput('');
      setEmailLabel('');
      setEmailRole('editor');
    } catch (err) {
      setEmailMsg({ type: 'err', text: err instanceof Error ? err.message : 'ইমেইল যোগ করা যায়নি।' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-xl font-bold text-slate-900">Manage Staff (স্টাফ ও দায়িত্ব)</h2>
              <p className="text-xs text-slate-500">
                নতুন স্টাফের নাম, ইউনিক Staff ID এবং Role (Viewer, Editor, Manager, Admin) দিয়ে Firebase-এ সেভ করুন।
              </p>
            </div>
          </div>

          {pendingStaffCount > 0 && isAuthorizedDevice && isOnline && onRetrySyncStaff && (
            <button
              type="button"
              onClick={() => void onRetrySyncStaff()}
              className="min-h-[38px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {toBnDigits(pendingStaffCount)}টি Firebase-এ সিঙ্ক করুন
            </button>
          )}
        </div>

        {staffMsg && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs font-medium border ${
              staffMsg.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {staffMsg.text}
          </div>
        )}

        <form onSubmit={handleStaffSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Staff Name (নাম) *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="যেমন: করিম মিয়া"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                required
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Unique Staff ID *
              </label>
              <input
                type="text"
                value={staffCode}
                onChange={(e) => setStaffCode(e.target.value)}
                placeholder="যেমন: STF-101"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-blue-600"
                required
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Role (পদবি)</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as StaffRole)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {STAFF_ROLES_ORDER.map((r) => (
                  <option key={r} value={r}>
                    {STAFF_ROLE_LABELS[r].en} ({STAFF_ROLE_LABELS[r].bn})
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 flex gap-2">
              <button
                type="submit"
                disabled={isSavingStaff}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
              >
                {editingStaff ? 'আপডেট' : 'যোগ করুন'}
              </button>
              {editingStaff && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingStaff(null);
                    setName('');
                    setStaffCode('');
                    setRole('editor');
                  }}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  বাতিল
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2 text-xs text-slate-600">
            <strong className="text-slate-800">{STAFF_ROLE_LABELS[role].en} অনুমতি:</strong>{' '}
            {STAFF_ROLE_LABELS[role].desc}
          </div>
        </form>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {staffList.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              এখনও কোনো স্টাফ নিবন্ধিত নেই। উপরের ফর্ম থেকে নতুন স্টাফ যোগ করুন।
            </div>
          ) : (
            staffList.map((s) => {
              const normalizedRole = normalizeStaffRole(s.role);
              const roleMeta = STAFF_ROLE_LABELS[normalizedRole];
              const displayCode = s.staffCode || s.id;
              return (
                <div
                  key={s.id}
                  className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900">{s.name}</span>
                      <span className="text-xs font-mono-num font-semibold text-blue-700">
                        ID: {displayCode}
                      </span>
                      {s.pendingSync && (
                        <span className="text-[11px] font-semibold text-amber-700">
                          · সিঙ্ক বাকি
                        </span>
                      )}
                      {s.id === currentStaffId && (
                        <span className="text-xs font-semibold text-blue-700">(বর্তমান সেশন)</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Role:{' '}
                      <strong className="text-slate-700">
                        {roleMeta.en} ({roleMeta.bn})
                      </strong>{' '}
                      · অবস্থা:{' '}
                      <span
                        className={
                          s.isActive ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'
                        }
                      >
                        {s.isActive ? 'সক্রিয়' : 'বন্ধ (Blocked)'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingStaff(s);
                        setName(s.name);
                        setStaffCode(displayCode);
                        setRole(normalizedRole);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      সম্পাদনা
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleStaffStatus(s)}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        s.isActive
                          ? 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      {s.isActive ? (
                        <>
                          <UserX className="w-3.5 h-3.5" /> বন্ধ করুন
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-3.5 h-3.5" /> চালু করুন
                        </>
                      )}
                    </button>
                    {s.id !== currentStaffId && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteStaff(s)}
                        className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                        title="মুছুন"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Mail className="w-5 h-5 text-blue-700" />
          <div>
            <h3 className="text-lg font-bold text-slate-900">অনুমোদিত স্টাফ ফোন / Google অ্যাকাউন্ট</h3>
            <p className="text-xs text-slate-500">
              স্টাফরা নিজস্ব ফোনের Google অ্যাকাউন্ট দিয়ে যুক্ত হতে চাইলে এখানে তাদের Gmail ঠিকানা যোগ করুন।
            </p>
          </div>
        </div>

        {emailMsg && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs font-medium border ${
              emailMsg.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {emailMsg.text}
          </div>
        )}

        <form onSubmit={handleAddAuthorizedEmail} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-5">
            <label className="block text-xs font-semibold text-slate-700 mb-1">স্টাফের Gmail ঠিকানা *</label>
            <input
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="staff@gmail.com"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              required
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1">পরিচয় / ডিভাইস *</label>
            <input
              type="text"
              value={emailLabel}
              onChange={(e) => setEmailLabel(e.target.value)}
              placeholder="যেমন: কাউন্টার ফোন ২"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              required
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">অ্যাক্সেস</label>
            <select
              value={emailRole}
              onChange={(e) => setEmailRole(e.target.value as StaffRole)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
            >
              {STAFF_ROLES_ORDER.map((r) => (
                <option key={r} value={r}>
                  {STAFF_ROLE_LABELS[r].en}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="w-full min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
            >
              যোগ করুন
            </button>
          </div>
        </form>

        {authorizedEmails.length > 0 && (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {authorizedEmails.map((acc) => {
              const roleMeta = STAFF_ROLE_LABELS[normalizeStaffRole(acc.role)];
              return (
                <div key={acc.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-semibold text-slate-900">{acc.label}</div>
                    <div className="text-xs text-slate-500 font-mono-num">
                      {acc.email} · {roleMeta.en} ({roleMeta.bn}) ·{' '}
                      {acc.isActive ? 'সক্রিয়' : 'বন্ধ'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!canSyncFirestore) {
                        setEmailMsg({ type: 'err', text: 'অফলাইনে ইমেইল অপসারণ করা যাবে না।' });
                        return;
                      }
                      void deleteAuthorizedEmail(acc.email);
                    }}
                    className="p-2 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                    title="অপসারণ করুন"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Reports & Price Update History View (Manager / Admin / Owner)
// ---------------------------------------------------------------------------
export function PriceHistoryView({
  priceHistory,
  products = [],
  vipMemos = [],
  canViewPurchasePrice,
}: {
  priceHistory: PriceHistoryEntry[];
  products?: Product[];
  vipMemos?: VipMemo[];
  canViewPurchasePrice: boolean;
}) {
  const [query, setQuery] = useState('');
  const filtered = priceHistory.filter(
    (item) =>
      item.productNameBn.toLowerCase().includes(query.trim().toLowerCase()) ||
      item.changedByName.toLowerCase().includes(query.trim().toLowerCase())
  );

  const totalVipSales = vipMemos.reduce((sum, m) => sum + (Number(m.grandTotal) || 0), 0);
  const lowStockCount = products.filter((p) => p.hasStock && p.stockQty <= p.lowStockThreshold).length;
  const stockedRetailValue = products.reduce(
    (sum, p) => (p.hasStock ? sum + p.sellingPrice * p.stockQty : sum),
    0
  );
  const stockedCostValue = products.reduce(
    (sum, p) => (p.hasStock ? sum + p.purchasePrice * p.stockQty : sum),
    0
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-semibold text-slate-500">মোট VIP মেমো বিক্রি</div>
          <div className="text-xl font-bold text-blue-700 font-mono-num mt-1">
            {formatBDT(totalVipSales)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            মোট {toBnDigits(vipMemos.length)}টি মেমো
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-semibold text-slate-500">কম স্টক পণ্য</div>
          <div className="text-xl font-bold text-amber-700 font-mono-num mt-1">
            {toBnDigits(lowStockCount)}টি
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            মোট {toBnDigits(products.length)}টি পণ্যের মধ্যে
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-semibold text-slate-500">স্টক বিক্রয় মূল্য</div>
          <div className="text-xl font-bold text-slate-900 font-mono-num mt-1">
            {formatBDT(stockedRetailValue)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">স্টক ট্র্যাকিং চালু পণ্য</div>
        </div>
        {canViewPurchasePrice && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-500">স্টক আনুমানিক লাভ</div>
            <div className="text-xl font-bold text-emerald-700 font-mono-num mt-1">
              {formatBDT(stockedRetailValue - stockedCostValue)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              কেনা মূল্য: {formatBDT(stockedCostValue)}
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-xl font-bold text-slate-900">রিপোর্ট ও মূল্য পরিবর্তনের ইতিহাস</h2>
              <p className="text-xs text-slate-500">
                কে কখন কোন পণ্যের কেনা বা বিক্রির দাম পরিবর্তন করেছেন তার স্থায়ী রেকর্ড
              </p>
            </div>
          </div>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="পণ্য বা পরিবর্তনকারীর নাম..."
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 sm:w-64"
          />
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">কোনো মূল্য পরিবর্তনের ইতিহাস পাওয়া যায়নি।</div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div>
                <div className="font-bold text-slate-900">{item.productNameBn}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  পরিবর্তনকারী: <strong className="text-slate-700">{item.changedByName}</strong> (
                  {getRoleLabel(item.changedByRole)}) ·{' '}
                  {formatBnDateTime(item.createdAt)}
                </div>
              </div>
              <div className="text-sm font-mono-num sm:text-right space-y-0.5">
                <div className="font-bold text-blue-700">
                  বিক্রির দাম: {formatBDT(item.oldSellingPrice)} → {formatBDT(item.newSellingPrice)}
                </div>
                {canViewPurchasePrice && (
                  <div className="text-xs text-slate-600">
                    কেনা দাম: {formatBDT(item.oldPurchasePrice)} → {formatBDT(item.newPurchasePrice)}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Comprehensive Store, Memo Contacts, POS Printer, Scanner & Owner Security Settings
// ---------------------------------------------------------------------------
export function SettingsView({
  settings,
  settingsExists,
  autoPrintOnSave = false,
  canManageMasterPassword = false,
  customOwnerAuth = null,
  onOwnerAuthUpdated,
  onToggleAutoPrint,
}: {
  settings: StoreSettings | null;
  settingsExists: boolean;
  autoPrintOnSave?: boolean;
  canManageMasterPassword?: boolean;
  customOwnerAuth?: OwnerCredentialsRecord | null;
  onOwnerAuthUpdated?: (record: OwnerCredentialsRecord) => Promise<void>;
  onToggleAutoPrint?: (enabled: boolean) => void;
}) {
  const initial = resolveStoreSettings(settings);

  const [storeName, setStoreName] = useState(initial.storeName);
  const [storeAddress, setStoreAddress] = useState(initial.storeAddress);
  const [managerName, setManagerName] = useState(initial.managerName);
  const [managerDesignation, setManagerDesignation] = useState(initial.managerDesignation);
  const [managerPhone, setManagerPhone] = useState(initial.managerPhone);
  const [paymentNumber, setPaymentNumber] = useState(initial.paymentNumber);
  const [paymentLabel, setPaymentLabel] = useState(initial.paymentLabel);
  const [memoHeaderMotto, setMemoHeaderMotto] = useState(initial.memoHeaderMotto);
  const [memoFooterMotto, setMemoFooterMotto] = useState(initial.memoFooterMotto);
  const [paperSize, setPaperSize] = useState<ThermalPaperSize>(initial.paperSize);
  const [scannerBeepEnabled, setScannerBeepEnabled] = useState(initial.scannerBeepEnabled);
  const [scannerVibrateEnabled, setScannerVibrateEnabled] = useState(initial.scannerVibrateEnabled);
  const [sessionTimeoutMinutes, setSessionTimeoutMinutes] = useState(initial.sessionTimeoutMinutes);
  const [hidePurchasePriceForStaff, setHidePurchasePriceForStaff] = useState(
    initial.hidePurchasePriceForStaff
  );
  const [driveFolderLink, setDriveFolderLink] = useState(initial.driveFolderLink);
  const hasEditedDriveRef = useRef(false);
  const [driveTestMsg, setDriveTestMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
    actionUrl?: string;
    actionLabel?: string;
  } | null>(null);
  const [isTestingDrive, setIsTestingDrive] = useState(false);

  const [savedOk, setSavedOk] = useState(false);
  const [settingsErr, setSettingsErr] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Master Owner Password Controls (Strictly Owner Only)
  const [ownerCurrentPass, setOwnerCurrentPass] = useState('');
  const [ownerNewUsername, setOwnerNewUsername] = useState(
    () => customOwnerAuth?.username || DEFAULT_OWNER_USERNAME
  );
  const [ownerNewPass, setOwnerNewPass] = useState('');
  const [ownerConfirmPass, setOwnerConfirmPass] = useState('');
  const [ownerAuthMsg, setOwnerAuthMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [isSavingOwnerAuth, setIsSavingOwnerAuth] = useState(false);

  // POS Wireless Printer state (Web Bluetooth BLE + Native Bluetooth SPP + Wi-Fi)
  const [savedPrinter, setSavedPrinter] = useState<PrinterDeviceInfo | null>(
    () => getCachedPrinterStatus().savedPrinter
  );
  const [isBtLiveConnected, setIsBtLiveConnected] = useState(
    () => getCachedPrinterStatus().connected
  );
  const [btPrinters, setBtPrinters] = useState<PrinterDeviceInfo[]>([]);
  const [wifiPrinters, setWifiPrinters] = useState<PrinterDeviceInfo[]>([]);
  const [wifiHost, setWifiHost] = useState('192.168.1.100');
  const [wifiPort, setWifiPort] = useState('9100');
  const [wifiName, setWifiName] = useState('Wi-Fi POS প্রিন্টার');
  const [printerMsg, setPrinterMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isPrinterBusy, setIsPrinterBusy] = useState(false);

  useEffect(() => {
    if (!hasEditedDriveRef.current && settings?.driveFolderLink !== undefined) {
      setDriveFolderLink(settings.driveFolderLink || '');
    }
  }, [settings?.driveFolderLink]);

  useEffect(() => {
    if (customOwnerAuth?.username) {
      setOwnerNewUsername(customOwnerAuth.username);
    }
  }, [customOwnerAuth?.username]);

  const handleUpdateMasterPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setOwnerAuthMsg(null);
    if (!canManageMasterPassword || !onOwnerAuthUpdated) return;

    const currentValid = await verifyMasterOwnerCredentials(
      customOwnerAuth?.username || DEFAULT_OWNER_USERNAME,
      ownerCurrentPass,
      customOwnerAuth
    );
    if (!currentValid) {
      setOwnerAuthMsg({ type: 'err', text: 'বর্তমান পাসওয়ার্ডটি সঠিক নয়।' });
      return;
    }
    if (ownerNewPass !== ownerConfirmPass) {
      setOwnerAuthMsg({ type: 'err', text: 'নতুন পাসওয়ার্ড দুটি মেলেনি।' });
      return;
    }

    setIsSavingOwnerAuth(true);
    try {
      const record = await buildOwnerCredentialsRecord(ownerNewUsername, ownerNewPass);
      await onOwnerAuthUpdated(record);
      setOwnerCurrentPass('');
      setOwnerNewPass('');
      setOwnerConfirmPass('');
      setOwnerAuthMsg({
        type: 'ok',
        text: `মাস্টার ওনার ইউজারনেম ("${record.username}") ও পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।`,
      });
    } catch (err) {
      setOwnerAuthMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'মাস্টার পাসওয়ার্ড পরিবর্তন করা যায়নি।',
      });
    } finally {
      setIsSavingOwnerAuth(false);
    }
  };

  useEffect(() => {
    const syncStatus = () => {
      const st = getCachedPrinterStatus();
      setSavedPrinter(st.savedPrinter);
      setIsBtLiveConnected(st.connected);
    };
    const unsub = subscribePrinterStatus(syncStatus);
    void refreshSavedPrinterStatus().then(syncStatus);
    return unsub;
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedOk(false);
    setSettingsErr('');
    if (!navigator.onLine) {
      setSettingsErr('অফলাইনে দোকানের সেটিংস ক্লাউডে সংরক্ষণ করা যাবে না।');
      return;
    }
    setIsSaving(true);
    try {
      await saveStoreSettings(
        {
          storeName,
          storeAddress,
          storePhones: [managerPhone.trim(), paymentNumber.trim()].filter(Boolean).join(', '),
          managerName,
          managerDesignation,
          managerPhone,
          paymentNumber,
          paymentLabel,
          memoHeaderMotto,
          memoFooterMotto,
          paperSize,
          scannerBeepEnabled,
          scannerVibrateEnabled,
          sessionTimeoutMinutes,
          hidePurchasePriceForStaff,
          driveFolderLink: driveFolderLink.trim(),
        },
        settingsExists
      );
      await saveOfflineKey('driveFolderLink', driveFolderLink.trim());
      setSavedOk(true);
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'সেটিংস সংরক্ষণ করা যায়নি।');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestDriveFolder = async (forceAccountSwitch = false) => {
    setDriveTestMsg(null);
    const trimmed = driveFolderLink.trim();
    if (!trimmed) {
      setDriveTestMsg({
        type: 'err',
        text: 'আগে আপনার Google Drive ফোল্ডারের Share Link পেস্ট করুন।',
      });
      return;
    }
    setIsTestingDrive(true);
    try {
      const info = await testDriveFolderLink(trimmed, forceAccountSwitch);
      await saveOfflineKey('driveFolderLink', trimmed);
      setDriveTestMsg({
        type: 'ok',
        text: `ফোল্ডার পাওয়া গেছে: "${info.folderName}" ✓ (এখন সব VIP মেমো ও ডাটাবেস এই ফোল্ডারে সেভ হবে)`,
      });
    } catch (err) {
      const enableUrl = err instanceof DriveActionError ? err.enableUrl : undefined;
      setDriveTestMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Google Drive ফোল্ডার যাচাই করা যায়নি।',
        actionUrl: enableUrl,
        actionLabel: enableUrl
          ? `Google Drive API চালু করুন (${
              err instanceof DriveActionError && err.projectId ? `Project #${err.projectId}` : 'Cloud Console'
            })`
          : undefined,
      });
    } finally {
      setIsTestingDrive(false);
    }
  };

  const handleSetupWebBluetooth = async () => {
    setPrinterMsg(null);
    setIsPrinterBusy(true);
    try {
      const device = await setupWebBluetoothPrinter();
      setSavedPrinter(device);
      setIsBtLiveConnected(true);
      setPrinterMsg({
        type: 'ok',
        text: `Web Bluetooth প্রিন্টার "${device.name}" সংযুক্ত ও সেভ হয়েছে!`,
      });
    } catch (err) {
      setPrinterMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Web Bluetooth সংযোগ করা যায়নি।',
      });
    } finally {
      setIsPrinterBusy(false);
    }
  };

  const handleSearchBluetooth = async () => {
    setPrinterMsg(null);
    if (!isAndroidNative()) {
      setPrinterMsg({
        type: 'err',
        text: 'সরাসরি Bluetooth প্রিন্টার সংযোগ Android APK অ্যাপে কাজ করে। ব্রাউজারে প্রিন্ট বাটন ব্যবহার করুন।',
      });
      return;
    }
    setIsPrinterBusy(true);
    try {
      const res = await PosPrinterNative.listBluetoothPrinters();
      setBtPrinters(res.printers || []);
      if (!res.printers || res.printers.length === 0) {
        setPrinterMsg({
          type: 'err',
          text: 'কোনো Paired Bluetooth প্রিন্টার পাওয়া যায়নি। "নতুন Bluetooth খুঁজুন" অথবা ফোনের Bluetooth সেটিংস থেকে প্রিন্টার Pair করুন।',
        });
      } else {
        setPrinterMsg({
          type: 'ok',
          text: `${toBnDigits(res.printers.length)}টি Paired Bluetooth ডিভাইস পাওয়া গেছে। প্রিন্টারটি নির্বাচন করে সংযুক্ত করুন।`,
        });
      }
    } catch (err) {
      setPrinterMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bluetooth প্রিন্টার খোঁজা যায়নি।',
      });
    } finally {
      setIsPrinterBusy(false);
    }
  };

  const handleScanBluetooth = async () => {
    setPrinterMsg(null);
    if (!isAndroidNative()) {
      setPrinterMsg({
        type: 'err',
        text: 'Bluetooth ডিভাইস স্ক্যান Android APK অ্যাপে কাজ করে।',
      });
      return;
    }
    setIsPrinterBusy(true);
    try {
      const res = await PosPrinterNative.scanBluetoothPrinters();
      setBtPrinters(res.printers || []);
      if (!res.printers || res.printers.length === 0) {
        setPrinterMsg({
          type: 'err',
          text: 'কাছাকাছি কোনো Bluetooth প্রিন্টার পাওয়া যায়নি। প্রিন্টারটি চালু আছে কিনা দেখুন।',
        });
      } else {
        setPrinterMsg({
          type: 'ok',
          text: `মোট ${toBnDigits(res.printers.length)}টি Bluetooth ডিভাইস পাওয়া গেছে।`,
        });
      }
    } catch (err) {
      setPrinterMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bluetooth স্ক্যান ব্যর্থ হয়েছে।',
      });
    } finally {
      setIsPrinterBusy(false);
    }
  };

  const handleSearchWifi = async () => {
    setPrinterMsg(null);
    if (!isAndroidNative()) {
      setPrinterMsg({
        type: 'err',
        text: 'সরাসরি Wi-Fi ESC/POS (IP/Port) প্রিন্টিং Android APK অ্যাপে কাজ করে। ব্রাউজারে Wi-Fi প্রিন্ট করতে প্রিন্ট প্রিভিউ থেকে "প্রিন্ট" ব্যবহার করুন।',
      });
      return;
    }
    setIsPrinterBusy(true);
    try {
      const portNum = Math.max(1, Math.min(65535, Number(wifiPort) || 9100));
      const res = await PosPrinterNative.discoverWifiPrinters({ port: portNum });
      setWifiPrinters(res.printers || []);
      if (!res.printers || res.printers.length === 0) {
        setPrinterMsg({
          type: 'err',
          text: `একই Wi-Fi নেটওয়ার্কে Port ${portNum}-এ কোনো প্রিন্টার স্বয়ংক্রিয়ভাবে পাওয়া যায়নি। নিচে প্রিন্টারের IP ঠিকানা দিয়ে সরাসরি সংযুক্ত করতে পারেন।`,
        });
      } else {
        setPrinterMsg({
          type: 'ok',
          text: `Wi-Fi নেটওয়ার্কে ${toBnDigits(res.printers.length)}টি প্রিন্টার পাওয়া গেছে!`,
        });
      }
    } catch (err) {
      setPrinterMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Wi-Fi প্রিন্টার খোঁজা যায়নি।',
      });
    } finally {
      setIsPrinterBusy(false);
    }
  };

  const handleConnectPrinter = async (device: PrinterDeviceInfo) => {
    setPrinterMsg(null);
    setIsPrinterBusy(true);
    try {
      if (device.type === 'bluetooth') {
        await PosPrinterNative.connectBluetooth({ address: device.address, name: device.name });
        await setActiveNativeSavedPrinter({ ...device, mode: 'native-spp' });
      } else {
        const [rawHost, rawPort] = device.address.split(':');
        const port = device.port || Number(rawPort) || 9100;
        await PosPrinterNative.connectWifi({
          host: rawHost,
          port,
          name: device.name,
        });
        await setActiveNativeSavedPrinter(device);
      }
      setSavedPrinter(device);
      setIsBtLiveConnected(true);
      setPrinterMsg({
        type: 'ok',
        text: `"${device.name}" প্রিন্টার সংযুক্ত ও সংরক্ষিত হয়েছে। অফলাইনেও (লোকাল Bluetooth/Wi-Fi) এই প্রিন্টার দিয়ে প্রিন্ট হবে।`,
      });
    } catch (err) {
      setPrinterMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'প্রিন্টার সংযোগ করা যায়নি।',
      });
    } finally {
      setIsPrinterBusy(false);
    }
  };

  const handleConnectManualWifi = async (e: React.FormEvent) => {
    e.preventDefault();
    const host = wifiHost.trim();
    const port = Math.max(1, Math.min(65535, Number(wifiPort) || 9100));
    const name = wifiName.trim() || `Wi-Fi Printer (${host})`;
    if (!host) {
      setPrinterMsg({ type: 'err', text: 'Wi-Fi প্রিন্টারের IP ঠিকানা লিখুন (যেমন: 192.168.1.100)।' });
      return;
    }
    if (!isAndroidNative()) {
      setPrinterMsg({
        type: 'err',
        text: 'Wi-Fi ESC/POS সকেট প্রিন্টিং সরাসরি Android APK অ্যাপে কাজ করে।',
      });
      return;
    }
    setPrinterMsg(null);
    setIsPrinterBusy(true);
    try {
      const res = await PosPrinterNative.connectWifi({ host, port, name });
      const saved: PrinterDeviceInfo = {
        type: 'wifi',
        name: res.name,
        address: res.address,
        port: res.port,
      };
      setSavedPrinter(saved);
      await setActiveNativeSavedPrinter(saved);
      setIsBtLiveConnected(true);
      setPrinterMsg({
        type: 'ok',
        text: `Wi-Fi প্রিন্টার "${saved.name}" (${saved.address}) সফলভাবে সংযুক্ত ও সেভ হয়েছে!`,
      });
    } catch (err) {
      setPrinterMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Wi-Fi প্রিন্টারে সংযোগ পাওয়া যায়নি। ফোন ও প্রিন্টার একই Wi-Fi/হটস্পটে আছে কিনা দেখুন।',
      });
    } finally {
      setIsPrinterBusy(false);
    }
  };

  const handleTestPrint = async () => {
    setPrinterMsg(null);
    if (!isAndroidNative()) {
      window.print();
      return;
    }
    setIsPrinterBusy(true);
    try {
      await PosPrinterNative.printTestReceipt({
        paperWidthMm: paperSizeToMm(paperSize),
        storeName,
      });
      setPrinterMsg({ type: 'ok', text: `টেস্ট প্রিন্ট (${paperSize}) সফলভাবে পাঠানো হয়েছে।` });
    } catch (err) {
      setPrinterMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'টেস্ট প্রিন্ট ব্যর্থ হয়েছে।',
      });
    } finally {
      setIsPrinterBusy(false);
    }
  };

  const handleDisconnectPrinter = async () => {
    await disconnectAnyPrinter();
    setSavedPrinter(null);
    setIsBtLiveConnected(false);
    setPrinterMsg({ type: 'ok', text: 'সংরক্ষিত প্রিন্টার সংযোগ বিচ্ছিন্ন করা হয়েছে।' });
  };

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Main Store & Memo Contacts Form */}
      <form onSubmit={handleSave} className="space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-xl font-bold text-slate-900">OMAR FOOD — অ্যাডমিন সেটিংস</h2>
              <p className="text-xs text-slate-500">
                মেমোর শিরোনাম, ম্যানেজার ও বিকাশ/নগদ নম্বর, স্ক্যানার এবং সেশন নিরাপত্তা নিয়ন্ত্রণ
              </p>
            </div>
          </div>

          {savedOk && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-semibold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              সেটিংস সফলভাবে সংরক্ষণ করা হয়েছে।
            </div>
          )}

          {settingsErr && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs font-semibold text-red-700">
              {settingsErr}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">দোকানের নাম</label>
              <input
                type="text"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">দোকানের ঠিকানা</label>
              <input
                type="text"
                value={storeAddress}
                onChange={(e) => setStoreAddress(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                required
              />
            </div>
          </div>

          {/* Separated Manager & Payment Numbers */}
          <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-blue-900">
              <Phone className="w-4 h-4" />
              মেমোর যোগাযোগ ও পেমেন্ট নম্বর (আলাদাভাবে প্রদর্শিত হবে)
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ম্যানেজারের নাম
                </label>
                <input
                  type="text"
                  value={managerName}
                  onChange={(e) => setManagerName(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">পদবি</label>
                <input
                  type="text"
                  value={managerDesignation}
                  onChange={(e) => setManagerDesignation(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ম্যানেজার ফোন (bKash/Nagad ছাড়া)
                </label>
                <input
                  type="text"
                  value={managerPhone}
                  onChange={(e) => setManagerPhone(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono-num"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-blue-200/70">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  পেমেন্ট লেবেল (যেমন: bKash / Nagad)
                </label>
                <input
                  type="text"
                  value={paymentLabel}
                  onChange={(e) => setPaymentLabel(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  bKash / Nagad পেমেন্ট নম্বর
                </label>
                <input
                  type="text"
                  value={paymentNumber}
                  onChange={(e) => setPaymentNumber(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono-num"
                />
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                মেমোর উপরের বক্সের মটো (Header Motto)
              </label>
              <textarea
                rows={2}
                value={memoHeaderMotto}
                onChange={(e) => setMemoHeaderMotto(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                মেমোর নিচের নোট / মটো (Footer Motto)
              </label>
              <input
                type="text"
                value={memoFooterMotto}
                onChange={(e) => setMemoFooterMotto(e.target.value)}
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Scanner, Session & Privacy Settings */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="p-4 rounded-2xl border border-slate-200 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Volume2 className="w-4 h-4 text-blue-700" />
                বারকোড স্ক্যানার ফিডব্যাক
              </div>
              <label className="flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer">
                <span>স্ক্যানে Beep সাউন্ড চালু</span>
                <input
                  type="checkbox"
                  checked={scannerBeepEnabled}
                  onChange={(e) => setScannerBeepEnabled(e.target.checked)}
                  className="w-4 h-4 accent-blue-700"
                />
              </label>
              <label className="flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer">
                <span>স্ক্যানে Vibration চালু</span>
                <input
                  type="checkbox"
                  checked={scannerVibrateEnabled}
                  onChange={(e) => setScannerVibrateEnabled(e.target.checked)}
                  className="w-4 h-4 accent-blue-700"
                />
              </label>
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Lock className="w-4 h-4 text-blue-700" />
                সেশন লক ও প্রিন্টার কাগজ
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  সেশন অটো-লক টাইমআউট
                </label>
                <select
                  value={sessionTimeoutMinutes}
                  onChange={(e) => setSessionTimeoutMinutes(Number(e.target.value))}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                >
                  <option value={0}>কখনও অটো লক হবে না (ডিফল্ট)</option>
                  <option value={15}>১৫ মিনিট নিষ্ক্রিয় থাকলে</option>
                  <option value={30}>৩০ মিনিট নিষ্ক্রিয় থাকলে</option>
                  <option value={60}>১ ঘণ্টা নিষ্ক্রিয় থাকলে</option>
                  <option value={240}>৪ ঘণ্টা নিষ্ক্রিয় থাকলে</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ডিফল্ট থার্মাল পেপার সাইজ
                </label>
                <select
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as ThermalPaperSize)}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                >
                  <option value="80mm">80mm থার্মাল রোল</option>
                  <option value="58mm">58mm থার্মাল রোল</option>
                </select>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-2xl border border-blue-200 bg-blue-50/50">
            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div className="flex items-start gap-2.5">
                <Shield className="w-5 h-5 text-blue-700 mt-0.5 shrink-0" />
                <div>
                  <span className="text-sm font-bold text-slate-900 block">
                    ভিউয়ার ও এডিটর থেকে কেনা দাম ও লাভ লুকানো রাখুন
                  </span>
                  <span className="text-xs text-slate-600 mt-0.5 block">
                    Viewer এবং Editor ভূমিকায় থাকা স্টাফরা পণ্যের কেনা দাম ও লাভের হিসাব দেখতে পারবে না (শুধুমাত্র Manager, Admin ও Owner দেখতে পারবেন)।
                  </span>
                </div>
              </div>
              <input
                type="checkbox"
                checked={hidePurchasePriceForStaff}
                onChange={(e) => setHidePurchasePriceForStaff(e.target.checked)}
                className="w-5 h-5 mt-0.5 accent-blue-700 cursor-pointer shrink-0"
              />
            </label>
          </div>

          <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-900">
              <HardDrive className="w-4 h-4 text-emerald-700" />
              Google Drive ব্যাকআপ ফোল্ডার শেয়ার লিংক
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              আপনি নিজে Google Drive-এ একটি ফোল্ডার তৈরি করে সেটির Share Link (Editor অনুমতিসহ) এখানে দিলে VIP মেমো PDF ও ডাটাবেস সরাসরি ওই ফোল্ডারেই সেভ ও লোড হবে।
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={driveFolderLink}
                onChange={(e) => {
                  hasEditedDriveRef.current = true;
                  setDriveFolderLink(e.target.value);
                  setDriveTestMsg(null);
                }}
                placeholder="https://drive.google.com/drive/folders/..."
                className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="button"
                onClick={() => void handleTestDriveFolder(false)}
                disabled={isTestingDrive}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                {isTestingDrive ? 'যাচাই হচ্ছে...' : 'ফোল্ডার যাচাই করুন'}
              </button>
              <button
                type="button"
                onClick={() => void handleTestDriveFolder(true)}
                disabled={isTestingDrive}
                className="min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold shrink-0 cursor-pointer"
              >
                অ্যাকাউন্ট বদলান
              </button>
            </div>
            {driveTestMsg && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-semibold border space-y-2 ${
                  driveTestMsg.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                <div>{driveTestMsg.text}</div>
                {driveTestMsg.actionUrl && (
                  <div>
                    <a
                      href={driveTestMsg.actionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold"
                    >
                      {driveTestMsg.actionLabel || 'Google Drive API চালু করুন'} ↗
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="min-h-[46px] px-6 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {isSaving ? 'সংরক্ষণ হচ্ছে...' : 'সব সেটিংস সংরক্ষণ করুন'}
          </button>
        </div>
      </form>

      {/* Wireless POS Thermal Printer Device Manager (Bluetooth + Wi-Fi) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Printer className="w-5 h-5 text-blue-700" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-bold text-slate-900">
                  ওয়্যারলেস POS প্রিন্টার সেটআপ (Bluetooth ও Wi-Fi)
                </h3>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    isBtLiveConnected
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border-slate-300'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isBtLiveConnected ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  {isBtLiveConnected ? 'Connected' : 'Disconnected'}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                কোনো কেবল ছাড়াই ফোন থেকে সরাসরি Bluetooth (Web Bluetooth / SPP) অথবা Wi-Fi POS প্রিন্টার সংযুক্ত করে বাংলা মেমো প্রিন্ট করুন।
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onToggleAutoPrint && (
              <button
                type="button"
                role="switch"
                aria-checked={autoPrintOnSave}
                onClick={() => onToggleAutoPrint(!autoPrintOnSave)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer ${
                  autoPrintOnSave
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 border border-slate-300 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <span>Auto-Print on Save: {autoPrintOnSave ? 'ON' : 'OFF'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleTestPrint()}
              disabled={isPrinterBusy}
              className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              টেস্ট প্রিন্ট ({paperSize})
            </button>
          </div>
        </div>

        {printerMsg && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs font-semibold border ${
              printerMsg.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            {printerMsg.text}
          </div>
        )}

        {savedPrinter && (
          <div className="rounded-xl bg-blue-50 border border-blue-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {savedPrinter.type === 'wifi' ? (
                <Wifi className="w-5 h-5 text-blue-700 shrink-0" />
              ) : (
                <BluetoothConnected className="w-5 h-5 text-blue-700 shrink-0" />
              )}
              <div>
                <div className="text-xs text-blue-700 font-semibold">সংযুক্ত ও সেভকৃত প্রিন্টার</div>
                <div className="text-sm font-bold text-slate-900">
                  {savedPrinter.name} (
                  {savedPrinter.mode === 'web-bluetooth'
                    ? 'Web Bluetooth'
                    : savedPrinter.type === 'bluetooth'
                    ? 'Bluetooth SPP'
                    : 'Wi-Fi'}
                  )
                </div>
                <div className="text-[11px] font-mono-num text-slate-500">{savedPrinter.address}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleDisconnectPrinter()}
              className="min-h-[36px] px-3 rounded-lg border border-red-200 bg-white text-red-600 text-xs font-semibold cursor-pointer"
            >
              সংযোগ বিচ্ছিন্ন
            </button>
          </div>
        )}

        {/* Section 1: Bluetooth Wireless Printers */}
        <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Bluetooth className="w-4 h-4 text-blue-700" />
            Bluetooth প্রিন্টার সংযোগ (Web Bluetooth ও Android SPP)
          </div>
          <div className="flex flex-wrap gap-2">
            {isWebBluetoothSupported() && (
              <button
                type="button"
                onClick={() => void handleSetupWebBluetooth()}
                disabled={isPrinterBusy}
                className="min-h-[40px] px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Bluetooth className="w-4 h-4" />
                Bluetooth Printer Setup (Web BLE)
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleSearchBluetooth()}
              disabled={isPrinterBusy}
              className="min-h-[40px] px-3.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isPrinterBusy ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Bluetooth className="w-4 h-4" />
              )}
              Paired Bluetooth খুঁজুন
            </button>

            <button
              type="button"
              onClick={() => void handleScanBluetooth()}
              disabled={isPrinterBusy}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isPrinterBusy ? 'animate-spin' : ''}`} />
              নতুন Bluetooth স্ক্যান করুন
            </button>

            {isAndroidNative() && (
              <button
                type="button"
                onClick={() => void PosPrinterNative.openBluetoothSettings().catch(() => {})}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-600 text-xs font-semibold cursor-pointer"
              >
                ফোনের Bluetooth সেটিংস
              </button>
            )}
          </div>

          {btPrinters.length > 0 && (
            <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl overflow-hidden">
              {btPrinters.map((device) => (
                <div
                  key={`bt-${device.address}`}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{device.name}</div>
                    <div className="text-xs font-mono-num text-slate-500">
                      Bluetooth · {device.address}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleConnectPrinter(device)}
                    disabled={isPrinterBusy}
                    className="min-h-[36px] px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    সংযুক্ত করুন
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 2: Wi-Fi Wireless Printers */}
        <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Wifi className="w-4 h-4 text-emerald-700" />
              Wi-Fi থার্মাল প্রিন্টার সংযোগ (LAN / Hotspot)
            </div>
            <button
              type="button"
              onClick={() => void handleSearchWifi()}
              disabled={isPrinterBusy}
              className="min-h-[38px] px-3.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isPrinterBusy ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wifi className="w-3.5 h-3.5" />
              )}
              Wi-Fi প্রিন্টার অটো-খুঁজুন
            </button>
          </div>

          {wifiPrinters.length > 0 && (
            <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl overflow-hidden">
              {wifiPrinters.map((device) => (
                <div
                  key={`wifi-${device.address}`}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{device.name}</div>
                    <div className="text-xs font-mono-num text-slate-500">
                      Wi-Fi · {device.address}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleConnectPrinter(device)}
                    disabled={isPrinterBusy}
                    className="min-h-[36px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    সংযুক্ত করুন
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleConnectManualWifi} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end pt-1">
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                প্রিন্টারের নাম
              </label>
              <input
                type="text"
                value={wifiName}
                onChange={(e) => setWifiName(e.target.value)}
                placeholder="Wi-Fi POS প্রিন্টার"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-xs"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Wi-Fi IP ঠিকানা *
              </label>
              <input
                type="text"
                value={wifiHost}
                onChange={(e) => setWifiHost(e.target.value)}
                placeholder="192.168.1.100"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-mono-num"
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Port
              </label>
              <input
                type="number"
                min="1"
                max="65535"
                value={wifiPort}
                onChange={(e) => setWifiPort(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-mono-num"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={isPrinterBusy}
                className="w-full min-h-[40px] px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
              >
                Wi-Fi সেভ
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Master Owner Username & Password Change (Strictly Owner Only) */}
      {canManageMasterPassword && (
        <form
          onSubmit={handleUpdateMasterPassword}
          className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <Lock className="w-5 h-5 text-slate-900" />
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                মাস্টার ওনার ইউজারনেম ও পাসওয়ার্ড পরিবর্তন (Owner Only)
              </h3>
              <p className="text-xs text-slate-500">
                Administration লগইনের Username এবং Password এখান থেকে পরিবর্তন করতে পারবেন। স্টাফ বা Admin এই অংশ দেখতে পারবে না।
              </p>
            </div>
          </div>

          {ownerAuthMsg && (
            <div
              className={`rounded-xl px-4 py-2.5 text-xs font-semibold border ${
                ownerAuthMsg.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {ownerAuthMsg.text}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                বর্তমান পাসওয়ার্ড *
              </label>
              <input
                type="password"
                value={ownerCurrentPass}
                onChange={(e) => setOwnerCurrentPass(e.target.value)}
                placeholder="বর্তমান পাসওয়ার্ড লিখুন"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-slate-900"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                নতুন Administration Username *
              </label>
              <input
                type="text"
                value={ownerNewUsername}
                onChange={(e) => setOwnerNewUsername(e.target.value)}
                placeholder="sujon366"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-slate-900"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর) *
              </label>
              <input
                type="password"
                value={ownerNewPass}
                onChange={(e) => setOwnerNewPass(e.target.value)}
                placeholder="নতুন পাসওয়ার্ড"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-slate-900"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                নতুন পাসওয়ার্ড নিশ্চিত করুন *
              </label>
              <input
                type="password"
                value={ownerConfirmPass}
                onChange={(e) => setOwnerConfirmPass(e.target.value)}
                placeholder="আবার লিখুন"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-slate-900"
                required
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSavingOwnerAuth}
            className="min-h-[44px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            {isSavingOwnerAuth ? 'আপডেট হচ্ছে...' : 'মাস্টার পাসওয়ার্ড আপডেট করুন'}
          </button>
        </form>
      )}
    </div>
  );
}
