import { afterEach, describe, expect, it } from 'vitest';
import { assertSameOrigin, readMultipart } from '@/server/uploads';
import { MAX_UPLOAD_BYTES } from '@/lib/domain/files';

const originalOrigin = process.env.NEXT_PUBLIC_SITE_URL;
afterEach(() => {
  if (originalOrigin === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
  else process.env.NEXT_PUBLIC_SITE_URL = originalOrigin;
});

describe('upload request boundaries', () => {
  it('compares full origins and rejects spoofed forwarded hosts', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://offertrust.example';
    const request = (origin: string) => new Request('https://offertrust.example/api/documents', {
      headers: { origin, 'x-forwarded-host': 'attacker.example' },
    });
    expect(() => assertSameOrigin(request('https://offertrust.example'))).not.toThrow();
    for (const origin of ['https://attacker.example', 'http://offertrust.example', 'https://offertrust.example:444', 'null']) {
      expect(() => assertSameOrigin(request(origin))).toThrow('Cross-site request rejected');
    }
  });

  it('parses a valid multipart request without a declared length', async () => {
    const form = new FormData();
    form.set('file', new Blob(['%PDF-test'], { type: 'application/pdf' }), 'offer.pdf');
    const parsed = await readMultipart(new Request('http://localhost/upload', { method: 'POST', body: form }));
    expect((parsed.get('file') as File).name).toBe('offer.pdf');
  });

  it('stops reading an oversized chunked body even when the declared size lies', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)); },
      cancel() { cancelled = true; },
    });
    const request = new Request('http://localhost/upload', {
      method: 'POST', body, duplex: 'half',
      headers: { 'content-type': 'multipart/form-data; boundary=test', 'content-length': '10' },
    } as RequestInit);
    await expect(readMultipart(request)).rejects.toThrow('10 MB');
    expect(cancelled).toBe(true);
  });

  it('rejects oversized headers and invalid multipart bodies', async () => {
    await expect(readMultipart(new Request('http://localhost/upload', {
      method: 'POST', headers: { 'content-length': String(MAX_UPLOAD_BYTES * 2) },
    }))).rejects.toThrow('10 MB');
    await expect(readMultipart(new Request('http://localhost/upload', {
      method: 'POST', body: '{}', headers: { 'content-type': 'application/json' },
    }))).rejects.toThrow('multipart');
  });
});
