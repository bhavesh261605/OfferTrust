'use client';

import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
import { toast } from 'sonner';
import type { ActionError, ActionResult } from '@/server/errors';

/** Maps server-side field errors back onto React Hook Form and announces the message. */
export function applyActionError<T extends FieldValues, U extends FieldValues = T>(form: UseFormReturn<T, unknown, U> | null, error: ActionError): void {
  if (form && error.fieldErrors) {
    for (const [field, messages] of Object.entries(error.fieldErrors)) {
      if (messages?.[0]) form.setError(field as Path<T>, { type: 'server', message: messages[0] });
    }
  }
  toast.error(error.message);
}

/** Runs an action, toasting success or failure. Returns the data on success. */
export async function runWithToast<T>(action: () => Promise<ActionResult<T>>, successMessage?: string): Promise<T | undefined> {
  const result = await action();
  if (!result.ok) {
    toast.error(result.error.message);
    return undefined;
  }
  if (successMessage) toast.success(successMessage);
  return result.data;
}

export function FormErrorSummary({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      {message}
    </div>
  );
}
