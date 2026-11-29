'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { ROLE_LABELS, SELF_SERVICE_ROLES } from '@/lib/auth/permissions';
import { forgotPasswordSchema, resetPasswordSchema, signInSchema, signUpSchema } from '@/lib/validation/schemas';
import { requestPasswordReset, signIn, signUp, updatePassword } from '@/server/actions/auth';
import { Button } from '../ui/button';
import { Checkbox, Field } from '../ui/field';
import { Alert, Input } from '../ui/primitives';
import { FormErrorSummary } from './form-helpers';

const ROLE_HINTS: Record<string, string> = {
  candidate: 'Upload and verify offers, control who sees your compensation.',
  hr: 'Run reference checks and request consent-based compensation access.',
  company_admin: 'Register your company, issue offer references and confirm offers.',
};

export function SignInForm() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof signInSchema>>({ resolver: zodResolver(signInSchema), defaultValues: { email: '', password: '' } });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      setError(null);
      const result = await signIn(values);
      if (result && !result.ok) setError(result.error.message);
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormErrorSummary message={error} />
      <Field label="Email" error={errors.email?.message} required>
        <Input type="email" autoComplete="email" {...form.register('email')} />
      </Field>
      <Field label="Password" error={errors.password?.message} required>
        <Input type="password" autoComplete="current-password" {...form.register('password')} />
      </Field>
      <div className="flex justify-end">
        <Link href="/forgot-password" className="text-sm font-medium text-navy-700 hover:underline">Forgot password?</Link>
      </div>
      <Button type="submit" className="w-full" loading={pending}>Sign in</Button>
    </form>
  );
}

export function SignUpForm() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm<z.input<typeof signUpSchema>, unknown, z.output<typeof signUpSchema>>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { fullName: '', email: '', password: '', role: 'candidate', acceptTerms: false as unknown as true },
  });
  const { errors } = form.formState;
  const role = useWatch({ control: form.control, name: 'role' });

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      setError(null);
      const result = await signUp(form.getValues());
      if (!result) return;
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setSentTo(values.email);
    }),
  );

  if (sentTo) {
    return (
      <Alert tone="success" title="Check your inbox" live>
        <p className="flex items-start gap-2"><MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          We sent a confirmation link to <strong>{sentTo}</strong>. Confirm your email to activate your account.</p>
      </Alert>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormErrorSummary message={error} />
      <Field label="Full name" error={errors.fullName?.message} required>
        <Input autoComplete="name" {...form.register('fullName')} />
      </Field>
      <Field label="Work or personal email" error={errors.email?.message} required>
        <Input type="email" autoComplete="email" {...form.register('email')} />
      </Field>
      <Field label="Password" error={errors.password?.message} hint="At least 10 characters with letters and numbers." required>
        <Input type="password" autoComplete="new-password" {...form.register('password')} />
      </Field>
      <fieldset>
        <legend className="text-sm font-medium text-slate-800">I am joining as</legend>
        <div className="mt-2 grid gap-2">
          {SELF_SERVICE_ROLES.map((value) => (
            <label key={value} className="flex cursor-pointer items-start gap-3 rounded-md border border-slate-200 bg-white p-3 has-[:checked]:border-navy-500 has-[:checked]:bg-navy-50">
              <input type="radio" value={value} className="mt-1 accent-navy-700" {...form.register('role')} />
              <span>
                <span className="block text-sm font-medium text-slate-900">{ROLE_LABELS[value]}</span>
                <span className="block text-xs text-slate-600">{ROLE_HINTS[value]}</span>
              </span>
            </label>
          ))}
        </div>
        {errors.role ? <p className="mt-1 text-xs font-medium text-red-700">{errors.role.message}</p> : null}
        {role !== 'candidate' ? (
          <p className="mt-2 text-xs text-slate-600">Company and HR capabilities unlock after moderator verification of your company.</p>
        ) : null}
      </fieldset>
      <div>
        <Checkbox
          label={<>I agree to use OfferTrust only for genuine recruitment purposes and accept the <Link href="/#privacy" className="font-medium text-navy-700 underline">privacy approach</Link>.</>}
          {...form.register('acceptTerms')}
        />
        {errors.acceptTerms ? <p className="mt-1 text-xs font-medium text-red-700" role="alert">{errors.acceptTerms.message}</p> : null}
      </div>
      <Button type="submit" className="w-full" loading={pending}>Create account</Button>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof forgotPasswordSchema>>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } });

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await requestPasswordReset(values);
      if (result.ok) setDone(true);
      else setError(result.error.message);
    }),
  );

  if (done) {
    return <Alert tone="success" title="Check your email" live>If an account exists for that address, we sent a link to reset your password.</Alert>;
  }
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormErrorSummary message={error} />
      <Field label="Email" error={form.formState.errors.email?.message} required>
        <Input type="email" autoComplete="email" {...form.register('email')} />
      </Field>
      <Button type="submit" className="w-full" loading={pending}>Send reset link</Button>
    </form>
  );
}

export function ResetPasswordForm() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.input<typeof resetPasswordSchema>>({ resolver: zodResolver(resetPasswordSchema), defaultValues: { password: '', confirmPassword: '' } });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await updatePassword(values);
      if (result && !result.ok) setError(result.error.message);
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormErrorSummary message={error} />
      <Field label="New password" error={errors.password?.message} hint="At least 10 characters with letters and numbers." required>
        <Input type="password" autoComplete="new-password" {...form.register('password')} />
      </Field>
      <Field label="Confirm new password" error={errors.confirmPassword?.message} required>
        <Input type="password" autoComplete="new-password" {...form.register('confirmPassword')} />
      </Field>
      <Button type="submit" className="w-full" loading={pending}>Update password</Button>
    </form>
  );
}
