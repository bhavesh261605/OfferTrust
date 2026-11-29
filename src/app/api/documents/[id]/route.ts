import { requireActionSession } from '@/server/auth';
import { AppError, jsonError, unwrap } from '@/server/errors';
import { uuidSchema } from '@/lib/validation/schemas';

export const runtime = 'nodejs';

/** Lightweight processing status used for polling while a document is analysed (RLS-scoped). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) throw new AppError('not_found');
    const { supabase } = await requireActionSession();
    const document = unwrap(
      await supabase
        .from('offer_documents')
        .select('id, processing_status, verification_status, risk_level, risk_score, updated_at')
        .eq('id', id)
        .maybeSingle(),
    );
    if (!document) throw new AppError('not_found');
    return Response.json(document, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return jsonError(error);
  }
}
