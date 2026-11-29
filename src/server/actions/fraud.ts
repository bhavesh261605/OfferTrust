'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  appealDecisionSchema, appealSchema, caseTransitionSchema, fraudReportSchema, reasonSchema,
  registryPublishSchema, uuidSchema,
} from '@/lib/validation/schemas';
import { minimumReasonLength } from '@/lib/domain/fraud-workflow';
import { Constants } from '@/types/database';
import { requireActionSession } from '../auth';
import { AppError, runAction, unwrap, type ActionResult } from '../errors';

const enums = Constants.public.Enums;

export async function submitFraudReport(input: unknown): Promise<ActionResult<{ id: string; caseNumber: string }>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('fraud:report');
    const data = fraudReportSchema.parse(input);
    const result = unwrap(
      await supabase.rpc('submit_fraud_report', {
        p_entity_type: data.entityType,
        p_entity_reference: data.entityReference,
        p_category: data.category,
        p_title: data.title,
        p_description: data.description,
        p_related_document_id: data.relatedDocumentId as string,
        p_related_company_id: data.relatedCompanyId as string,
      }),
    );
    revalidatePath('/app/reports');
    return z.object({ id: z.uuid(), caseNumber: z.string() }).parse(result);
  });
}

export async function submitAppeal(reportId: string, grounds: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('fraud:appeal');
    const data = appealSchema.parse({ reportId, grounds });
    unwrap(await supabase.rpc('submit_fraud_appeal', { p_report_id: data.reportId, p_grounds: data.grounds }));
    revalidatePath(`/app/reports/${data.reportId}`);
    revalidatePath('/app/company/reports');
    return null;
  });
}

// ---------------------------------------------------------------------------
// Moderation
// ---------------------------------------------------------------------------
function revalidateCase(reportId: string): void {
  revalidatePath(`/app/admin/cases/${reportId}`);
  revalidatePath('/app/admin/cases');
}

export async function assignCase(reportId: string, moderatorId: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('moderation:investigate');
    unwrap(await supabase.rpc('assign_fraud_case', { p_report_id: uuidSchema.parse(reportId), p_moderator_id: uuidSchema.parse(moderatorId) }));
    revalidateCase(reportId);
    return null;
  });
}

export async function transitionCase(reportId: string, toStatus: string, reason: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('moderation:investigate');
    const data = caseTransitionSchema.parse({ reportId, toStatus, reason });
    reasonSchema(minimumReasonLength(data.toStatus)).parse(data.reason);
    unwrap(await supabase.rpc('transition_fraud_case', { p_report_id: data.reportId, p_to_status: data.toStatus, p_reason: data.reason }));
    revalidateCase(data.reportId);
    return null;
  });
}

export async function addCaseNote(reportId: string, visibility: string, note: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('moderation:investigate');
    unwrap(
      await supabase.rpc('add_case_note', {
        p_report_id: uuidSchema.parse(reportId),
        p_note: z.string().trim().min(3, 'Write a note').max(3000).parse(note),
        p_visibility: z.enum(enums.event_visibility).parse(visibility),
      }),
    );
    revalidateCase(reportId);
    return null;
  });
}

export async function publishRegistryEntry(input: unknown): Promise<ActionResult<{ registryId: string }>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('moderation:manage-registry');
    const data = registryPublishSchema.parse(input);
    const registryId = unwrap(
      await supabase.rpc('publish_registry_entry', {
        p_report_id: data.reportId,
        p_public_entity_reference: data.publicEntityReference,
        p_finding_summary: data.findingSummary,
        p_evidence_ids: data.evidenceIds,
      }),
    );
    revalidateCase(data.reportId);
    revalidatePath('/registry');
    return { registryId };
  });
}

export async function correctRegistryEntry(registryId: string, input: unknown): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('moderation:manage-registry');
    const data = z.object({
      publicEntityReference: z.string().trim().min(2).max(200),
      findingSummary: z.string().trim().min(20).max(2000),
      reason: reasonSchema(10),
    }).parse(input);
    unwrap(
      await supabase.rpc('correct_registry_entry', {
        p_registry_id: uuidSchema.parse(registryId),
        p_public_entity_reference: data.publicEntityReference,
        p_finding_summary: data.findingSummary,
        p_reason: data.reason,
      }),
    );
    revalidatePath('/app/admin/registry');
    revalidatePath('/registry');
    return null;
  });
}

export async function withdrawRegistryEntry(registryId: string, reason: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('moderation:manage-registry');
    unwrap(await supabase.rpc('withdraw_registry_entry', { p_registry_id: uuidSchema.parse(registryId), p_reason: reasonSchema(20).parse(reason) }));
    revalidatePath('/app/admin/registry');
    revalidatePath('/registry');
    return null;
  });
}

export async function decideAppeal(input: unknown): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('moderation:decide-appeals');
    const data = appealDecisionSchema.parse(input);
    if (data.overturn && !data.newStatus) throw new AppError('validation', 'Choose the corrected outcome.');
    unwrap(
      await supabase.rpc('decide_fraud_appeal', {
        p_appeal_id: data.appealId,
        p_overturn: data.overturn,
        p_reason: data.reason,
        p_new_status: (data.overturn ? data.newStatus : null) as 'substantiated',
      }),
    );
    revalidatePath('/app/admin/appeals');
    revalidatePath('/app/admin/cases', 'layout');
    revalidatePath('/registry');
    return null;
  });
}

export async function reviewCompanyVerification(requestId: string, decision: string, reason: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('moderation:review-companies');
    unwrap(
      await supabase.rpc('review_company_verification', {
        p_request_id: uuidSchema.parse(requestId),
        p_decision: z.enum(['approved', 'rejected', 'more_info_required']).parse(decision),
        p_reason: reasonSchema(10).parse(reason),
      }),
    );
    revalidatePath('/app/admin/companies');
    return null;
  });
}

export async function moderateDocument(documentId: string, decision: string, reason: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('moderation:review-documents');
    unwrap(
      await supabase.rpc('moderate_document', {
        p_document_id: uuidSchema.parse(documentId),
        p_decision: z.enum(['rejected', 'flagged', 'pending']).parse(decision),
        p_reason: reasonSchema(20).parse(reason),
      }),
    );
    revalidatePath(`/app/admin/documents/${documentId}`);
    revalidatePath('/app/admin/documents');
    return null;
  });
}

export async function setAccountStatus(userId: string, status: string, reason: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('moderation:manage-accounts');
    unwrap(
      await supabase.rpc('set_account_status', {
        p_user_id: uuidSchema.parse(userId),
        p_status: z.enum(enums.account_status).parse(status),
        p_reason: reasonSchema(20).parse(reason),
      }),
    );
    revalidatePath('/app/admin/users');
    return null;
  });
}
