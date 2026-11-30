import { type AppActorRole, type StaffRole } from '../types/store';

export interface RolePermissions {
  role: AppActorRole;
  roleLabelBn: string;
  roleLabelEn: string;
  canViewDashboard: boolean;
  canUseCalculator: boolean;
  canViewInvoices: boolean;
  canCreateInvoices: boolean;
  canDeleteInvoices: boolean;
  canViewProducts: boolean;
  canAddProducts: boolean;
  canEditProducts: boolean;
  canDeleteProducts: boolean;
  canManageCategories: boolean;
  canViewReports: boolean;
  canViewProfit: boolean;
  canManageStaff: boolean;
  canAccessAdminSettings: boolean;
  canManageMasterPassword: boolean;
  canManageDriveBackup: boolean;
}

export const STAFF_ROLE_LABELS: Record<StaffRole, { en: string; bn: string; desc: string }> = {
  viewer: {
    en: 'Viewer',
    bn: 'ভিউয়ার',
    desc: 'শুধু পণ্য, স্টক ও ইনভয়েস দেখতে পারবে (কোনো যোগ, এডিট, ডিলিট বা সেটিংস নয়)',
  },
  editor: {
    en: 'Editor',
    bn: 'এডিটর',
    desc: 'ইনভয়েস তৈরি ও পণ্য যোগ/এডিট করতে পারবে (ডিলিট ও লাভ/অ্যাডমিন সেটিংস বন্ধ)',
  },
  manager: {
    en: 'Manager',
    bn: 'ম্যানেজার',
    desc: 'ইনভয়েস, পণ্য, স্টক ও রিপোর্ট পরিচালনা করবে (স্টাফ ও অ্যাডমিন সেটিংস ছাড়া)',
  },
  admin: {
    en: 'Admin',
    bn: 'অ্যাডমিন',
    desc: 'পূর্ণ অপারেশনাল অ্যাক্সেস (মাস্টার ওনার পাসওয়ার্ড পরিবর্তন ছাড়া)',
  },
};

export function getRoleLabel(role: AppActorRole): string {
  if (role === 'owner') return 'মাস্টার ওনার (Administration)';
  const meta = STAFF_ROLE_LABELS[role] || STAFF_ROLE_LABELS.editor;
  return `${meta.en} (${meta.bn})`;
}

export function getRolePermissions(role: AppActorRole): RolePermissions {
  switch (role) {
    case 'owner':
      return {
        role,
        roleLabelBn: 'মাস্টার ওনার',
        roleLabelEn: 'Administration',
        canViewDashboard: true,
        canUseCalculator: true,
        canViewInvoices: true,
        canCreateInvoices: true,
        canDeleteInvoices: true,
        canViewProducts: true,
        canAddProducts: true,
        canEditProducts: true,
        canDeleteProducts: true,
        canManageCategories: true,
        canViewReports: true,
        canViewProfit: true,
        canManageStaff: true,
        canAccessAdminSettings: true,
        canManageMasterPassword: true,
        canManageDriveBackup: true,
      };
    case 'admin':
      return {
        role,
        roleLabelBn: 'অ্যাডমিন',
        roleLabelEn: 'Admin',
        canViewDashboard: true,
        canUseCalculator: true,
        canViewInvoices: true,
        canCreateInvoices: true,
        canDeleteInvoices: true,
        canViewProducts: true,
        canAddProducts: true,
        canEditProducts: true,
        canDeleteProducts: true,
        canManageCategories: true,
        canViewReports: true,
        canViewProfit: true,
        canManageStaff: true,
        canAccessAdminSettings: true,
        canManageMasterPassword: false,
        canManageDriveBackup: true,
      };
    case 'manager':
      return {
        role,
        roleLabelBn: 'ম্যানেজার',
        roleLabelEn: 'Manager',
        canViewDashboard: true,
        canUseCalculator: true,
        canViewInvoices: true,
        canCreateInvoices: true,
        canDeleteInvoices: true,
        canViewProducts: true,
        canAddProducts: true,
        canEditProducts: true,
        canDeleteProducts: true,
        canManageCategories: true,
        canViewReports: true,
        canViewProfit: true,
        canManageStaff: false,
        canAccessAdminSettings: false,
        canManageMasterPassword: false,
        canManageDriveBackup: true,
      };
    case 'editor':
      return {
        role,
        roleLabelBn: 'এডিটর',
        roleLabelEn: 'Editor',
        canViewDashboard: true,
        canUseCalculator: true,
        canViewInvoices: true,
        canCreateInvoices: true,
        canDeleteInvoices: false,
        canViewProducts: true,
        canAddProducts: true,
        canEditProducts: true,
        canDeleteProducts: false,
        canManageCategories: false,
        canViewReports: false,
        canViewProfit: false,
        canManageStaff: false,
        canAccessAdminSettings: false,
        canManageMasterPassword: false,
        canManageDriveBackup: true,
      };
    case 'viewer':
    default:
      return {
        role: 'viewer',
        roleLabelBn: 'ভিউয়ার',
        roleLabelEn: 'Viewer',
        canViewDashboard: true,
        canUseCalculator: false,
        canViewInvoices: true,
        canCreateInvoices: false,
        canDeleteInvoices: false,
        canViewProducts: true,
        canAddProducts: false,
        canEditProducts: false,
        canDeleteProducts: false,
        canManageCategories: false,
        canViewReports: false,
        canViewProfit: false,
        canManageStaff: false,
        canAccessAdminSettings: false,
        canManageMasterPassword: false,
        canManageDriveBackup: false,
      };
  }
}
