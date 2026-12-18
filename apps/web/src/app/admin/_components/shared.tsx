'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Textarea,
  toast,
} from '@ordery/ui';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { errorMessageKey } from '@/lib/api-client';

/** `(error) => toast.error(translated message)` for mutations. */
export function useErrorToast() {
  const t = useTranslations();
  return useCallback(
    (error: unknown) => {
      const details = (error as { details?: { reason?: string } } | null)?.details;
      const reasonKey = details?.reason ? `admin.errors.${details.reason}` : null;
      const message = reasonKey && t.has(reasonKey) ? t(reasonKey) : t(errorMessageKey(error));
      toast.error(message);
    },
    [t],
  );
}

/** Debounced copy of a value (search boxes). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  /** Shows a reason field; `required` blocks confirm while empty. */
  reason?: { label: string; required?: boolean; placeholder?: string };
  loading?: boolean;
  onConfirm: (reason: string) => void;
  children?: ReactNode;
}

/** Confirmation with an optional reason (suspend, hide, ban, reject…). */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive,
  reason,
  loading,
  onConfirm,
  children,
}: ConfirmDialogProps) {
  const t = useTranslations('common');
  const [text, setText] = useState('');
  useEffect(() => {
    if (open) setText('');
  }, [open]);
  const blocked = Boolean(reason?.required) && text.trim().length < 3;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!blocked) onConfirm(text.trim());
          }}
        >
          {reason ? (
            <FormField label={reason.label} required={reason.required}>
              <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={3} placeholder={reason.placeholder} />
            </FormField>
          ) : null}
          {children}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" variant={destructive ? 'destructive' : 'primary'} disabled={blocked} loading={loading}>
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
