/**
 * Privacy-preserving document similarity.
 *
 * Instead of storing document text, OfferTrust stores a 64-value MinHash signature of word
 * shingles plus 16 locality-sensitive-hashing band keys. Band keys are indexed (GIN), so
 * candidate documents are found without scanning, and the signature estimates Jaccard
 * similarity. Digits are removed before shingling so offer letters built from the same
 * template still match when the figures differ — which is exactly the case where
 * "different compensation on an otherwise identical document" must be detected.
 */

export const MINHASH_SIZE = 64;
export const LSH_BANDS = 16;
export const LSH_ROWS = MINHASH_SIZE / LSH_BANDS;
const SHINGLE_SIZE = 3;

/** Normalisation used for the exact text fingerprint (keeps digits). */
export function normalizeText(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}@.\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Template tokens for similarity (drops digits and very short tokens). */
export function templateTokens(text: string): string[] {
  return normalizeText(text)
    .replace(/\p{N}+/gu, ' ')
    .split(' ')
    .filter((token) => token.length > 1);
}

export function shingles(tokens: readonly string[], size = SHINGLE_SIZE): Set<string> {
  const result = new Set<string>();
  if (tokens.length === 0) return result;
  if (tokens.length < size) {
    result.add(tokens.join(' '));
    return result;
  }
  for (let i = 0; i <= tokens.length - size; i += 1) {
    result.add(tokens.slice(i, i + size).join(' '));
  }
  return result;
}

/** 32-bit FNV-1a. */
export function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** MurmurHash3 32-bit finaliser: decorrelates seeded variants of a base hash. */
function fmix32(value: number): number {
  let h = value;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const SEEDS: readonly number[] = Array.from({ length: MINHASH_SIZE }, (_, i) => fmix32(0x9e3779b9 + i * 0x7f4a7c15));

/** Returns signed 32-bit integers so the signature fits PostgreSQL `integer[]`. */
export function minhashSignature(items: Iterable<string>): number[] {
  const signature = new Array<number>(MINHASH_SIZE).fill(0xffffffff);
  let any = false;
  for (const item of items) {
    any = true;
    const base = fnv1a(item);
    for (let i = 0; i < MINHASH_SIZE; i += 1) {
      const value = fmix32(base ^ (SEEDS[i] as number));
      if (value < (signature[i] as number)) signature[i] = value;
    }
  }
  if (!any) return new Array<number>(MINHASH_SIZE).fill(0);
  return signature.map((value) => value | 0);
}

export function lshBandKeys(signature: readonly number[]): string[] {
  if (signature.length !== MINHASH_SIZE) {
    throw new Error(`Signature must contain ${MINHASH_SIZE} values`);
  }
  const keys: string[] = [];
  for (let band = 0; band < LSH_BANDS; band += 1) {
    const slice = signature.slice(band * LSH_ROWS, (band + 1) * LSH_ROWS);
    keys.push(`b${band}:${fnv1a(slice.join(',')).toString(16).padStart(8, '0')}`);
  }
  return keys;
}

export function estimateSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let equal = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] === b[i]) equal += 1;
  }
  return equal / a.length;
}

export interface TextFingerprint {
  normalizedText: string;
  minhash: number[];
  lshBands: string[];
}

/** Returns null when the text is too short to fingerprint meaningfully. */
export function fingerprintText(text: string): TextFingerprint | null {
  const normalizedText = normalizeText(text);
  const tokens = templateTokens(text);
  if (tokens.length < 8) return null;
  const minhash = minhashSignature(shingles(tokens));
  return { normalizedText, minhash, lshBands: lshBandKeys(minhash) };
}
