'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { compensationRecordSchema, consentDecisionSchema, consentRequestSchema, uuidSchema } from '@/lib/validation/schemas';
import type { CompensationField } from '@/lib/domain/consent';
import { requireActionSession } from '../auth';
import { AppError, runAction, unwrap, type ActionResult } from '../errors';

// ---------------------------------------------------------------------------
// Candidate compensation records (RLS: owner only)
// ---------------------------------------------------------------------------
export async function saveCompensationRecord(input: unknown, recordId?: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const { supabase, userId } = await requireActionSession('compensation:manage');
    const data = compensationRecordSchema.parse(input);
    const row = {
      label: data.label,
      company_name: data.companyName,
      job_title: data.jobTitle,
      location: data.location,
      currency: data.currency,
      total_ctc: data.totalCtc,
      fixed_compensation: data.fixedCompensation,
      variable_compensation: data.variableCompensation,
      joining_bonus: data.joiningBonus,
      annual_bonus: data.annualBonus,
      document_id: data.documentId,
    };
    const saved = recordId
      ? unwrap(await supabase.from('compensation_records').update(row).eq('id', uuidSchema.parse(recordId)).select('id').single())
      : unwrap(await supabase.from('compensation_records').insert({ ...row, candidate_id: userId }).select('id').single());
    revalidatePath('/app/compensation');
    return { id: saved.id };
  });
}

export async function deleteCompensationRecord(recordId: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('compensation:manage');
    const { count, error } = await supabase.from('compensation_records').delete({ count: 'exact' }).eq('id', uuidSchema.parse(recordId));
    if (error) unwrap({ data: null, error });
    if (!count) throw new AppError('not_found');
    revalidatePath('/app/compensation');
    return null;
  });
}

/** Creates a compensation record pre-filled from an offer's current extracted details. */
export async function importCompensationFromOffer(documentId: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const id = uuidSchema.parse(documentId);
    const { supabase, userId } = await requireActionSession('compensation:manage');
    const details = unwrap(await supabase.from('current_offer_details').select('*').eq('document_id', id).maybeSingle());
    if (!details) throw new AppError('not_found', 'No extracted details are available for this offer yet.');
    if (!details.company_name || !details.job_title) {
      throw new AppError('validation', 'Add the company name and job title to the offer details first.');
    }
    const saved = unwrap(
      await supabase
        .from('compensation_records')
        .insert({
          candidate_id: userId,
          document_id: id,
          label: `${details.company_name} — ${details.job_title}`.slice(0, 120),
          company_name: details.company_name,
          job_title: details.job_title,
          currency: details.currency ?? 'INR',
          total_ctc: details.annual_ctc,
          fixed_compensation: details.fixed_compensation,
          variable_compensation: details.variable_compensation,
          joining_bonus: details.bonus,
        })
        .select('id')
        .single(),
    );
    revalidatePath('/app/compensation');
    return { id: saved.id };
  });
}

// ---------------------------------------------------------------------------
// Consent workflow
// ---------------------------------------------------------------------------
export async function createConsentRequest(input: unknown): Promise<ActionResult<{ requestId: string }>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('consent:request');
    const data = consentRequestSchema.parse(input);
    const requestId = unwrap(
      await supabase.rpc('create_consent_request', {
        p_company_id: data.companyId,
        p_candidate_email: data.candidateEmail,
        p_fields: data.fields,
        p_purpose: data.purpose,
        p_duration_days: data.durationDays,
      }),
    );
    revalidatePath('/app/sharing');
    return { requestId };
  });
}

export async function cancelConsentRequest(requestId: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('consent:request');
    unwrap(await supabase.rpc('cancel_consent_request', { p_request_id: uuidSchema.parse(requestId) }));
    revalidatePath('/app/sharing');
    return null;
  });
}

export async function respondToConsentRequest(input: unknown): Promise<ActionResult<{ permissionId: string | null }>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('consent:respond');
    const data = consentDecisionSchema.parse(input);
    const permissionId = unwrap(
      await supabase.rpc(
        'respond_to_consent_request',
        data.approve
          ? {
              p_request_id: data.requestId,
              p_approve: true,
              p_fields: data.fields,
              p_duration_days: data.durationDays,
              p_compensation_record_id: data.compensationRecordId,
            }
          : { p_request_id: data.requestId, p_approve: false },
      ),
    );
    revalidatePath('/app/sharing');
    return { permissionId: permissionId ?? null };
  });
}

export async function revokeConsentPermission(permissionId: string, reason?: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('consent:revoke');
    unwrap(
      await supabase.rpc('revoke_consent_permission', {
        p_permission_id: uuidSchema.parse(permissionId),
        p_reason: z.string().max(500).optional().parse(reason) ?? '',
      }),
    );
    revalidatePath('/app/sharing');
    return null;
  });
}

export type SharedCompensationResult =
  | { status: 'granted'; fields: Partial<Record<CompensationField, string | number | null>>; currency: string | null; purpose: string; expiresAt: string; candidateName: string }
  | { status: 'denied'; reason: 'revoked' | 'expired' | 'not_found' };

const sharedResultSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('granted'),
    fields: z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
    currency: z.string().nullable(),
    purpose: z.string(),
    expiresAt: z.string(),
    candidateName: z.string(),
  }),
  z.object({ status: z.literal('denied'), reason: z.enum(['revoked', 'expired', 'not_found']) }),
]);

/** HR access to shared compensation; authorised and logged by the database on every call. */
export async function viewSharedCompensation(permissionId: string): Promise<ActionResult<SharedCompensationResult>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('compensation:view-shared');
    const raw = unwrap(await supabase.rpc('access_shared_compensation', { p_permission_id: uuidSchema.parse(permissionId) }));
    return sharedResultSchema.parse(raw) as SharedCompensationResult;
  });
}
