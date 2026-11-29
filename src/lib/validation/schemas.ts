/**
 * Input schemas shared by client forms (React Hook Form) and server actions. Server actions
 * always re-validate; the database applies its own constraints as a final layer.
 */
import { z } from 'zod';
import { Constants } from '@/types/database';

const enums = Constants.public.Enums;

const trimmed = (min: number, max: number, label: string) =>
  z.string().trim().min(min, `${label} must be at least ${min} characters`).max(max, `${label} must be at most ${max} characters`);

const optionalText = (max: number) =>
  z.string().trim().max(max, `Must be at most ${max} characters`).transform((value) => (value === '' ? null : value));

export const optionalMoney = z
  .string()
  .trim()
  .regex(/^(\d{1,12}(\.\d{1,2})?)?$/, 'Enter an amount without separators, e.g. 1850000')
  .transform((value) => (value === '' ? null : Number(value)));

export const optionalDate = z
  .string()
  .trim()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Use the date picker (YYYY-MM-DD)')
  .transform((value) => (value === '' ? null : value));

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')).pipe(z.string().max(254));

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/\d/, 'Include at least one number');

export const uuidSchema = z.uuid('Invalid identifier');

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------
export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(128),
});

export const signUpSchema = z.object({
  fullName: trimmed(2, 120, 'Full name'),
  email: emailSchema,
  password: passwordSchema,
  role: z.enum(['candidate', 'hr', 'company_admin'], 'Choose how you will use OfferTrust'),
  acceptTerms: z.literal(true, 'You must accept the terms to continue'),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((data) => data.password === data.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });

export const profileSchema = z.object({
  fullName: trimmed(2, 120, 'Full name'),
  headline: optionalText(160),
});

// ---------------------------------------------------------------------------
// Offers
// ---------------------------------------------------------------------------
export const extractionCorrectionSchema = z.object({
  candidate_name: optionalText(120),
  company_name: optionalText(160),
  job_title: optionalText(120),
  department: optionalText(120),
  currency: z.string().trim().toUpperCase().regex(/^([A-Z]{3})?$/, 'Use a 3-letter currency code').transform((v) => (v === '' ? null : v)),
  annual_ctc: optionalMoney,
  fixed_compensation: optionalMoney,
  variable_compensation: optionalMoney,
  bonus: optionalMoney,
  joining_date: optionalDate,
  issue_date: optionalDate,
  signatory: optionalText(160),
  offer_reference: z.string().trim().toUpperCase().max(64).transform((v) => (v === '' ? null : v)),
  issuer_email: z.string().trim().toLowerCase().max(254).refine((v) => v === '' || z.email().safeParse(v).success, 'Enter a valid email address').transform((v) => (v === '' ? null : v)),
});
export type ExtractionCorrectionInput = z.input<typeof extractionCorrectionSchema>;

export const verificationRequestSchema = z.object({
  documentId: uuidSchema,
  companyId: uuidSchema,
  message: optionalText(1000),
  shareCompensation: z.boolean(),
});

// ---------------------------------------------------------------------------
// Compensation & consent
// ---------------------------------------------------------------------------
export const compensationRecordSchema = z.object({
  label: trimmed(2, 120, 'Label'),
  companyName: trimmed(2, 160, 'Company'),
  jobTitle: trimmed(2, 120, 'Job title'),
  location: optionalText(120),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code'),
  totalCtc: optionalMoney,
  fixedCompensation: optionalMoney,
  variableCompensation: optionalMoney,
  joiningBonus: optionalMoney,
  annualBonus: optionalMoney,
  documentId: z.union([uuidSchema, z.literal('')]).transform((v) => (v === '' ? null : v)),
});
export type CompensationRecordInput = z.input<typeof compensationRecordSchema>;

export const compensationFieldSchema = z.enum(enums.compensation_field);

export const consentRequestSchema = z.object({
  companyId: uuidSchema,
  candidateEmail: emailSchema,
  fields: z.array(compensationFieldSchema).min(1, 'Select at least one field'),
  purpose: trimmed(10, 500, 'Purpose'),
  durationDays: z.number().int().min(1, 'Minimum 1 day').max(90, 'Maximum 90 days'),
});
export type ConsentRequestInput = z.input<typeof consentRequestSchema>;

export const consentDecisionSchema = z.discriminatedUnion('approve', [
  z.object({ approve: z.literal(false), requestId: uuidSchema }),
  z.object({
    approve: z.literal(true),
    requestId: uuidSchema,
    fields: z.array(compensationFieldSchema).min(1, 'Select at least one field to share'),
    durationDays: z.number().int().min(1).max(90),
    compensationRecordId: uuidSchema,
  }),
]);

// ---------------------------------------------------------------------------
// Companies & verification
// ---------------------------------------------------------------------------
export const companyRegistrationSchema = z.object({
  name: trimmed(2, 160, 'Company name'),
  emailDomain: z.string().trim().toLowerCase().regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, 'Enter a domain such as example.com'),
  legalName: optionalText(200),
  website: z.string().trim().refine((v) => v === '' || /^https:\/\/\S+$/.test(v), 'Use a full https:// address').transform((v) => (v === '' ? null : v)),
  registrationNumber: optionalText(64),
  industry: optionalText(80),
  headquarters: optionalText(120),
});
export type CompanyRegistrationInput = z.input<typeof companyRegistrationSchema>;

export const companyUpdateSchema = companyRegistrationSchema.omit({ emailDomain: true }).extend({ companyId: uuidSchema });

export const offerReferenceSchema = z.object({
  companyId: uuidSchema,
  candidateName: trimmed(2, 120, 'Candidate name'),
  candidateEmail: emailSchema,
  jobTitle: trimmed(2, 120, 'Job title'),
  department: optionalText(120),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the issue date'),
  annualCtc: optionalMoney,
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code'),
});
export type OfferReferenceInput = z.input<typeof offerReferenceSchema>;

export const confirmationResponseSchema = z
  .object({
    requestId: uuidSchema,
    decision: z.enum(['confirm', 'dispute']),
    confirmedFields: z.array(z.enum(['candidate_identity', 'offer_reference', 'position', 'issue_date', 'compensation'])),
    notes: optionalText(1000),
  })
  .superRefine((data, ctx) => {
    if (data.decision === 'confirm' && !(data.confirmedFields.includes('candidate_identity') && data.confirmedFields.includes('position'))) {
      ctx.addIssue({ code: 'custom', path: ['confirmedFields'], message: 'Confirm at least the candidate identity and the position' });
    }
    if (data.decision === 'dispute' && (data.notes?.length ?? 0) < 10) {
      ctx.addIssue({ code: 'custom', path: ['notes'], message: 'Explain what is inconsistent (at least 10 characters)' });
    }
  });

export const referenceCheckSchema = z.object({
  companyId: uuidSchema,
  offerReference: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9/-]{3,63}$/, 'Enter the reference printed on the offer'),
  candidateEmail: emailSchema,
  candidateName: optionalText(120),
  jobTitle: optionalText(120),
  message: optionalText(1000),
});
export type ReferenceCheckInput = z.input<typeof referenceCheckSchema>;

// ---------------------------------------------------------------------------
// Fraud reporting & moderation
// ---------------------------------------------------------------------------
export const fraudReportSchema = z
  .object({
    entityType: z.enum(enums.fraud_entity_type),
    entityReference: trimmed(2, 300, 'Reported entity'),
    category: z.enum(enums.fraud_category),
    title: trimmed(5, 160, 'Title'),
    description: trimmed(20, 5000, 'Description'),
    relatedDocumentId: z.union([uuidSchema, z.literal('')]).transform((v) => (v === '' ? null : v)),
    relatedCompanyId: z.union([uuidSchema, z.literal('')]).transform((v) => (v === '' ? null : v)),
  })
  .refine((data) => data.entityType !== 'offer_document' || data.relatedDocumentId !== null, {
    path: ['relatedDocumentId'],
    message: 'Select the offer document you are reporting',
  });
export type FraudReportInput = z.input<typeof fraudReportSchema>;

export const reasonSchema = (min: number) => z.string().trim().min(min, `Provide a reason of at least ${min} characters`).max(3000);

export const caseTransitionSchema = z.object({
  reportId: uuidSchema,
  toStatus: z.enum(enums.fraud_case_status),
  reason: reasonSchema(10),
});

export const registryPublishSchema = z.object({
  reportId: uuidSchema,
  publicEntityReference: trimmed(2, 200, 'Public entity reference'),
  findingSummary: trimmed(20, 2000, 'Finding summary'),
  evidenceIds: z.array(uuidSchema),
});

export const appealSchema = z.object({ reportId: uuidSchema, grounds: reasonSchema(20) });

export const appealDecisionSchema = z.object({
  appealId: uuidSchema,
  overturn: z.boolean(),
  reason: reasonSchema(20),
  newStatus: z.enum(['substantiated', 'unsubstantiated', 'inconclusive']).nullable(),
});
