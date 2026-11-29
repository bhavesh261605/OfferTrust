import 'server-only';
import { z } from 'zod';
import type { AnalysisContext } from '@/lib/domain/risk/types';

const nullableString = z.string().nullable().optional().transform((v) => v ?? null);
const nullableNumber = z.coerce.number().nullable().optional().transform((v) => (v === undefined ? null : v));

const extractionSchema = z
  .object({
    version: nullableNumber,
    source: z.enum(['automated', 'user_correction']).nullable().optional(),
    candidate_name: nullableString,
    company_name: nullableString,
    job_title: nullableString,
    department: nullableString,
    currency: nullableString,
    annual_ctc: nullableNumber,
    fixed_compensation: nullableNumber,
    variable_compensation: nullableNumber,
    bonus: nullableNumber,
    joining_date: nullableString,
    issue_date: nullableString,
    signatory: nullableString,
    offer_reference: nullableString,
    issuer_email: nullableString,
    issuer_domain: nullableString,
  })
  .nullable();

const contextSchema = z.object({
  document: z.object({ metadata: z.record(z.string(), z.unknown()).default({}) }),
  ownerName: z.string().nullable(),
  current: extractionSchema,
  automated: extractionSchema,
  matches: z.array(
    z.object({
      matchType: z.enum(['exact', 'same_text', 'similar', 'shared_reference']),
      similarity: z.coerce.number(),
      sameOwner: z.boolean(),
      documentId: z.string().nullable(),
      uploadedAt: z.string(),
      sameCandidate: z.boolean().nullable(),
      sameCompany: z.boolean().nullable(),
      sameReference: z.boolean().nullable(),
      compensationDiffers: z.boolean().nullable().transform((v) => v ?? false),
    }),
  ),
  company: z
    .object({
      id: z.string(),
      name: z.string(),
      emailDomain: z.string(),
      verificationStatus: z.enum(['unverified', 'pending', 'verified', 'rejected', 'suspended']),
      issuesReferences: z.boolean(),
    })
    .nullable(),
  reference: z
    .object({
      companyId: z.string(),
      candidateName: z.string(),
      candidateEmail: z.string(),
      jobTitle: z.string(),
      issueDate: z.string(),
      annualCtc: nullableNumber,
      status: z.enum(['issued', 'confirmed', 'revoked']),
    })
    .nullable(),
  verifiedDomains: z.array(z.object({ name: z.string(), domain: z.string() })),
  registryHits: z.array(z.object({ caseNumber: z.string(), reference: z.string() })),
  companyDisputed: z.boolean(),
  companyId: z.string().nullable(),
});

const metadataSchema = z.object({
  provider: z.string().optional(),
  textLayer: z.boolean().optional(),
  extractionConfidence: z.number().nullable().optional(),
  pdf: z
    .object({
      producer: z.string().nullable().optional(),
      creator: z.string().nullable().optional(),
      creationDate: z.string().nullable().optional(),
      modificationDate: z.string().nullable().optional(),
      hasDigitalSignature: z.boolean().optional(),
    })
    .nullable()
    .optional(),
});

/** Validates the JSON returned by public.get_analysis_context into a typed engine context. */
export function parseAnalysisContext(raw: unknown, now: Date = new Date()): { context: AnalysisContext; companyId: string | null } {
  const parsed = contextSchema.parse(raw);
  const metadata = metadataSchema.parse(parsed.document.metadata);
  return {
    companyId: parsed.companyId,
    context: {
      now,
      ownerName: parsed.ownerName,
      current: parsed.current,
      automated: parsed.automated,
      metadata,
      matches: parsed.matches,
      company: parsed.company,
      reference: parsed.reference,
      verifiedDomains: parsed.verifiedDomains,
      registryHits: parsed.registryHits,
      companyDisputed: parsed.companyDisputed,
    },
  };
}
