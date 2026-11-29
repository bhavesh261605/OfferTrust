import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES, detectMimeFromSignature, precheckFile, sanitizeFileName, validateUpload } from '@/lib/domain/files';
import { isSha256Hex, sha256Hex } from '@/lib/domain/hashing';

const demo = (name: string) => new Uint8Array(readFileSync(resolve(__dirname, '../../demo/documents', name)));

describe('validateUpload', () => {
  it('accepts genuine PDF and PNG files', () => {
    expect(validateUpload({ fileName: 'offer.pdf', declaredMimeType: 'application/pdf', bytes: demo('legit-offer-aarav-mehta.pdf') })).toEqual({
      ok: true, mimeType: 'application/pdf', extension: 'pdf',
    });
    expect(validateUpload({ fileName: 'offer.PNG', declaredMimeType: 'image/png', bytes: demo('legit-offer-isha-nair.png') }).ok).toBe(true);
  });

  it('accepts a structurally complete JPEG', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);
    expect(validateUpload({ fileName: 'scan.jpeg', declaredMimeType: 'image/jpeg', bytes: jpeg })).toMatchObject({ ok: true, extension: 'jpeg' });
  });

  it('rejects empty and oversized files', () => {
    expect(validateUpload({ fileName: 'a.pdf', declaredMimeType: 'application/pdf', bytes: new Uint8Array() })).toMatchObject({ ok: false, code: 'empty' });
    expect(validateUpload({ fileName: 'a.pdf', declaredMimeType: 'application/pdf', bytes: new Uint8Array(MAX_UPLOAD_BYTES + 1) })).toMatchObject({ ok: false, code: 'too_large' });
  });

  it('rejects unsupported declared types', () => {
    expect(validateUpload({ fileName: 'a.docx', declaredMimeType: 'application/msword', bytes: new Uint8Array([1]) })).toMatchObject({ ok: false, code: 'unsupported_type' });
  });

  it('rejects extensions that do not match the declared type', () => {
    expect(validateUpload({ fileName: 'offer.exe', declaredMimeType: 'application/pdf', bytes: demo('legit-offer-aarav-mehta.pdf') })).toMatchObject({ ok: false, code: 'extension_mismatch' });
  });

  it('rejects content whose magic bytes contradict the declared type (disguised files)', () => {
    expect(validateUpload({ fileName: 'offer.pdf', declaredMimeType: 'application/pdf', bytes: demo('legit-offer-isha-nair.png') })).toMatchObject({ ok: false, code: 'signature_mismatch' });
    const script = new TextEncoder().encode('<script>alert(1)</script>');
    expect(validateUpload({ fileName: 'x.png', declaredMimeType: 'image/png', bytes: script })).toMatchObject({ ok: false, code: 'signature_mismatch' });
  });

  it('rejects truncated files', () => {
    const pdf = demo('legit-offer-aarav-mehta.pdf');
    expect(validateUpload({ fileName: 'a.pdf', declaredMimeType: 'application/pdf', bytes: pdf.slice(0, pdf.length - 400) })).toMatchObject({ ok: false, code: 'corrupted' });
    const png = demo('legit-offer-isha-nair.png');
    expect(validateUpload({ fileName: 'a.png', declaredMimeType: 'image/png', bytes: png.slice(0, png.length - 20) })).toMatchObject({ ok: false, code: 'corrupted' });
  });

  it('detects signatures', () => {
    expect(detectMimeFromSignature(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe('application/pdf');
    expect(detectMimeFromSignature(new Uint8Array([0x00, 0x01]))).toBeNull();
  });
});

describe('precheckFile and sanitizeFileName', () => {
  it('gives early browser-side feedback', () => {
    expect(precheckFile({ name: 'offer.pdf', type: 'application/pdf', size: 100 })).toBeNull();
    expect(precheckFile({ name: 'offer.pdf', type: 'application/pdf', size: 0 })).toMatch(/empty/);
    expect(precheckFile({ name: 'offer.gif', type: 'image/gif', size: 10 })).toMatch(/Only PDF/);
  });

  it('strips paths and unsafe characters', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('C:\\Users\\me\\Offer <final>.pdf')).toBe('Offer _final_.pdf');
    expect(sanitizeFileName('\u0000\u0007')).toBe('document');
    expect(sanitizeFileName('a'.repeat(400))).toHaveLength(255);
  });
});

describe('sha256Hex', () => {
  it('matches the standard test vector', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('is identical for identical bytes and different for a one-byte change', async () => {
    const bytes = demo('legit-offer-aarav-mehta.pdf');
    const copy = new Uint8Array(bytes);
    const altered = new Uint8Array(bytes);
    altered[100] = (altered[100]! + 1) % 256;
    expect(await sha256Hex(bytes)).toBe(await sha256Hex(copy));
    expect(await sha256Hex(bytes)).not.toBe(await sha256Hex(altered));
    expect(isSha256Hex(await sha256Hex(bytes))).toBe(true);
    expect(isSha256Hex('xyz')).toBe(false);
  });
});
