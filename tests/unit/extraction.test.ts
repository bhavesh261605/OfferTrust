import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectCurrency, parseAmount, parseDate } from '@/lib/domain/extraction/parsers';
import { extractionConfidence, missingKeyFields, parseOfferText } from '@/lib/domain/extraction/parse-offer-text';
import { pdfTextProvider, providerFor, tesseractProvider, OcrUnavailableError } from '@/server/ocr/providers';

const demo = (name: string) => new Uint8Array(readFileSync(resolve(__dirname, '../../demo/documents', name)));

describe('parseAmount', () => {
  it.each([
    ['INR 24,00,000', 2_400_000],
    ['₹ 18,50,000.50', 1_850_000.5],
    ['$120,000', 120_000],
    ['18.5 LPA', 1_850_000],
    ['12 lakhs', 1_200_000],
    ['1.2 Cr', 12_000_000],
    ['95k', 95_000],
    ['2400000', 2_400_000],
  ])('%s → %d', (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it('returns null without a number', () => {
    expect(parseAmount('to be discussed')).toBeNull();
  });
});

describe('parseDate', () => {
  it.each([
    ['02 November 2026', '2026-11-02'],
    ['2nd Nov, 2026', '2026-11-02'],
    ['November 2, 2026', '2026-11-02'],
    ['2026-11-02', '2026-11-02'],
    ['02/11/2026', '2026-11-02'],
    ['13/01/2027', '2027-01-13'],
    ['01/13/2027', '2027-01-13'],
    ['15-Jan-27', '2027-01-15'],
  ])('%s → %s', (input, expected) => {
    expect(parseDate(input)).toBe(expected);
  });

  it('rejects impossible dates', () => {
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('no date here')).toBeNull();
  });
});

describe('detectCurrency', () => {
  it('recognises common currencies', () => {
    expect(detectCurrency('Annual CTC: ₹ 10,00,000')).toBe('INR');
    expect(detectCurrency('Rs. 5,00,000')).toBe('INR');
    expect(detectCurrency('Base salary USD 120,000')).toBe('USD');
    expect(detectCurrency('€ 60.000')).toBe('EUR');
    expect(detectCurrency('nothing')).toBeNull();
  });
});

describe('parseOfferText', () => {
  it('extracts structured fields from a typical offer letter', () => {
    const fields = parseOfferText([
      'Acme Technologies Private Limited',
      'Ref No: ACM/HR/2026/0042',
      'Date: 5th March 2026',
      'Dear Ms. Riya Sen,',
      'We are delighted to offer you the role of Product Designer with our team.',
      'Department: Design',
      'Annual Cost to Company: Rs. 15,00,000',
      'Base Salary: Rs. 13,50,000',
      'Performance Bonus: Rs. 1,50,000',
      'You will join on 1st April 2026.',
      'Regards,',
      'Vikram Rao',
      'HR Director',
      'talent@acme-tech.example',
    ].join('\n'));
    expect(fields).toMatchObject({
      candidate_name: 'Riya Sen',
      company_name: 'Acme Technologies Private Limited',
      department: 'Design',
      currency: 'INR',
      annual_ctc: 1_500_000,
      fixed_compensation: 1_350_000,
      variable_compensation: 150_000,
      issue_date: '2026-03-05',
      joining_date: '2026-04-01',
      offer_reference: 'ACM/HR/2026/0042',
      issuer_domain: 'acme-tech.example',
      signatory: 'Vikram Rao, HR Director',
    });
  });

  it('returns nulls and reports missing key fields for unrelated text', () => {
    const fields = parseOfferText('Weekly grocery list: apples, rice, lentils.');
    expect(fields.annual_ctc).toBeNull();
    expect(missingKeyFields(fields)).toEqual(['candidate_name', 'company_name', 'job_title', 'annual_ctc', 'issue_date', 'joining_date']);
    expect(extractionConfidence(fields, 99)).toBe(0);
  });
});

describe('OCR providers (real extraction on demo documents)', () => {
  it('selects providers by type', () => {
    expect(providerFor('application/pdf').name).toBe('pdf-text');
    expect(providerFor('image/png').name).toBe('tesseract');
  });

  it('reports an explicit unconfigured state instead of simulating OCR', () => {
    const previous = process.env.OCR_IMAGE_PROVIDER;
    process.env.OCR_IMAGE_PROVIDER = 'disabled';
    try {
      expect(() => providerFor('image/jpeg')).toThrow(OcrUnavailableError);
    } finally {
      process.env.OCR_IMAGE_PROVIDER = previous;
    }
  });

  it('extracts text and metadata from a PDF text layer', async () => {
    const result = await pdfTextProvider.extract(demo('suspicious-offer-aarav-mehta.pdf'), 'application/pdf');
    expect(result.textLayer).toBe(true);
    expect(result.pdf).toMatchObject({ producer: 'Canva', hasDigitalSignature: false });
    expect(parseOfferText(result.text)).toMatchObject({ annual_ctc: 1_800_000, fixed_compensation: 2_100_000, joining_date: '2026-10-15' });
  });

  it('runs Tesseract OCR on an image offer letter', async () => {
    const result = await tesseractProvider.extract(demo('legit-offer-isha-nair.png'), 'image/png');
    expect(result.confidence).toBeGreaterThan(70);
    expect(parseOfferText(result.text)).toMatchObject({
      candidate_name: 'Isha Nair',
      job_title: 'Data Analyst',
      annual_ctc: 1_400_000,
      offer_reference: 'OFR-NWL2026B2',
    });
  }, 60_000);
});
