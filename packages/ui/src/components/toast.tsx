'use client';

import * as ToastPrimitive from '@radix-ui/react-toast';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import * as React from 'react';
import { cn } from '../cn';

export type ToastVariant = 'default' | 'success' | 'error';

export interface ToastOptions {
  title: React.ReactNode;
  description?: React.ReactNode;
  variant?: ToastVariant;
  /** Milliseconds before it closes itself (default 4500; errors 7000). */
  duration?: number;
  action?: { label: string; onClick: () => void };
}

interface ToastEntry extends ToastOptions {
  id: number;
}

type Listener = (toasts: ToastEntry[]) => void;

const MAX_VISIBLE = 4;
let entries: ToastEntry[] = [];
let nextId = 1;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener(entries);
}

/** Removes a toast (or all of them when no id is given). */
export function dismissToast(id?: number): void {
  entries = id === undefined ? [] : entries.filter((t) => t.id !== id);
  emit();
}

/**
 * Shows a toast from anywhere in client code (no hook needed). `<Toaster />` must be mounted once.
 *
 *   toast({ title: t('common.saved'), variant: 'success' });
 *   toast.error(t('errors.generic'));
 */
export function toast(options: ToastOptions): number {
  const id = nextId++;
  entries = [...entries, { ...options, id }].slice(-MAX_VISIBLE);
  emit();
  return id;
}
toast.success = (title: React.ReactNode, description?: React.ReactNode) =>
  toast({ title, description, variant: 'success' });
toast.error = (title: React.ReactNode, description?: React.ReactNode) =>
  toast({ title, description, variant: 'error' });

const ICONS: Record<ToastVariant, React.ReactNode> = {
  default: <Info className="size-5 text-secondary" aria-hidden="true" />,
  success: <CheckCircle2 className="size-5 text-success" aria-hidden="true" />,
  error: <AlertTriangle className="size-5 text-destructive" aria-hidden="true" />,
};

/** Mount once near the root (the web app does it in its providers). */
export function Toaster({ closeLabel = 'Close' }: { closeLabel?: string }) {
  const [toasts, setToasts] = React.useState<ToastEntry[]>(entries);

  React.useEffect(() => {
    listeners.add(setToasts);
    setToasts(entries);
    return () => {
      listeners.delete(setToasts);
    };
  }, []);

  return (
    <ToastPrimitive.Provider swipeDirection="down">
      {toasts.map((t) => {
        const variant = t.variant ?? 'default';
        return (
          <ToastPrimitive.Root
            key={t.id}
            duration={t.duration ?? (variant === 'error' ? 7000 : 4500)}
            type={variant === 'error' ? 'foreground' : 'background'}
            onOpenChange={(open) => {
              if (!open) dismissToast(t.id);
            }}
            className={cn(
              'pointer-events-auto flex w-full items-start gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-lift animate-toast-in',
              variant === 'error' && 'border-destructive/40',
              variant === 'success' && 'border-success/40',
            )}
          >
            <span className="mt-0.5 shrink-0">{ICONS[variant]}</span>
            <div className="min-w-0 flex-1 space-y-0.5">
              <ToastPrimitive.Title className="text-sm font-semibold">{t.title}</ToastPrimitive.Title>
              {t.description ? (
                <ToastPrimitive.Description className="text-sm text-muted-foreground">
                  {t.description}
                </ToastPrimitive.Description>
              ) : null}
              {t.action ? (
                <ToastPrimitive.Action asChild altText={t.action.label}>
                  <button
                    type="button"
                    onClick={t.action.onClick}
                    className="mt-1 text-sm font-semibold text-secondary underline-offset-4 hover:underline"
                  >
                    {t.action.label}
                  </button>
                </ToastPrimitive.Action>
              ) : null}
            </div>
            <ToastPrimitive.Close
              aria-label={closeLabel}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </ToastPrimitive.Close>
          </ToastPrimitive.Root>
        );
      })}
      <ToastPrimitive.Viewport className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] mx-auto flex w-full max-w-md flex-col gap-2 p-4 sm:inset-x-auto sm:end-0" />
    </ToastPrimitive.Provider>
  );
}
