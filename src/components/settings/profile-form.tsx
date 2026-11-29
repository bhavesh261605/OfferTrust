'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { profileSchema } from '@/lib/validation/schemas';
import { updateProfile } from '@/server/actions/auth';
import { applyActionError } from '../forms/form-helpers';
import { Button } from '../ui/button';
import { Field } from '../ui/field';
import { Input } from '../ui/primitives';

export function ProfileForm({ fullName, headline }: { fullName: string; headline: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useForm<z.input<typeof profileSchema>, unknown, z.output<typeof profileSchema>>({ resolver: zodResolver(profileSchema), defaultValues: { fullName, headline } });
  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const result = await updateProfile(form.getValues());
      if (!result.ok) {
        applyActionError(form, result.error);
        return;
      }
      toast.success('Profile updated.');
      router.refresh();
    }),
  );
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <Field label="Full name" error={form.formState.errors.fullName?.message} required><Input autoComplete="name" {...form.register('fullName')} /></Field>
      <Field label="Headline" error={form.formState.errors.headline?.message} hint="Optional, up to 160 characters."><Input {...form.register('headline')} /></Field>
      <Button type="submit" loading={pending}>Save profile</Button>
    </form>
  );
}
