'use client';

import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface FieldProps {
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  className?: string;
  children: ReactElement<Record<string, unknown>>;
}

/**
 * Accessible form field: associates the label, hint and error with the control through
 * htmlFor / aria-describedby and sets aria-invalid so screen readers announce problems.
 */
export function Field({ label, error, hint, required, className, children }: FieldProps) {
  const generated = useId();
  const id = (children.props.id as string | undefined) ?? generated;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  const control = isValidElement(children)
    ? cloneElement(children, {
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy,
        'aria-required': required || undefined,
      })
    : children;

  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {label}
        {required ? <span className="ml-0.5 text-red-700" aria-hidden="true">*</span> : null}
      </label>
      {control}
      {hint ? <p id={hintId} className="text-xs text-slate-600">{hint}</p> : null}
      {error ? <p id={errorId} className="text-xs font-medium text-red-700">{error}</p> : null}
    </div>
  );
}

/** Fieldset of checkboxes with a legend (used for field-level consent selection). */
export function CheckboxGroup({ legend, error, children, hint }: { legend: ReactNode; error?: string; hint?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <fieldset aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined} aria-invalid={error ? true : undefined}>
      <legend className="text-sm font-medium text-slate-800">{legend}</legend>
      {hint ? <p id={`${id}-hint`} className="mt-0.5 text-xs text-slate-600">{hint}</p> : null}
      <div className="mt-2 grid gap-2 sm:grid-cols-2">{children}</div>
      {error ? <p id={`${id}-error`} className="mt-1 text-xs font-medium text-red-700">{error}</p> : null}
    </fieldset>
  );
}

export function Checkbox({ label, description, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; description?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-white px-3 py-2">
      <input id={id} type="checkbox" className="mt-0.5 size-4 rounded border-slate-400 accent-navy-700" {...props} />
      <label htmlFor={id} className="text-sm text-slate-800">
        {label}
        {description ? <span className="block text-xs text-slate-600">{description}</span> : null}
      </label>
    </div>
  );
}
