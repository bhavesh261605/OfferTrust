import 'server-only';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AcceptedMimeType } from '@/lib/domain/files';
import type { PdfMetadata } from '@/lib/domain/risk/types';

export interface OcrResult {
  provider: string;
  text: string;
  /** Provider-reported confidence, 0-100. */
  confidence: number;
  /** False when the document has no machine-readable text (e.g. a scanned PDF). */
  textLayer: boolean;
  pdf: PdfMetadata | null;
}

/** Text-extraction boundary. New providers (e.g. a cloud OCR API) implement this interface. */
export interface OcrProvider {
  readonly name: string;
  supports(mimeType: AcceptedMimeType): boolean;
  isConfigured(): boolean;
  extract(bytes: Uint8Array, mimeType: AcceptedMimeType): Promise<OcrResult>;
}

export class OcrUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OcrUnavailableError';
  }
}

const MIN_TEXT_LAYER_CHARS = 40;
const OCR_TIMEOUT_MS = 90_000;

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function toIso(date: Date | null | undefined): string | null {
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}

/** Native text layer of digitally generated PDFs (most offer letters). */
export const pdfTextProvider: OcrProvider = {
  name: 'pdf-text',
  supports: (mimeType) => mimeType === 'application/pdf',
  isConfigured: () => true,
  async extract(bytes) {
    const { extractText, getDocumentProxy, getMeta } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    try {
      const [{ text }, meta] = await Promise.all([extractText(pdf, { mergePages: true }), getMeta(pdf, { parseDates: true })]);
      const textLayer = text.replace(/\s+/g, '').length >= MIN_TEXT_LAYER_CHARS;
      return {
        provider: this.name,
        text,
        confidence: textLayer ? 98 : 0,
        textLayer,
        pdf: {
          producer: meta.info.Producer ?? null,
          creator: meta.info.Creator ?? null,
          creationDate: toIso(meta.info.CreationDate),
          modificationDate: toIso(meta.info.ModDate),
          hasDigitalSignature: Boolean(meta.info.IsSignaturesPresent),
        },
      };
    } finally {
      await pdf.cleanup();
    }
  },
};

/** Local OCR for PNG/JPEG using Tesseract with bundled English language data. */
export const tesseractProvider: OcrProvider = {
  name: 'tesseract',
  supports: (mimeType) => mimeType === 'image/png' || mimeType === 'image/jpeg',
  isConfigured: () => (process.env.OCR_IMAGE_PROVIDER ?? 'tesseract') === 'tesseract',
  async extract(bytes) {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('eng', 1, {
      langPath: join(process.cwd(), 'node_modules', '@tesseract.js-data', 'eng', '4.0.0'),
      cachePath: join(tmpdir(), 'offertrust-tesseract'),
      gzip: true,
    });
    try {
      const { data } = await withTimeout(worker.recognize(Buffer.from(bytes)), OCR_TIMEOUT_MS, 'OCR');
      const textLayer = data.text.replace(/\s+/g, '').length >= MIN_TEXT_LAYER_CHARS;
      return { provider: this.name, text: data.text, confidence: data.confidence, textLayer, pdf: null };
    } finally {
      await worker.terminate();
    }
  },
};

const PROVIDERS: readonly OcrProvider[] = [pdfTextProvider, tesseractProvider];

/** Returns the provider for a file type, or throws a truthful "not configured" error. */
export function providerFor(mimeType: AcceptedMimeType): OcrProvider {
  const provider = PROVIDERS.find((candidate) => candidate.supports(mimeType));
  if (!provider) throw new OcrUnavailableError(`No text extraction provider supports ${mimeType}.`);
  if (!provider.isConfigured()) {
    throw new OcrUnavailableError('Image OCR is not enabled on this deployment. Enter the offer details manually.');
  }
  return provider;
}

export function ocrStatus(): { provider: string; formats: string; configured: boolean }[] {
  return [
    { provider: pdfTextProvider.name, formats: 'PDF (text layer)', configured: pdfTextProvider.isConfigured() },
    { provider: tesseractProvider.name, formats: 'PNG, JPEG', configured: tesseractProvider.isConfigured() },
  ];
}
