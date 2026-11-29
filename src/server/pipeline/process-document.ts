import 'server-only';
import { parseOfferText, extractionConfidence } from '@/lib/domain/extraction/parse-offer-text';
import { isAcceptedMimeType } from '@/lib/domain/files';
import { sha256Hex } from '@/lib/domain/hashing';
import { analyzeOffer } from '@/lib/domain/risk/engine';
import { fingerprintText } from '@/lib/domain/text-fingerprint';
import type { Json } from '@/types/database';
import { fromDatabaseError, unwrap } from '../errors';
import { OcrUnavailableError, providerFor } from '../ocr/providers';
import { createAdminClient } from '../supabase/clients';
import { parseAnalysisContext } from './analysis-context';

/**
 * Runs the rules engine against the document's current extraction and records the result.
 * Used after initial extraction and after every candidate correction.
 */
export async function analyzeDocument(documentId: string): Promise<void> {
  const admin = createAdminClient();
  const raw = unwrap(await admin.rpc('get_analysis_context', { p_document_id: documentId }));
  const { context, companyId } = parseAnalysisContext(raw);
  const result = analyzeOffer(context);
  unwrap(
    await admin.rpc('record_document_analysis', {
      p_document_id: documentId,
      p_engine_version: result.engineVersion,
      p_extraction_version: context.current?.version ?? 0,
      p_risk_level: result.riskLevel,
      p_risk_score: result.riskScore,
      p_findings: result.findings as unknown as Json,
      p_company_id: companyId as string,
    }),
  );
}

/**
 * Asynchronous processing of an uploaded offer: text extraction (PDF text layer or OCR),
 * structured field extraction, similarity fingerprinting, then explainable analysis.
 * Raw document text is never persisted.
 */
export async function processDocument(documentId: string): Promise<void> {
  const admin = createAdminClient();
  try {
    unwrap(await admin.rpc('start_document_processing', { p_document_id: documentId }));
    const document = unwrap(
      await admin.from('offer_documents').select('storage_path, mime_type').eq('id', documentId).single(),
    );
    if (!isAcceptedMimeType(document.mime_type)) throw new OcrUnavailableError('Unsupported file type');

    const download = await admin.storage.from('offer-documents').download(document.storage_path);
    if (download.error || !download.data) throw new Error('Stored document could not be read');
    const bytes = new Uint8Array(await download.data.arrayBuffer());

    const ocr = await providerFor(document.mime_type).extract(bytes, document.mime_type);
    const fields = parseOfferText(ocr.text);
    const confidence = ocr.textLayer ? extractionConfidence(fields, ocr.confidence) : 0;
    const fingerprint = fingerprintText(ocr.text);

    unwrap(
      await admin.rpc('record_document_extraction', {
        p_document_id: documentId,
        p_provider: ocr.provider,
        p_confidence: confidence,
        p_fields: fields as unknown as Json,
        p_text_sha256: (fingerprint ? await sha256Hex(fingerprint.normalizedText) : null) as string,
        p_minhash: (fingerprint?.minhash ?? null) as number[],
        p_lsh_bands: (fingerprint?.lshBands ?? null) as string[],
        p_metadata: {
          provider: ocr.provider,
          textLayer: ocr.textLayer,
          extractionConfidence: confidence,
          pdf: ocr.pdf,
        } as unknown as Json,
      }),
    );
    await analyzeDocument(documentId);
  } catch (error) {
    const message = error instanceof OcrUnavailableError ? error.message : 'Automatic processing failed. You can enter the offer details manually.';
    if (!(error instanceof OcrUnavailableError)) {
      console.error('Document processing failed', { documentId, error: error instanceof Error ? error.message : String(error) });
    }
    const { error: failError } = await admin.rpc('fail_document_processing', { p_document_id: documentId, p_error: message });
    if (failError) console.error('Could not record processing failure', fromDatabaseError(failError).code);
  }
}
