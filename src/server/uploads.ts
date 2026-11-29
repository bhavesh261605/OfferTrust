import 'server-only';
import { randomUUID } from 'node:crypto';
import { MAX_UPLOAD_BYTES, sanitizeFileName, validateUpload, type AcceptedMimeType } from '@/lib/domain/files';
import { sha256Hex } from '@/lib/domain/hashing';
import { AppError, unwrap } from './errors';
import { createAdminClient } from './supabase/clients';

export type PrivateBucket = 'offer-documents' | 'fraud-evidence' | 'company-documents';

export interface StoredUpload {
  id: string;
  path: string;
  fileName: string;
  mimeType: AcceptedMimeType;
  sizeBytes: number;
  sha256: string;
}

/**
 * Cookie-authenticated route handlers must reject cross-site requests. Supabase auth cookies
 * are SameSite=Lax, and this check additionally requires the Origin to match the host.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  if (!origin) throw new AppError('forbidden', 'Cross-site request rejected.');
  try {
    // A configured canonical origin supports reverse proxies without trusting arbitrary
    // forwarded-host headers. Compare scheme and port as well as hostname.
    const expected = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? request.url).origin;
    if (new URL(origin).origin !== expected || origin === 'null') throw new Error('Origin mismatch');
  } catch {
    throw new AppError('forbidden', 'Cross-site request rejected.');
  }
}

export async function readMultipart(request: Request): Promise<FormData> {
  const limit = MAX_UPLOAD_BYTES + 64 * 1024;
  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (!Number.isFinite(declaredLength) || declaredLength < 0 || declaredLength > limit) {
    throw new AppError('validation', 'Files must be 10 MB or smaller.');
  }
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;')) {
    throw new AppError('validation', 'Expected a multipart file upload.');
  }
  if (!request.body) throw new AppError('validation', 'The upload could not be read.');
  const reader = request.body.getReader();
  try {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new AppError('validation', 'Files must be 10 MB or smaller.');
      }
      chunks.push(new Uint8Array(value));
    }
    return await new Response(new Blob(chunks), {
      headers: { 'content-type': request.headers.get('content-type')! },
    }).formData();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('validation', 'The upload could not be read.');
  } finally {
    reader.releaseLock();
  }
}

/**
 * Validates (type, extension, magic bytes, integrity, size), fingerprints (SHA-256) and stores
 * a file in a private bucket using the service role. Callers must have authenticated the
 * user and must register the file in the database, calling discardUpload on failure.
 */
export async function storeUpload(options: {
  file: File;
  bucket: PrivateBucket;
  folder: string;
  actorId: string;
  rateLimit: { action: string; limit: number; windowSeconds: number };
}): Promise<StoredUpload> {
  const { file, bucket, folder, actorId, rateLimit } = options;
  const admin = createAdminClient();

  unwrap(
    await admin.rpc('consume_rate_limit', {
      p_actor: actorId,
      p_action: rateLimit.action,
      p_limit: rateLimit.limit,
      p_window_seconds: rateLimit.windowSeconds,
    }),
  );

  if (file.size > MAX_UPLOAD_BYTES) throw new AppError('validation', 'Files must be 10 MB or smaller.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const fileName = sanitizeFileName(file.name);
  const validation = validateUpload({ fileName, declaredMimeType: file.type, bytes });
  if (!validation.ok) throw new AppError('validation', validation.message);

  const sha256 = await sha256Hex(bytes);
  const id = randomUUID();
  const path = `${folder}/${id}.${validation.extension}`;
  const { error } = await admin.storage.from(bucket).upload(path, bytes, {
    contentType: validation.mimeType,
    upsert: false,
    cacheControl: 'private, max-age=0',
  });
  if (error) {
    console.error('Storage upload failed', { bucket });
    throw new AppError('internal', 'The file could not be stored. Please try again.');
  }
  return { id, path, fileName, mimeType: validation.mimeType, sizeBytes: bytes.length, sha256 };
}

export async function discardUpload(bucket: PrivateBucket, path: string): Promise<void> {
  const { error } = await createAdminClient().storage.from(bucket).remove([path]);
  if (error) console.error('Failed to remove orphaned upload', { bucket });
}

export function fileFromForm(form: FormData, field = 'file'): File | null {
  const value = form.get(field);
  return value instanceof File && value.size > 0 ? value : null;
}
