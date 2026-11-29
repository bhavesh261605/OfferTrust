import { describe, expect, it } from 'vitest';
import { can, navigationFor, permissionsFor, ROLES, SELF_SERVICE_ROLES } from '@/lib/auth/permissions';
import { daysRemaining, expiryFromDuration, grantableFields, isPermissionActive, permissionState } from '@/lib/domain/consent';
import { canTransitionCase, minimumReasonLength, moderatorTransitions } from '@/lib/domain/fraud-workflow';
import { canTransitionVerification, isAuthoritativeOutcome } from '@/lib/domain/verification-state';

describe('consent state', () => {
  const now = new Date('2026-11-29T12:00:00Z');

  it('distinguishes active, expired and revoked permissions', () => {
    expect(permissionState({ expires_at: '2026-12-01T00:00:00Z', revoked_at: null }, now)).toBe('active');
    expect(permissionState({ expires_at: '2026-11-29T11:59:59Z', revoked_at: null }, now)).toBe('expired');
    expect(permissionState({ expires_at: '2026-11-29T12:00:00Z', revoked_at: null }, now)).toBe('expired');
    expect(permissionState({ expires_at: '2026-12-01T00:00:00Z', revoked_at: '2026-11-28T00:00:00Z' }, now)).toBe('revoked');
    expect(isPermissionActive({ expires_at: '2026-12-01T00:00:00Z', revoked_at: null }, now)).toBe(true);
  });

  it('only grants requested fields, in canonical order', () => {
    expect(grantableFields(['job_title', 'total_ctc'], ['total_ctc', 'location', 'job_title'])).toEqual(['total_ctc', 'job_title']);
    expect(grantableFields(['job_title'], [])).toEqual([]);
  });

  it('computes expiry and remaining days', () => {
    expect(expiryFromDuration(7, now).toISOString()).toBe('2026-12-06T12:00:00.000Z');
    expect(daysRemaining('2026-12-01T12:00:00Z', now)).toBe(2);
    expect(daysRemaining('2026-11-01T00:00:00Z', now)).toBe(0);
  });
});

describe('verification state machine', () => {
  it('only allows authoritative outcomes through valid paths', () => {
    expect(canTransitionVerification('pending', 'verified')).toBe(true);
    expect(canTransitionVerification('flagged', 'verified')).toBe(true);
    expect(canTransitionVerification('verified', 'flagged')).toBe(false);
    expect(canTransitionVerification('verified', 'pending')).toBe(false);
    expect(canTransitionVerification('rejected', 'pending')).toBe(false);
    expect(canTransitionVerification('rejected', 'rejected')).toBe(true);
    expect(isAuthoritativeOutcome('verified')).toBe(true);
    expect(isAuthoritativeOutcome('flagged')).toBe(false);
  });
});

describe('investigation workflow', () => {
  it('enforces the documented case lifecycle', () => {
    expect(canTransitionCase('submitted', 'under_review')).toBe(true);
    expect(canTransitionCase('submitted', 'substantiated')).toBe(false);
    expect(canTransitionCase('closed', 'under_review')).toBe(false);
    expect(canTransitionCase('substantiated', 'appealed')).toBe(true);
  });

  it('does not offer appeal transitions to moderators', () => {
    expect(moderatorTransitions('substantiated')).toEqual(['closed']);
    expect(moderatorTransitions('appealed')).toEqual([]);
    expect(moderatorTransitions('under_review')).toContain('substantiated');
  });

  it('requires longer reasons for decisions', () => {
    expect(minimumReasonLength('substantiated')).toBe(20);
    expect(minimumReasonLength('under_review')).toBe(10);
  });
});

describe('permission matrix', () => {
  it('keeps moderator capabilities exclusive to moderators', () => {
    for (const role of ROLES.filter((r) => r !== 'moderator')) {
      expect(can(role, 'moderation:investigate')).toBe(false);
      expect(can(role, 'moderation:manage-registry')).toBe(false);
      expect(can(role, 'audit:view-all')).toBe(false);
    }
    expect(can('moderator', 'moderation:decide-appeals')).toBe(true);
  });

  it('assigns consent capabilities to the right side', () => {
    expect(can('hr', 'consent:request')).toBe(true);
    expect(can('candidate', 'consent:request')).toBe(false);
    expect(can('candidate', 'consent:revoke')).toBe(true);
    expect(can('hr', 'consent:revoke')).toBe(false);
    expect(can('company_admin', 'compensation:view-shared')).toBe(false);
    expect(can(null, 'fraud:report')).toBe(false);
  });

  it('does not allow self-service moderator sign-up', () => {
    expect(SELF_SERVICE_ROLES).not.toContain('moderator');
  });

  it('only shows navigation each role is permitted to use', () => {
    expect(navigationFor('candidate').map((n) => n.href)).not.toContain('/app/admin/cases');
    expect(navigationFor('hr').some((n) => n.href.startsWith('/app/company'))).toBe(false);
    expect(navigationFor('moderator').map((n) => n.href)).toContain('/app/admin/audit');
    expect(permissionsFor('candidate')).toContain('offers:upload');
  });
});
