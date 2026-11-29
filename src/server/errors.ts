import 'server-only';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';

export type ErrorCode = 'unauthenticated' | 'forbidden' | 'not_found' | 'conflict' | 'validation' | 'rate_limited' | 'unavailable' | 'internal';

export interface ActionError {
  code: ErrorCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: ActionError };

export const HTTP_STATUS: Record<ErrorCode, number> = {
  unauthenticated: 401, forbidden: 403, not_found: 404, conflict: 409, validation: 422, rate_limited: 429, internal: 500,
  unavailable: 503,
};

const GENERIC_MESSAGES: Record<ErrorCode, string> = {
  unauthenticated: 'Please sign in to continue.',
  forbidden: 'You do not have permission to perform this action.',
  not_found: 'The requested item was not found.',
  conflict: 'This action conflicts with the current state. Refresh and try again.',
  validation: 'Some of the information provided is invalid.',
  rate_limited: 'Too many requests. Please wait before trying again.',
  internal: 'Something went wrong. Please try again.',
  unavailable: 'The live service is temporarily unavailable. Please try again later.',
};

export class AppError extends Error {
  constructor(readonly code: ErrorCode, message?: string, readonly fieldErrors?: Record<string, string[]>) {
    super(message ?? GENERIC_MESSAGES[code]);
    this.name = 'AppError';
  }
}

/** Application error codes raised by OfferTrust database functions (see private.fail). */
const DB_CODES: Record<string, ErrorCode> = {
  OT401: 'unauthenticated', OT403: 'forbidden', OT404: 'not_found', OT409: 'conflict', OT422: 'validation', OT429: 'rate_limited',
  '23505': 'conflict', '23514': 'validation', '23502': 'validation', '22P02': 'validation', '22007': 'validation',
  '22008': 'validation', '42501': 'forbidden', PGRST116: 'not_found',
};

interface DatabaseErrorLike {
  code?: string;
  message?: string;
}

/**
 * Converts a Supabase/PostgREST error into an AppError. Messages from OfferTrust's own
 * functions (OT* codes) are written to be user-safe; anything else is replaced by a generic
 * message so internal details never reach the client.
 */
export function fromDatabaseError(error: DatabaseErrorLike): AppError {
  const code = error.code ? DB_CODES[error.code] : undefined;
  if (code && error.code?.startsWith('OT')) return new AppError(code, error.message);
  if (code) return new AppError(code);
  console.error('Unexpected database error', { code: error.code });
  return new AppError('internal');
}

type SuccessData<R> = R extends { error: null; data: infer D } ? D : never;

/** Returns the successful result's data or throws a mapped AppError. */
export function unwrap<R extends { data: unknown; error: DatabaseErrorLike | null }>(result: R): SuccessData<R> {
  if (result.error) throw fromDatabaseError(result.error);
  return result.data as SuccessData<R>;
}

export function toActionError(error: unknown): ActionError {
  if (error instanceof AppError) {
    return { code: error.code, message: error.message, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}) };
  }
  if (error instanceof z.ZodError) {
    const flattened = z.flattenError(error);
    return {
      code: 'validation',
      message: flattened.formErrors[0] ?? GENERIC_MESSAGES.validation,
      fieldErrors: flattened.fieldErrors as Record<string, string[]>,
    };
  }
  console.error('Unhandled action error', error instanceof Error ? error.name : typeof error);
  return { code: 'internal', message: GENERIC_MESSAGES.internal };
}

/** Wraps a server action body with uniform error handling. Next.js redirects pass through. */
export async function runAction<T>(body: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await body() };
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, error: toActionError(error) };
  }
}

export function jsonError(error: unknown): Response {
  const actionError = toActionError(error);
  return Response.json({ error: actionError }, { status: HTTP_STATUS[actionError.code] });
}
