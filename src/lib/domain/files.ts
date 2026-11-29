/**
 * Upload validation shared by the browser (early feedback) and the server (enforcement).
 * The server never trusts the declared MIME type: it must agree with the file extension and
 * with the file's magic bytes, and the file must be structurally complete.
 */

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const ACCEPTED_FILE_TYPES = {
  'application/pdf': { extensions: ['pdf'], label: 'PDF' },
  'image/png': { extensions: ['png'], label: 'PNG' },
  'image/jpeg': { extensions: ['jpg', 'jpeg'], label: 'JPEG' },
} as const;

export type AcceptedMimeType = keyof typeof ACCEPTED_FILE_TYPES;

export const ACCEPT_ATTRIBUTE = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg';

export type FileValidationErrorCode =
  | 'empty'
  | 'too_large'
  | 'unsupported_type'
  | 'extension_mismatch'
  | 'signature_mismatch'
  | 'corrupted';

export type FileValidationResult =
  | { ok: true; mimeType: AcceptedMimeType; extension: string }
  | { ok: false; code: FileValidationErrorCode; message: string };

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const PNG_IEND = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
const PDF_EOF = [0x25, 0x25, 0x45, 0x4f, 0x46]; // %%EOF

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

function containsSequence(bytes: Uint8Array, sequence: readonly number[], fromIndex: number): boolean {
  const start = Math.max(0, fromIndex);
  for (let i = start; i <= bytes.length - sequence.length; i += 1) {
    let match = true;
    for (let j = 0; j < sequence.length; j += 1) {
      if (bytes[i + j] !== sequence[j]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

export function isAcceptedMimeType(value: string): value is AcceptedMimeType {
  return Object.hasOwn(ACCEPTED_FILE_TYPES, value);
}

export function detectMimeFromSignature(bytes: Uint8Array): AcceptedMimeType | null {
  if (startsWith(bytes, PDF_SIGNATURE)) return 'application/pdf';
  if (startsWith(bytes, PNG_SIGNATURE)) return 'image/png';
  if (startsWith(bytes, JPEG_SIGNATURE)) return 'image/jpeg';
  return null;
}

/** Checks that the file ends the way a complete file of its type must end. */
export function isStructurallyComplete(mimeType: AcceptedMimeType, bytes: Uint8Array): boolean {
  switch (mimeType) {
    case 'application/pdf':
      return containsSequence(bytes, PDF_EOF, bytes.length - 2048);
    case 'image/png':
      return containsSequence(bytes, PNG_IEND, bytes.length - 64);
    case 'image/jpeg':
      return containsSequence(bytes, [0xff, 0xd9], bytes.length - 64);
  }
}

export function fileExtension(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function sanitizeFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? 'document';
  const cleaned = base
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^\p{L}\p{N}._ -]/gu, '_')
    .trim();
  return (cleaned || 'document').slice(0, 255);
}

export function validateUpload(input: {
  fileName: string;
  declaredMimeType: string;
  bytes: Uint8Array;
}): FileValidationResult {
  const { fileName, declaredMimeType, bytes } = input;

  if (bytes.length === 0) {
    return { ok: false, code: 'empty', message: 'The file is empty.' };
  }
  if (bytes.length > MAX_UPLOAD_BYTES) {
    return { ok: false, code: 'too_large', message: 'Files must be 10 MB or smaller.' };
  }
  if (!isAcceptedMimeType(declaredMimeType)) {
    return { ok: false, code: 'unsupported_type', message: 'Only PDF, PNG and JPEG files are accepted.' };
  }

  const extension = fileExtension(fileName);
  const allowedExtensions: readonly string[] = ACCEPTED_FILE_TYPES[declaredMimeType].extensions;
  if (!allowedExtensions.includes(extension)) {
    return {
      ok: false,
      code: 'extension_mismatch',
      message: 'The file extension does not match its type.',
    };
  }

  const detected = detectMimeFromSignature(bytes);
  if (detected !== declaredMimeType) {
    return {
      ok: false,
      code: 'signature_mismatch',
      message: 'The file content does not match its declared type.',
    };
  }

  if (!isStructurallyComplete(detected, bytes)) {
    return { ok: false, code: 'corrupted', message: 'The file appears to be truncated or corrupted.' };
  }

  return { ok: true, mimeType: detected, extension };
}

/** Lightweight checks usable before reading file bytes in the browser. */
export function precheckFile(file: { name: string; type: string; size: number }): string | null {
  if (file.size === 0) return 'The file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return 'Files must be 10 MB or smaller.';
  if (!isAcceptedMimeType(file.type)) return 'Only PDF, PNG and JPEG files are accepted.';
  const allowed: readonly string[] = ACCEPTED_FILE_TYPES[file.type].extensions;
  if (!allowed.includes(fileExtension(file.name))) return 'The file extension does not match its type.';
  return null;
}
