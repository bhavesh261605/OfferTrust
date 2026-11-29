'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, useTransition, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { ActionResult } from '@/server/errors';
import { Button, type ButtonProps } from './ui/button';
import { ConfirmDialog, Dialog } from './ui/dialog';
import { Select, Textarea } from './ui/primitives';

type BoundAction = () => Promise<ActionResult<unknown>>;

/**
 * Runs a bound server action (e.g. `decideMembership.bind(null, id, true)`), shows feedback and
 * refreshes server data. Optionally asks for confirmation first.
 */
export function ActionButton({ action, label, successMessage, confirm, variant = 'secondary', size = 'sm', icon }: {
  action: BoundAction;
  label: string;
  successMessage: string;
  confirm?: { title: string; description: string; confirmLabel?: string };
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  icon?: ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const run = async () => {
    const result = await action();
    if (!result.ok) {
      toast.error(result.error.message);
      return false;
    }
    toast.success(successMessage);
    router.refresh();
    return true;
  };

  if (confirm) {
    return (
      <ConfirmDialog
        trigger={<Button variant={variant} size={size}>{icon}{label}</Button>}
        title={confirm.title}
        description={confirm.description}
        confirmLabel={confirm.confirmLabel ?? label}
        variant={variant === 'secondary' ? 'primary' : variant}
        onConfirm={async () => {
          await run();
        }}
      />
    );
  }
  return (
    <Button variant={variant} size={size} loading={pending} onClick={() => startTransition(async () => { await run(); })}>
      {icon}{label}
    </Button>
  );
}

/**
 * Dialog that collects a documented reason (and optionally a choice) before running a bound
 * server action as `action(choice, reason)` or `action(reason)`. Used for moderation decisions,
 * revocations and responses where accountability requires a written reason.
 */
export function ReasonActionDialog({
  action, triggerLabel, title, description, reasonLabel = 'Reason', minLength = 10, options, optionLabel = 'Decision',
  confirmLabel = 'Submit', successMessage, variant = 'primary', triggerVariant = 'secondary', placeholder, defaultOption,
}: {
  action: (...args: string[]) => Promise<ActionResult<unknown>>;
  triggerLabel: string;
  title: string;
  description?: string;
  reasonLabel?: string;
  minLength?: number;
  options?: { value: string; label: string }[];
  optionLabel?: string;
  confirmLabel?: string;
  successMessage: string;
  variant?: ButtonProps['variant'];
  triggerVariant?: ButtonProps['variant'];
  placeholder?: string;
  defaultOption?: string;
}) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(defaultOption ?? options?.[0]?.value ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (reason.trim().length < minLength) {
      setError(`Please write at least ${minLength} characters.`);
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = options ? await action(choice, reason.trim()) : await action(reason.trim());
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      toast.success(successMessage);
      setOpen(false);
      setReason('');
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen} title={title} description={description}
      trigger={<Button variant={triggerVariant} size="sm">{triggerLabel}</Button>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {options ? (
          <div className="space-y-1.5">
            <label htmlFor={`${id}-choice`} className="block text-sm font-medium text-slate-800">{optionLabel}</label>
            <Select id={`${id}-choice`} value={choice} onChange={(event) => setChoice(event.target.value)}>
              {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <label htmlFor={`${id}-reason`} className="block text-sm font-medium text-slate-800">{reasonLabel}<span className="text-red-700" aria-hidden="true">*</span></label>
          <Textarea id={`${id}-reason`} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={placeholder}
            aria-invalid={error ? true : undefined} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`} required maxLength={3000} />
          <p id={`${id}-hint`} className="text-xs text-slate-600">Minimum {minLength} characters. This is recorded in the audit trail.</p>
          {error ? <p id={`${id}-error`} role="alert" className="text-xs font-medium text-red-700">{error}</p> : null}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" variant={variant} loading={pending}>{confirmLabel}</Button>
        </div>
      </form>
    </Dialog>
  );
}
