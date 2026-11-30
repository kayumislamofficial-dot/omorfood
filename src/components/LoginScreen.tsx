import { useState } from 'react';
import { motion } from 'motion/react';
import { type User } from 'firebase/auth';
import {
  ArrowLeft,
  BadgeCheck,
  Cloud,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { signInWithGoogleDevice, signOutGoogleDevice } from '../lib/firebase';
import { verifyMasterOwnerCredentials } from '../lib/ownerAuth';
import { type OwnerCredentialsRecord, type StaffProfile } from '../types/store';
import { OmorFoodMark } from './BrandLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginScreenProps {
  firebaseUser: User | null;
  isAuthorizedDevice: boolean;
  isOnline: boolean;
  staffList: StaffProfile[];
  staffLoading: boolean;
  customOwnerAuth: OwnerCredentialsRecord | null;
  lockNotice?: string;
  onStaffLogin: (staff: StaffProfile) => void;
  onOwnerLogin: () => void;
  onClearOfflineDevice?: () => void;
}

export function LoginScreen({
  firebaseUser,
  isAuthorizedDevice,
  isOnline,
  staffList,
  staffLoading,
  customOwnerAuth,
  lockNotice,
  onStaffLogin,
  onOwnerLogin,
  onClearOfflineDevice,
}: LoginScreenProps) {
  const [loginMode, setLoginMode] = useState<'staff' | 'admin'>('staff');

  // Staff Login State
  const [staffNameInput, setStaffNameInput] = useState('');
  const [staffIdInput, setStaffIdInput] = useState('');

  // Administration (Owner) Login State
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);

  const handleGoogleConnect = async () => {
    setErrorMsg('');
    setIsConnectingGoogle(true);
    try {
      await signInWithGoogleDevice();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed')) {
        setErrorMsg('Google সাইন-ইন উইন্ডোটি বন্ধ করা হয়েছে। আবার চেষ্টা করুন।');
      } else {
        setErrorMsg('Google ক্লাউড সংযুক্ত করতে সমস্যা হয়েছে।');
      }
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  const handleStaffSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanName = staffNameInput.trim().toLowerCase();
    const cleanCode = staffIdInput.trim().toLowerCase();

    if (!cleanName || !cleanCode) {
      setErrorMsg('অনুগ্রহ করে স্টাফের নাম এবং স্টাফ আইডি (Staff ID) দিন।');
      return;
    }

    if (staffLoading && staffList.length === 0) {
      setErrorMsg('স্টাফ তালিকা লোড হচ্ছে, অনুগ্রহ করে একটু অপেক্ষা করুন।');
      return;
    }

    if (staffList.length === 0) {
      setErrorMsg(
        isAuthorizedDevice
          ? 'এখনও কোনো স্টাফ নিবন্ধিত নেই। নিচের "Administration Login" দিয়ে প্রবেশ করে স্টাফ তৈরি করুন।'
          : 'স্টাফ তালিকা সিঙ্ক করতে প্রথমে ইন্টারনেট চালু করে ক্লাউড সংযুক্ত করুন অথবা "Administration Login" ব্যবহার করুন।'
      );
      return;
    }

    const match = staffList.find((s) => {
      const sName = (s.name || '').trim().toLowerCase();
      const sCode = (s.staffCode || s.id || '').trim().toLowerCase();
      return sName === cleanName && (sCode === cleanCode || s.id.toLowerCase() === cleanCode);
    });

    if (!match) {
      setErrorMsg('Staff Name অথবা Staff ID সঠিক নয়! অনুগ্রহ করে যাচাই করে আবার চেষ্টা করুন।');
      return;
    }

    if (!match.isActive) {
      setErrorMsg('আপনার স্টাফ অ্যাকাউন্টটি বর্তমানে নিষ্ক্রিয় করা হয়েছে। মালিকের সাথে যোগাযোগ করুন।');
      return;
    }

    setStaffNameInput('');
    setStaffIdInput('');
    onStaffLogin(match);
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!adminUsername.trim() || !adminPassword) {
      setErrorMsg('অনুগ্রহ করে Username এবং Password দিন।');
      return;
    }

    setIsChecking(true);
    try {
      const ok = await verifyMasterOwnerCredentials(
        adminUsername,
        adminPassword,
        customOwnerAuth
      );
      if (!ok) {
        setErrorMsg('Administration Username অথবা Password ভুল হয়েছে!');
        setAdminPassword('');
        return;
      }
      setAdminUsername('');
      setAdminPassword('');
      onOwnerLogin();
    } finally {
      setIsChecking(false);
    }
  };

  const hasUnauthorizedGoogle = Boolean(firebaseUser && !isAuthorizedDevice);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/60 to-slate-100 flex items-center justify-center p-4 sm:p-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-md bg-white rounded-3xl border border-slate-200/90 shadow-xl shadow-blue-900/5 overflow-hidden"
      >
        {/* Header */}
        <div
          className={`px-6 py-6 text-white text-center transition-colors ${
            loginMode === 'admin' ? 'bg-slate-900' : 'bg-blue-700'
          }`}
        >
          <div className="inline-flex p-2 rounded-2xl bg-white/10 border border-white/20 mb-3">
            <OmorFoodMark className="w-12 h-12" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">OMAR FOOD</h1>
          <p className="text-xs text-blue-100 mt-1">
            {loginMode === 'admin'
              ? 'ওমর ফুড · Administration Control Panel'
              : 'ওমর ফুড · কালীবাড়ী, ঠাকুরগাঁও · স্টাফ লগইন'}
          </p>
        </div>

        <div className="p-6 sm:p-7">
          {lockNotice && (
            <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-medium text-amber-800">
              {lockNotice}
            </div>
          )}

          {errorMsg && (
            <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {errorMsg}
            </div>
          )}

          {hasUnauthorizedGoogle && (
            <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-center justify-between gap-2">
              <span>সংযুক্ত Google অ্যাকাউন্ট ({firebaseUser?.email}) অনুমোদিত নয়।</span>
              <button
                type="button"
                onClick={() => {
                  onClearOfflineDevice?.();
                  void signOutGoogleDevice();
                }}
                className="font-bold text-amber-800 underline shrink-0 cursor-pointer"
              >
                সাইন আউট
              </button>
            </div>
          )}

          {loginMode === 'staff' ? (
            <form onSubmit={handleStaffSubmit} className="space-y-4">
              <div className="text-center space-y-1 mb-2">
                <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-700 mx-auto flex items-center justify-center mb-1.5">
                  <BadgeCheck className="w-6 h-6" />
                </div>
                <h2 className="text-lg font-bold text-slate-900">স্টাফ লগইন (Staff Login)</h2>
                <p className="text-xs text-slate-500">
                  একবার লগইন করলে লগআউট না করা পর্যন্ত সেশন চালু থাকবে {!isOnline && '· অফলাইন মোড'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Staff Name (স্টাফের নাম) *
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoComplete="username"
                    value={staffNameInput}
                    onChange={(e) => {
                      setErrorMsg('');
                      setStaffNameInput(e.target.value);
                    }}
                    placeholder="যেমন: করিম মিয়া"
                    className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-300 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                    autoFocus
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Staff ID (স্টাফ আইডি) *
                </label>
                <div className="relative">
                  <BadgeCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoComplete="off"
                    value={staffIdInput}
                    onChange={(e) => {
                      setErrorMsg('');
                      setStaffIdInput(e.target.value);
                    }}
                    placeholder="যেমন: STF-101"
                    className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-300 bg-slate-50 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={!staffNameInput.trim() || !staffIdInput.trim()}
                className="w-full min-h-[48px] rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                লগইন করুন (Login)
              </button>

              {!isAuthorizedDevice && isOnline && (
                <button
                  type="button"
                  onClick={handleGoogleConnect}
                  disabled={isConnectingGoogle}
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Cloud className="w-3.5 h-3.5 text-blue-700" />
                  {isConnectingGoogle
                    ? 'ক্লাউড সংযুক্ত হচ্ছে...'
                    : 'ডাটাবেস সিঙ্ক করতে Google সংযুক্ত করুন'}
                </button>
              )}

              <div className="pt-3 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setLoginMode('admin');
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 hover:underline inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Administration Login
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleAdminSubmit} className="space-y-4">
              <div className="text-center space-y-1 mb-2">
                <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-900 mx-auto flex items-center justify-center mb-1.5">
                  <Lock className="w-5 h-5" />
                </div>
                <h2 className="text-lg font-bold text-slate-900">Administration Login</h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  নিরাপত্তার স্বার্থে রিফ্রেশ, ট্যাব বন্ধ অথবা ৫ মিনিট নিষ্ক্রিয় থাকলে স্বয়ংক্রিয়ভাবে লগআউট হবে।
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Username *
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoComplete="username"
                    value={adminUsername}
                    onChange={(e) => {
                      setErrorMsg('');
                      setAdminUsername(e.target.value);
                    }}
                    placeholder="Administration username"
                    className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-300 bg-slate-50 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                    autoFocus
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password *
                </label>
                <div className="relative">
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={adminPassword}
                    onChange={(e) => {
                      setErrorMsg('');
                      setAdminPassword(e.target.value);
                    }}
                    placeholder="••••••••"
                    className="w-full min-h-[46px] pl-4 pr-12 rounded-xl border border-slate-300 bg-slate-50 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 flex items-center justify-center cursor-pointer"
                    aria-label={showAdminPassword ? 'লুকান' : 'দেখুন'}
                  >
                    {showAdminPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isChecking || !adminUsername.trim() || !adminPassword}
                className="w-full min-h-[48px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                {isChecking ? 'যাচাই হচ্ছে...' : 'Administration প্রবেশ'}
              </button>

              <div className="pt-2 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setAdminPassword('');
                    setLoginMode('staff');
                  }}
                  className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  স্টাফ লগইনে ফিরুন
                </button>
              </div>
            </form>
          )}

          <div className="mt-5 pt-4 border-t border-slate-100">
            <PWAInstallButton variant="primary" />
          </div>
        </div>
      </motion.div>
    </div>
  );
}
