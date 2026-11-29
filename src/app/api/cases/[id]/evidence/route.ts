import { revalidatePath } from 'next/cache';
import { requireActionSession } from '@/server/auth';
import { AppError, jsonError, unwrap } from '@/server/errors';
import { createAdminClient } from '@/server/supabase/clients';
import { assertSameOrigin, discardUpload, fileFromForm, readMultipart, storeUpload } from '@/server/uploads';
import { uuidSchema } from '@/lib/validation/schemas';

export const runtime = 'nodejs';

/** Evidence upload for a fraud case (reporter or moderator; enforced in the database). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    assertSameOrigin(request);
    const { id: reportId } = await params;
    if (!uuidSchema.safeParse(reportId).success) throw new AppError('not_found');
    const session = await requireActionSession('fraud:report');
    const form = await readMultipart(request);
    const file = fileFromForm(form);
    if (!file) throw new AppError('validation', 'Choose a PDF, PNG or JPEG file to upload.');
    const description = String(form.get('description') ?? '').trim().slice(0, 500);

    const upload = await storeUpload({
      file,
      bucket: 'fraud-evidence',
      folder: reportId,
      actorId: session.userId,
      rateLimit: { action: 'evidence.upload', limit: 30, windowSeconds: 3600 },
    });
    const registration = await createAdminClient().rpc('register_fraud_evidence', {
      p_actor: session.userId,
      p_report_id: reportId,
      p_evidence_id: upload.id,
      p_storage_path: upload.path,
      p_filename: upload.fileName,
      p_mime_type: upload.mimeType,
      p_size_bytes: upload.sizeBytes,
      p_sha256: upload.sha256,
      p_description: description,
    });
    if (registration.error) await discardUpload('fraud-evidence', upload.path);
    unwrap(registration);

    revalidatePath(`/app/reports/${reportId}`);
    revalidatePath(`/app/admin/cases/${reportId}`);
    return Response.json({ evidenceId: upload.id, sha256: upload.sha256 }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
