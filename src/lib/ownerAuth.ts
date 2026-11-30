import { generateSaltHex, hashPin, verifyPin } from './crypto';
import { type OwnerCredentialsRecord } from '../types/store';

export const DEFAULT_OWNER_USERNAME = 'sujon366';
const DEFAULT_OWNER_AUTH_KEY = 'sujon366';

export const ADMIN_INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;

export const MASTER_OWNER_SESSION_ID = 'master-owner';
export const MASTER_OWNER_DISPLAY_NAME = 'OMAR FOOD Owner';

export async function verifyMasterOwnerCredentials(
  usernameInput: string,
  passwordInput: string,
  customCreds: OwnerCredentialsRecord | null
): Promise<boolean> {
  const cleanUser = usernameInput.trim().toLowerCase();
  if (!cleanUser || !passwordInput) return false;

  if (customCreds && customCreds.username && customCreds.passHash && customCreds.passSalt) {
    if (cleanUser !== customCreds.username.trim().toLowerCase()) {
      return false;
    }
    return verifyPin(passwordInput, customCreds.passSalt, customCreds.passHash);
  }

  return cleanUser === DEFAULT_OWNER_USERNAME && passwordInput === DEFAULT_OWNER_AUTH_KEY;
}

export async function buildOwnerCredentialsRecord(
  newUsername: string,
  newPassword: string,
  updatedBy = MASTER_OWNER_SESSION_ID
): Promise<OwnerCredentialsRecord> {
  const cleanUser = newUsername.trim().toLowerCase();
  if (cleanUser.length < 4 || !/^[a-zA-Z0-9_.\-]+$/.test(cleanUser)) {
    throw new Error('ইউজারনেম কমপক্ষে ৪ অক্ষরের হতে হবে (ইংরেজি অক্ষর, সংখ্যা, _, -, .)।');
  }
  if (newPassword.length < 6) {
    throw new Error('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
  }
  const passSalt = generateSaltHex(16);
  const passHash = await hashPin(newPassword, passSalt);
  return {
    username: cleanUser,
    passHash,
    passSalt,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
}
