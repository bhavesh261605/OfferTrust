import { after } from 'next/server';
import { requireActionSession } from '@/server/auth';
import { AppError, jsonError, unwrap } from '@/server/errors';
import { processDocument } from '@/server/pipeline/process-document';
import { createAdminClient } from '@/server/supabase/clients';
import { assertSameOrigin, discardUpload, fileFromForm, readMultipart, storeUpload } from '@/server/uploads';

export const runtime = 'nodejs';
export const maxDuration = 120;

/**
 * Offer upload: authenticate → validate → SHA-256 fingerprint (server-side) → private storage
 * → register with exact-duplicate detection → respond. OCR, extraction and analysis continue
 * asynchronously after the response is sent.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const session = await requireActionSession('offers:upload');
    const form = await readMultipart(request);
    const file = fileFromForm(form);
    if (!file) throw new AppError('validation', 'Choose a PDF, PNG or JPEG file to upload.');

    const upload = await storeUpload({
      file,
      bucket: 'offer-documents',
      folder: session.userId,
      actorId: session.userId,
      rateLimit: { action: 'document.upload', limit: 20, windowSeconds: 3600 },
    });

    const admin = createAdminClient();
    const registration = await admin.rpc('register_offer_document', {
      p_owner: session.userId,
      p_document_id: upload.id,
      p_storage_path: upload.path,
      p_filename: upload.fileName,
      p_mime_type: upload.mimeType,
      p_size_bytes: upload.sizeBytes,
      p_sha256: upload.sha256,
    });
    if (registration.error) {
      await discardUpload('offer-documents', upload.path);
    }
    const result = unwrap(registration);

    after(() => processDocument(upload.id));
    return Response.json(result, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
