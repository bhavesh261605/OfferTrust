'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { forgotPasswordSchema, profileSchema, resetPasswordSchema, signInSchema, signUpSchema } from '@/lib/validation/schemas';
import { getSession, requireActionSession } from '../auth';
import { siteUrl } from '../env';
import { AppError, runAction, unwrap, type ActionResult } from '../errors';
import { createUserClient } from '../supabase/clients';
import { revalidatePath } from 'next/cache';

async function origin(): Promise<string> {
  const headerList = await headers();
  return siteUrl(headerList.get('origin'));
}

export async function signIn(input: unknown): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { email, password } = signInSchema.parse(input);
    const supabase = await createUserClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      if (error.code === 'email_not_confirmed') {
        throw new AppError('forbidden', 'Please confirm your email address using the link we sent you.');
      }
      if (error.status === 429) throw new AppError('rate_limited');
      // Same message for unknown email and wrong password to avoid account enumeration.
      throw new AppError('unauthenticated', 'Invalid email or password.');
    }
    await supabase.rpc('record_auth_event', { p_event: 'auth.signed_in' });
    redirect('/app');
  });
}

export async function signUp(input: unknown): Promise<ActionResult<{ confirmationRequired: boolean }>> {
  return runAction(async () => {
    const data = signUpSchema.parse(input);
    const supabase = await createUserClient();
    const { data: result, error } = await supabase.auth.signUp({
      email: data.email,
      password: data.password,
      options: {
        // The role is only a request: the database trigger accepts candidate, hr or
        // company_admin and ignores anything else (moderators cannot self-register).
        data: { full_name: data.fullName, requested_role: data.role },
        emailRedirectTo: `${await origin()}/auth/confirm?next=/app`,
      },
    });
    if (error) {
      if (error.status === 429) throw new AppError('rate_limited');
      if (error.code === 'weak_password') throw new AppError('validation', 'Choose a stronger password.');
      throw new AppError('validation', 'We could not create your account. Check your details and try again.');
    }
    if (result.session) redirect('/app');
    return { confirmationRequired: true };
  });
}

export async function signOut(): Promise<void> {
  const session = await getSession();
  if (session) {
    await session.supabase.rpc('record_auth_event', { p_event: 'auth.signed_out' });
    await session.supabase.auth.signOut();
  }
  redirect('/login');
}

export async function requestPasswordReset(input: unknown): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { email } = forgotPasswordSchema.parse(input);
    const supabase = await createUserClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${await origin()}/auth/confirm?next=/reset-password`,
    });
    if (error?.status === 429) throw new AppError('rate_limited');
    // Always succeed so the response does not reveal whether the account exists.
    return null;
  });
}

export async function updatePassword(input: unknown): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { password } = resetPasswordSchema.parse(input);
    const supabase = await createUserClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw new AppError('unauthenticated', 'Your reset link has expired. Request a new one.');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new AppError('validation', error.code === 'same_password' ? 'Choose a password you have not used before.' : 'Password could not be updated.');
    await supabase.rpc('record_auth_event', { p_event: 'auth.password_changed' });
    redirect('/app');
  });
}

export async function updateProfile(input: unknown): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase, userId } = await requireActionSession();
    const data = profileSchema.parse(input);
    unwrap(await supabase.from('profiles').update({ full_name: data.fullName, headline: data.headline }).eq('id', userId));
    revalidatePath('/app', 'layout');
    return null;
  });
}
