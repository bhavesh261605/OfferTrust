'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  companyRegistrationSchema, companyUpdateSchema, confirmationResponseSchema, offerReferenceSchema,
  referenceCheckSchema, uuidSchema,
} from '@/lib/validation/schemas';
import { requireActionSession } from '../auth';
import { runAction, unwrap, type ActionResult } from '../errors';

export async function registerCompany(input: unknown): Promise<ActionResult<{ companyId: string }>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('company:register');
    const data = companyRegistrationSchema.parse(input);
    const companyId = unwrap(
      await supabase.rpc('register_company', {
        p_name: data.name,
        p_email_domain: data.emailDomain,
        p_legal_name: data.legalName as string,
        p_website: data.website as string,
        p_registration_number: data.registrationNumber as string,
        p_industry: data.industry as string,
        p_headquarters: data.headquarters as string,
      }),
    );
    revalidatePath('/app', 'layout');
    return { companyId };
  });
}

export async function updateCompany(input: unknown): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('company:register');
    const data = companyUpdateSchema.parse(input);
    unwrap(
      await supabase
        .from('companies')
        .update({
          name: data.name,
          legal_name: data.legalName,
          website: data.website,
          registration_number: data.registrationNumber,
          industry: data.industry,
          headquarters: data.headquarters,
        })
        .eq('id', data.companyId)
        .select('id')
        .single(),
    );
    revalidatePath('/app/company');
    return null;
  });
}

export async function decideMembership(memberId: string, approve: boolean): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('company:manage-members');
    unwrap(await supabase.rpc('decide_company_membership', { p_member_id: uuidSchema.parse(memberId), p_approve: z.boolean().parse(approve) }));
    revalidatePath('/app/company/members');
    return null;
  });
}

export async function removeMember(memberId: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('company:manage-members');
    unwrap(await supabase.rpc('remove_company_member', { p_member_id: uuidSchema.parse(memberId) }));
    revalidatePath('/app/company/members');
    return null;
  });
}

export async function issueOfferReference(input: unknown): Promise<ActionResult<{ referenceCode: string }>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('company:issue-references');
    const data = offerReferenceSchema.parse(input);
    const result = unwrap(
      await supabase.rpc('issue_offer_reference', {
        p_company_id: data.companyId,
        p_candidate_name: data.candidateName,
        p_candidate_email: data.candidateEmail,
        p_job_title: data.jobTitle,
        p_issue_date: data.issueDate,
        p_department: data.department as string,
        p_annual_ctc: data.annualCtc as number,
        p_currency: data.currency,
      }),
    );
    revalidatePath('/app/company/references');
    return z.object({ referenceCode: z.string() }).parse(result);
  });
}

export async function revokeOfferReference(referenceId: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('company:issue-references');
    unwrap(await supabase.rpc('revoke_offer_reference', { p_reference_id: uuidSchema.parse(referenceId) }));
    revalidatePath('/app/company/references');
    return null;
  });
}

export async function respondToVerificationRequest(input: unknown): Promise<ActionResult<{ confirmationCode: string | null }>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('company:confirm-offers');
    const data = confirmationResponseSchema.parse(input);
    const code = unwrap(
      await supabase.rpc('respond_to_verification_request', {
        p_request_id: data.requestId,
        p_decision: data.decision,
        p_confirmed_fields: data.decision === 'confirm' ? data.confirmedFields : [],
        p_notes: data.notes as string,
      }),
    );
    revalidatePath('/app/company/confirmations');
    revalidatePath(`/app/company/confirmations/${data.requestId}`);
    return { confirmationCode: code ?? null };
  });
}

export async function respondToCase(reportId: string, response: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('company:respond-cases');
    unwrap(
      await supabase.rpc('respond_to_fraud_case', {
        p_report_id: uuidSchema.parse(reportId),
        p_response: z.string().trim().min(20, 'Responses need at least 20 characters').max(3000).parse(response),
      }),
    );
    revalidatePath('/app/company/reports');
    return null;
  });
}

// ---------------------------------------------------------------------------
// HR
// ---------------------------------------------------------------------------
export async function requestCompanyMembership(companyId: string): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('company:join');
    unwrap(await supabase.rpc('request_company_membership', { p_company_id: uuidSchema.parse(companyId) }));
    revalidatePath('/app/hr/company');
    return null;
  });
}

export async function createReferenceCheck(input: unknown): Promise<ActionResult<{ requestId: string }>> {
  return runAction(async () => {
    const { supabase } = await requireActionSession('verification:reference-check');
    const data = referenceCheckSchema.parse(input);
    const requestId = unwrap(
      await supabase.rpc('create_reference_check', {
        p_company_id: data.companyId,
        p_offer_reference: data.offerReference,
        p_candidate_email: data.candidateEmail,
        p_candidate_name: data.candidateName as string,
        p_job_title: data.jobTitle as string,
        p_message: data.message as string,
      }),
    );
    revalidatePath('/app/hr/verifications');
    return { requestId };
  });
}
