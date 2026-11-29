'use client';

import { CheckCircle2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { sha256Hex } from '@/lib/domain/hashing';
import { MAX_UPLOAD_BYTES } from '@/lib/domain/files';

/**
 * Lets anyone compare a file they hold against the SHA-256 recorded at confirmation time.
 * The file is hashed locally in the browser and never uploaded.
 */
export function FileHashCheck({ expected }: { expected: string }) {
  const [result, setResult] = useState<{ match: boolean; hash: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onChange(event: React.ChangeEvent<HTMLInputElement>) {
    setResult(null);
    setError(null);
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('Files larger than 10 MB cannot be checked.');
      return;
    }
    const hash = await sha256Hex(new Uint8Array(await file.arrayBuffer()));
    setResult({ match: hash === expected, hash });
  }

  return (
    <div className="space-y-3">
      <label htmlFor="hash-file" className="block text-sm font-medium text-slate-800">Compare a file with this record</label>
      <input id="hash-file" type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={onChange}
        className="block w-full text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-navy-800 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white" />
      <p className="text-xs text-slate-600">The file is hashed in your browser and is not uploaded.</p>
      <div aria-live="polite">
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        {result ? (
          result.match ? (
            <p className="flex items-center gap-2 text-sm font-medium text-emerald-800"><CheckCircle2 className="size-4" aria-hidden="true" />This file is byte-for-byte identical to the confirmed document.</p>
          ) : (
            <p className="flex items-center gap-2 text-sm font-medium text-red-700"><XCircle className="size-4" aria-hidden="true" />This file does not match the confirmed document (SHA-256 {result.hash.slice(0, 12)}…).</p>
          )
        ) : null}
      </div>
    </div>
  );
}
