import 'server-only';
import { z } from 'zod';
import { AppError } from './errors';

const serverEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url('NEXT_PUBLIC_SUPABASE_URL must be a URL'),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20, 'NEXT_PUBLIC_SUPABASE_ANON_KEY is required'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20, 'SUPABASE_SERVICE_ROLE_KEY is required'),
  NEXT_PUBLIC_SITE_URL: z.url().optional(),
  OCR_IMAGE_PROVIDER: z.enum(['tesseract', 'disabled']).default('tesseract'),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
const publicEnvSchema = serverEnvSchema.pick({ NEXT_PUBLIC_SUPABASE_URL: true, NEXT_PUBLIC_SUPABASE_ANON_KEY: true });

export function backendConfigured(): boolean {
  const result = publicEnvSchema.safeParse(process.env);
  return result.success && !result.data.NEXT_PUBLIC_SUPABASE_ANON_KEY.startsWith('replace-with');
}

export function publicServerEnv() {
  if (!backendConfigured()) throw new AppError('unavailable', 'The live service is not connected yet. You can explore the interactive demo without an account.');
  return publicEnvSchema.parse(process.env);
}

let cached: ServerEnv | null = null;

/** Validated server configuration. Throws a descriptive error when misconfigured. */
export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    console.error(`OfferTrust configuration: ${issues}`);
    throw new AppError('unavailable', 'The live service is not configured. Please contact the site operator.');
  }
  cached = parsed.data;
  return cached;
}

export function siteUrl(requestOrigin?: string | null): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? requestOrigin ?? 'http://localhost:3000';
}
