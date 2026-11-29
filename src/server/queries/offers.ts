import 'server-only';
import type { Finding } from '@/lib/domain/risk/types';
import type { Json, Tables } from '@/types/database';
import { unwrap } from '../errors';
import type { AppSupabaseClient } from '../supabase/clients';

export interface OfferDetail {
  document: Tables<'offer_documents'>;
  fingerprint: Tables<'document_fingerprints'> | null;
  versions: Tables<'extracted_offer_details'>[];
  analysis: (Omit<Tables<'verification_results'>, 'findings'> & { findings: Finding[] }) | null;
  requests: (Tables<'verification_requests'> & { companies: { name: string } | null })[];
  evidence: (Tables<'verification_evidence'> & { companies: { name: string } | null })[];
}

function parseFindings(value: Json): Finding[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Finding & Json => typeof item === 'object' && item !== null && 'ruleId' in item) as unknown as Finding[];
}

/** Loads everything shown on an offer's detail page in parallel, scoped by RLS. */
export async function loadOfferDetail(supabase: AppSupabaseClient, documentId: string): Promise<OfferDetail | null> {
  const document = unwrap(await supabase.from('offer_documents').select('*').eq('id', documentId).maybeSingle());
  if (!document) return null;
  const [fingerprint, versions, analysis, requests, evidence] = await Promise.all([
    supabase.from('document_fingerprints').select('*').eq('document_id', documentId).maybeSingle(),
    supabase.from('extracted_offer_details').select('*').eq('document_id', documentId).order('version', { ascending: false }),
    supabase.from('verification_results').select('*').eq('document_id', documentId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('verification_requests').select('*, companies(name)').eq('document_id', documentId).order('created_at', { ascending: false }),
    supabase.from('verification_evidence').select('*, companies(name)').eq('document_id', documentId).order('created_at', { ascending: false }),
  ]);
  const latest = unwrap(analysis);
  return {
    document,
    fingerprint: unwrap(fingerprint),
    versions: unwrap(versions),
    analysis: latest ? { ...latest, findings: parseFindings(latest.findings) } : null,
    requests: unwrap(requests),
    evidence: unwrap(evidence),
  };
}
