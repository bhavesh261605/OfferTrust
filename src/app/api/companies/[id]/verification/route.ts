import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/server/auth';
import { AppError, jsonError, unwrap } from '@/server/errors';
import { createAdminClient } from '@/server/supabase/clients';
import { assertSameOrigin, discardUpload, fileFromForm, readMultipart, storeUpload, type StoredUpload } from '@/server/uploads';
import { uuidSchema } from '@/lib/validation/schemas';

export const runtime = 'nodejs';

/** Company verification submission with an optional supporting document. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { id: companyId } = await params;
    if (!uuidSchema.safeParse(companyId).success) throw new AppError('not_found');
    const session = await requireActionSession('company:register');
    const form = await readMultipart(request);
    const statement = String(form.get('statement') ?? '').trim();
    if (statement.length < 20 || statement.length > 2000) {
      throw new AppError('validation', 'Describe your company and authority in 20 to 2000 characters.', {
        statement: ['Describe your company and authority in 20 to 2000 characters.'],
      });
    }

    const file = fileFromForm(form);
    let upload: StoredUpload | null = null;
    if (file) {
      upload = await storeUpload({
        file,
        bucket: 'company-documents',
        folder: companyId,
        actorId: session.userId,
        rateLimit: { action: 'company_document.upload', limit: 10, windowSeconds: 3600 },
      });
    }

    const result = await createAdminClient().rpc('submit_company_verification', {
      p_actor: session.userId,
      p_company_id: companyId,
      p_statement: statement,
      p_evidence_path: upload?.path as string,
      p_evidence_filename: upload?.fileName as string,
      p_evidence_sha256: upload?.sha256 as string,
    });
    if (result.error && upload) await discardUpload('company-documents', upload.path);
    const requestId = unwrap(result);

    revalidatePath('/app/company');
    return Response.json({ requestId }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
