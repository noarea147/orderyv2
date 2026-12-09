'use client';

import * as LabelPrimitive from '@radix-ui/react-label';
import { Slot } from '@radix-ui/react-slot';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';
import { cn } from '../cn';
import { Button } from './button';

export const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root>
>(({ className, ...props }, ref) => (
  <LabelPrimitive.Root
    ref={ref}
    className={cn(
      'text-sm font-semibold leading-none text-foreground peer-disabled:cursor-not-allowed peer-disabled:opacity-60',
      className,
    )}
    {...props}
  />
));
Label.displayName = 'Label';

export interface FormFieldProps {
  label: React.ReactNode;
  /** Error message; when set the control gets `aria-invalid` and the message is announced. */
  error?: React.ReactNode;
  /** Helper text under the control. */
  hint?: React.ReactNode;
  required?: boolean;
  /** Text appended to the label of optional fields, e.g. `t('common.optional')`. */
  optionalLabel?: string;
  /** Use your own id (otherwise one is generated). */
  id?: string;
  className?: string;
  /** Hides the label visually (still read by screen readers). */
  hideLabel?: boolean;
  /** Exactly one form control; it receives `id`, `aria-describedby`, `aria-invalid`, `aria-required`. */
  children: React.ReactElement;
}

/**
 * Label + control + hint + error, wired for accessibility:
 *
 *   <FormField label={t('auth.email')} error={errors.email} required>
 *     <Input type="email" name="email" />
 *   </FormField>
 */
export function FormField({
  label,
  error,
  hint,
  required,
  optionalLabel,
  id,
  className,
  hideLabel,
  children,
}: FormFieldProps) {
  const generated = React.useId();
  const controlId = id ?? generated;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={controlId} className={hideLabel ? 'sr-only' : undefined}>
        {label}
        {required ? (
          <span aria-hidden="true" className="ms-0.5 text-destructive">
            *
          </span>
        ) : optionalLabel ? (
          <span className="ms-1.5 text-xs font-normal text-muted-foreground">({optionalLabel})</span>
        ) : null}
      </Label>
      <Slot
        id={controlId}
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        aria-required={required || undefined}
      >
        {children}
      </Slot>
      {hint ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Form-level error banner (e.g. "invalid credentials"). Renders nothing when empty. */
export function FormError({ children, className }: { children?: React.ReactNode; className?: string }) {
  if (!children) return null;
  return (
    <div
      role="alert"
      className={cn(
        'rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm font-medium text-destructive',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Maps zod `flatten().fieldErrors` (or the API `details.fieldErrors`) to one message per field. */
export function firstFieldErrors(
  fieldErrors: Record<string, string[] | undefined> | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fieldErrors) return out;
  for (const [field, list] of Object.entries(fieldErrors)) {
    const first = list?.[0];
    if (first) out[field] = first;
  }
  return out;
}

export interface PaginationProps {
  /** Cursor pagination: only previous/next make sense. */
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious?: () => void;
  onNext?: () => void;
  previousLabel: string;
  nextLabel: string;
  /** Optional text between the buttons, e.g. "Page 2" or "1–20". */
  children?: React.ReactNode;
  loading?: boolean;
  className?: string;
}

/** Previous / next controls for cursor-paginated lists (the API paginates with cursors). */
export function Pagination({
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
  previousLabel,
  nextLabel,
  children,
  loading,
  className,
}: PaginationProps) {
  return (
    <nav aria-label="pagination" className={cn('flex items-center justify-between gap-3', className)}>
      <Button variant="outline" size="sm" disabled={!hasPrevious || loading} onClick={onPrevious}>
        <ChevronLeft className="rtl-flip" aria-hidden="true" />
        {previousLabel}
      </Button>
      {children ? <span className="text-sm text-muted-foreground">{children}</span> : <span />}
      <Button variant="outline" size="sm" disabled={!hasNext} loading={loading} onClick={onNext}>
        {nextLabel}
        <ChevronRight className="rtl-flip" aria-hidden="true" />
      </Button>
    </nav>
  );
}
