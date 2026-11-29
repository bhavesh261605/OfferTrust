import { NextResponse } from 'next/server';
import { requireActionSession } from '@/server/auth';
import { AppError, jsonError } from '@/server/errors';
import { uuidSchema } from '@/lib/validation/schemas';

export const runtime = 'nodejs';

const SIGNED_URL_TTL_SECONDS = 60;

const SOURCES = {
  offer: { table: 'offer_documents', column: 'storage_path', bucket: 'offer-documents' },
  evidence: { table: 'fraud_evidence', column: 'storage_path', bucket: 'fraud-evidence' },
  company: { table: 'company_verification_requests', column: 'evidence_path', bucket: 'company-documents' },
} as const;

type FileKind = keyof typeof SOURCES;

/**
 * Redirects to a 60-second signed URL. Both the record lookup and the URL signing run as the
 * signed-in user, so database RLS and storage policies must both authorise the access.
 * Files are never exposed through permanent public URLs.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ kind: string; id: string }> }): Promise<Response> {
  try {
    const { kind, id } = await params;
    if (!Object.hasOwn(SOURCES, kind) || !uuidSchema.safeParse(id).success) throw new AppError('not_found');
    const source = SOURCES[kind as FileKind];
    const { supabase } = await requireActionSession();

    let path: string | null = null;
    if (source.table === 'company_verification_requests') {
      const { data } = await supabase.from(source.table).select('evidence_path').eq('id', id).maybeSingle();
      path = data?.evidence_path ?? null;
    } else {
      const { data } = await supabase.from(source.table).select('storage_path').eq('id', id).maybeSingle();
      path = data?.storage_path ?? null;
    }
    if (!path) throw new AppError('not_found');

    const { data: signed, error } = await supabase.storage.from(source.bucket).createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (error || !signed) throw new AppError('not_found');
    const response = NextResponse.redirect(signed.signedUrl, 303);
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
