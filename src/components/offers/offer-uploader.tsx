'use client';

import { FileUp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ACCEPT_ATTRIBUTE, precheckFile } from '@/lib/domain/files';
import { formatBytes } from '@/lib/format';
import { Button } from '../ui/button';

interface UploadResponse {
  documentId: string;
  sha256: string;
  sameAccountDuplicateOf: string | null;
  crossAccountMatches: number;
}

export function OfferUploader() {
  const router = useRouter();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null;
    setError(selected ? precheckFile(selected) : null);
    setFile(selected);
  }

  async function upload(event: React.FormEvent) {
    event.preventDefault();
    if (!file) {
      setError('Choose a PDF, PNG or JPEG file to upload.');
      return;
    }
    const problem = precheckFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const response = await fetch('/api/documents', { method: 'POST', body });
      const payload = (await response.json()) as UploadResponse | { error: { message: string } };
      if (!response.ok || 'error' in payload) {
        setError('error' in payload ? payload.error.message : 'Upload failed.');
        return;
      }
      if (payload.sameAccountDuplicateOf) {
        toast.warning('Exact duplicate detected: you have uploaded this file before.');
      } else if (payload.crossAccountMatches > 0) {
        toast.warning('This exact file was previously submitted by another account. It will be reviewed.');
      } else {
        toast.success('Uploaded and fingerprinted. Analysis is running.');
      }
      router.push(`/app/offers/${payload.documentId}`);
    } catch {
      setError('Upload failed. Check your connection and try again.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <form onSubmit={upload} className="space-y-3" aria-describedby={`${inputId}-help`}>
      <label htmlFor={inputId}
        className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-8 text-center hover:border-navy-500 hover:bg-navy-50 focus-within:border-navy-500">
        <FileUp className="size-8 text-navy-600" aria-hidden="true" />
        <span className="mt-2 text-sm font-medium text-slate-900">{file ? file.name : 'Choose an offer letter'}</span>
        <span className="text-xs text-slate-600">{file ? formatBytes(file.size) : 'PDF, PNG or JPEG · up to 10 MB'}</span>
        <input ref={inputRef} id={inputId} type="file" accept={ACCEPT_ATTRIBUTE} onChange={choose} className="sr-only"
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${inputId}-error` : undefined} />
      </label>
      <p id={`${inputId}-help`} className="text-xs text-slate-600">
        The file is validated and fingerprinted (SHA-256) on our servers and stored privately. Automated analysis is a risk indicator, not a verdict.
      </p>
      {error ? <p id={`${inputId}-error`} role="alert" className="text-sm font-medium text-red-700">{error}</p> : null}
      <Button type="submit" loading={uploading} disabled={!file}>Upload and analyse</Button>
    </form>
  );
}
