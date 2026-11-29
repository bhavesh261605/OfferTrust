import { describe, expect, it } from 'vitest';
import {
  LSH_BANDS, MINHASH_SIZE, estimateSimilarity, fingerprintText, lshBandKeys, minhashSignature, normalizeText, shingles, templateTokens,
} from '@/lib/domain/text-fingerprint';

const template = (name: string, ctc: string) => `Northwind Labs Private Limited. Dear ${name}, we are pleased to offer you the position
of Senior Software Engineer in the Platform Engineering department. Your annual CTC will be INR ${ctc}. This offer is subject
to verification of documents and background checks. Please confirm acceptance within seven days of receiving this letter.`;

describe('normalisation', () => {
  it('lowercases and collapses whitespace but keeps digits for the exact text hash', () => {
    expect(normalizeText('  Annual   CTC:\n INR 24,00,000 ')).toBe('annual ctc inr 24 00 000');
  });

  it('drops digits from template tokens', () => {
    expect(templateTokens('CTC 24,00,000 offered')).toEqual(['ctc', 'offered']);
  });

  it('builds word shingles', () => {
    expect([...shingles(['a', 'b', 'c', 'd'])]).toEqual(['a b c', 'b c d']);
    expect([...shingles(['a', 'b'])]).toEqual(['a b']);
  });
});

describe('MinHash similarity', () => {
  it('is deterministic and fits signed 32-bit integers', () => {
    const a = minhashSignature(['x y z', 'y z w']);
    expect(a).toEqual(minhashSignature(['x y z', 'y z w']));
    expect(a).toHaveLength(MINHASH_SIZE);
    expect(a.every((v) => Number.isInteger(v) && v >= -2147483648 && v <= 2147483647)).toBe(true);
  });

  it('rates the same template with different figures as highly similar', () => {
    const a = fingerprintText(template('Aarav Mehta', '24,00,000'))!;
    const b = fingerprintText(template('Aarav Mehta', '18,00,000'))!;
    expect(estimateSimilarity(a.minhash, b.minhash)).toBe(1);
    expect(a.normalizedText).not.toBe(b.normalizedText);
  });

  it('rates the same template for a different candidate as similar but not identical', () => {
    const a = fingerprintText(template('Aarav Mehta', '24,00,000'))!;
    const b = fingerprintText(template('Isha Nair', '24,00,000'))!;
    const similarity = estimateSimilarity(a.minhash, b.minhash);
    expect(similarity).toBeGreaterThan(0.6);
    expect(similarity).toBeLessThan(1);
    expect(a.lshBands.some((band) => b.lshBands.includes(band))).toBe(true);
  });

  it('rates unrelated text as dissimilar', () => {
    const a = fingerprintText(template('Aarav Mehta', '24,00,000'))!;
    const b = fingerprintText('Minutes of the quarterly facilities meeting: the cafeteria will reopen after renovation and parking passes are renewed annually.')!;
    expect(estimateSimilarity(a.minhash, b.minhash)).toBeLessThan(0.2);
  });

  it('produces one key per band and refuses malformed signatures', () => {
    const fp = fingerprintText(template('A B', '1'))!;
    expect(fp.lshBands).toHaveLength(LSH_BANDS);
    expect(new Set(fp.lshBands.map((k) => k.split(':')[0])).size).toBe(LSH_BANDS);
    expect(() => lshBandKeys([1, 2, 3])).toThrow();
  });

  it('returns null for text too short to fingerprint', () => {
    expect(fingerprintText('Offer letter')).toBeNull();
  });
});
