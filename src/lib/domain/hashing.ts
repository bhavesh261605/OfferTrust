/**
 * SHA-256 via the Web Crypto API, available in Node.js 20+ and all modern browsers.
 * The server computes the authoritative fingerprint of every upload; the browser uses the same
 * function only to let someone compare a file against a public confirmation record locally.
 */
export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function isSha256Hex(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}
