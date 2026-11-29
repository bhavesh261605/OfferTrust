/**
 * Consent model helpers for the UI. Authorisation itself is evaluated in the database on every
 * request (public.access_shared_compensation); these helpers only describe state.
 */
import type { Enums } from '@/types/database';

export type CompensationField = Enums<'compensation_field'>;

export const COMPENSATION_FIELDS: readonly { field: CompensationField; label: string; monetary: boolean }[] = [
  { field: 'total_ctc', label: 'Total CTC', monetary: true },
  { field: 'fixed_compensation', label: 'Fixed compensation', monetary: true },
  { field: 'variable_compensation', label: 'Variable compensation', monetary: true },
  { field: 'joining_bonus', label: 'Joining bonus', monetary: true },
  { field: 'annual_bonus', label: 'Annual bonus', monetary: true },
  { field: 'job_title', label: 'Job title', monetary: false },
  { field: 'company', label: 'Company', monetary: false },
  { field: 'location', label: 'Location', monetary: false },
  { field: 'verification_status', label: 'Verification status', monetary: false },
];

export function fieldLabel(field: CompensationField): string {
  return COMPENSATION_FIELDS.find((entry) => entry.field === field)?.label ?? field;
}

export type PermissionState = 'active' | 'expired' | 'revoked';

export function permissionState(
  permission: { expires_at: string; revoked_at: string | null },
  now: Date = new Date(),
): PermissionState {
  if (permission.revoked_at) return 'revoked';
  return new Date(permission.expires_at).getTime() <= now.getTime() ? 'expired' : 'active';
}

export function isPermissionActive(permission: { expires_at: string; revoked_at: string | null }, now: Date = new Date()): boolean {
  return permissionState(permission, now) === 'active';
}

/** Fields a candidate may grant: a non-empty subset of the requested fields, in canonical order. */
export function grantableFields(requested: readonly CompensationField[], selected: readonly CompensationField[]): CompensationField[] {
  const requestedSet = new Set(requested);
  const selectedSet = new Set(selected.filter((field) => requestedSet.has(field)));
  return COMPENSATION_FIELDS.map((entry) => entry.field).filter((field) => selectedSet.has(field));
}

export function expiryFromDuration(days: number, from: Date = new Date()): Date {
  return new Date(from.getTime() + days * 86_400_000);
}

export function daysRemaining(expiresAt: string, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now.getTime()) / 86_400_000));
}
