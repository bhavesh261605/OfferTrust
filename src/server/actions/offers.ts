'use server';

import { revalidatePath } from 'next/cache';
import { EXTRACTED_FIELD_KEYS } from '@/lib/domain/extraction/parse-offer-text';
import { extractionCorrectionSchema, uuidSchema, verificationRequestSchema } from '@/lib/validation/schemas';
import type { Json } from '@/types/database';
import { requireActionSession } from '../auth';
import { AppError, runAction, unwrap, type ActionResult } from '../errors';
import { analyzeDocument } from '../pipeline/process-document';

/**
 * Records a candidate correction as a new extraction version (only changed fields), then
 * re-runs the rules engine so the analysis reflects the correction. Corrections that move
 * key values away from the automated reading are themselves flagged (rule COR-001).
 */
export async function correctExtraction(documentId: string, input: unknown): Promise<ActionResult<{ version: number }>> {
  return runAction(async () => {
    const id = uuidSchema.parse(documentId);
    const { supabase } = await requireActionSession('offers:correct');
    const values = extractionCorrectionSchema.parse(input);
    const current = unwrap(await supabase.from('current_offer_details').select('*').eq('document_id', id).maybeSingle());

    const proposed: Record<string, string | number | null> = {
      ...values,
      issuer_domain: values.issuer_email ? (values.issuer_email.split('@')[1] ?? null) : null,
    };
    const changes: Record<string, string | number | null> = {};
    for (const key of EXTRACTED_FIELD_KEYS) {
      const before = current?.[key] ?? null;
      const after = proposed[key] ?? null;
      const normalizedBefore = typeof before === 'number' || typeof after === 'number' ? (before === null ? null : Number(before)) : before;
      if (normalizedBefore !== after) changes[key] = after;
    }
    if (Object.keys(changes).length === 0) throw new AppError('validation', 'No changes to save.');

    const version = unwrap(await supabase.rpc('correct_extracted_details', { p_document_id: id, p_changes: changes as Json }));
    await analyzeDocument(id);
    revalidatePath(`/app/offers/${id}`);
    return { version };
  });
}

export async function requestVerification(input: unknown): Promise<ActionResult<{ requestId: string }>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('offers:request-verification');
    const data = verificationRequestSchema.parse(input);
    const requestId = unwrap(
      await supabase.rpc('request_document_verification', {
        p_document_id: data.documentId,
        p_company_id: data.companyId,
        p_message: data.message as string,
        p_share_compensation: data.shareCompensation,
      }),
    );
    revalidatePath(`/app/offers/${data.documentId}`);
    return { requestId };
  });
}

export async function cancelVerificationRequest(requestId: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession();
    unwrap(await supabase.rpc('cancel_verification_request', { p_request_id: uuidSchema.parse(requestId) }));
    revalidatePath('/app', 'layout');
    return null;
  });
}
