/**
 * Permission matrix. This drives navigation and server-action guards. The database enforces
 * the same rules independently (RLS + SECURITY DEFINER functions), so a UI or action bug can
 * never grant access on its own.
 */
import type { Enums } from '@/types/database';

export type AppRole = Enums<'app_role'>;

export const ROLES: readonly AppRole[] = ['candidate', 'hr', 'company_admin', 'moderator'];

export const ROLE_LABELS: Readonly<Record<AppRole, string>> = {
  candidate: 'Candidate',
  hr: 'HR professional',
  company_admin: 'Company administrator',
  moderator: 'Platform moderator',
};

/** Roles that may be chosen at self-service sign-up. Moderators are appointed by the platform owner. */
export const SELF_SERVICE_ROLES: readonly AppRole[] = ['candidate', 'hr', 'company_admin'];

export const PERMISSIONS = {
  'offers:upload': ['candidate'],
  'offers:correct': ['candidate'],
  'offers:request-verification': ['candidate'],
  'compensation:manage': ['candidate'],
  'consent:respond': ['candidate'],
  'consent:revoke': ['candidate'],
  'consent:request': ['hr'],
  'compensation:view-shared': ['hr'],
  'verification:reference-check': ['hr'],
  'company:join': ['hr'],
  'company:register': ['company_admin'],
  'company:manage-members': ['company_admin'],
  'company:issue-references': ['company_admin'],
  'company:confirm-offers': ['company_admin'],
  'company:respond-cases': ['company_admin'],
  'fraud:report': ['candidate', 'hr', 'company_admin', 'moderator'],
  'fraud:appeal': ['candidate', 'hr', 'company_admin'],
  'moderation:review-companies': ['moderator'],
  'moderation:review-documents': ['moderator'],
  'moderation:investigate': ['moderator'],
  'moderation:manage-registry': ['moderator'],
  'moderation:decide-appeals': ['moderator'],
  'moderation:manage-accounts': ['moderator'],
  'audit:view-all': ['moderator'],
} as const satisfies Record<string, readonly AppRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: AppRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly AppRole[]).includes(role);
}

export function permissionsFor(role: AppRole): Permission[] {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((permission) => can(role, permission));
}

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
}

export type NavIcon =
  | 'dashboard' | 'offers' | 'compensation' | 'sharing' | 'reports' | 'company' | 'members'
  | 'references' | 'confirmations' | 'verifications' | 'companies' | 'documents' | 'cases'
  | 'registry' | 'appeals' | 'audit' | 'users' | 'notifications' | 'settings';

const NAVIGATION: Readonly<Record<AppRole, readonly NavItem[]>> = {
  candidate: [
    { href: '/app', label: 'Dashboard', icon: 'dashboard' },
    { href: '/app/offers', label: 'My offers', icon: 'offers' },
    { href: '/app/compensation', label: 'Compensation', icon: 'compensation' },
    { href: '/app/sharing', label: 'Sharing & consent', icon: 'sharing' },
    { href: '/app/reports', label: 'Fraud reports', icon: 'reports' },
  ],
  hr: [
    { href: '/app', label: 'Dashboard', icon: 'dashboard' },
    { href: '/app/hr/verifications', label: 'Reference checks', icon: 'verifications' },
    { href: '/app/sharing', label: 'Compensation access', icon: 'sharing' },
    { href: '/app/hr/company', label: 'Company membership', icon: 'company' },
    { href: '/app/reports', label: 'Fraud reports', icon: 'reports' },
  ],
  company_admin: [
    { href: '/app', label: 'Dashboard', icon: 'dashboard' },
    { href: '/app/company', label: 'Company profile', icon: 'company' },
    { href: '/app/company/confirmations', label: 'Confirmations', icon: 'confirmations' },
    { href: '/app/company/references', label: 'Offer references', icon: 'references' },
    { href: '/app/company/members', label: 'HR members', icon: 'members' },
    { href: '/app/company/reports', label: 'Cases about us', icon: 'reports' },
  ],
  moderator: [
    { href: '/app', label: 'Dashboard', icon: 'dashboard' },
    { href: '/app/admin/cases', label: 'Investigations', icon: 'cases' },
    { href: '/app/admin/documents', label: 'Flagged offers', icon: 'documents' },
    { href: '/app/admin/companies', label: 'Company reviews', icon: 'companies' },
    { href: '/app/admin/registry', label: 'Registry', icon: 'registry' },
    { href: '/app/admin/appeals', label: 'Appeals', icon: 'appeals' },
    { href: '/app/admin/users', label: 'Accounts', icon: 'users' },
    { href: '/app/admin/audit', label: 'Audit log', icon: 'audit' },
  ],
};

export function navigationFor(role: AppRole): readonly NavItem[] {
  return NAVIGATION[role];
}
