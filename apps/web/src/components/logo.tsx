import { APP_NAME } from '@tawla/shared/constants';
import { cn } from '@tawla/ui';
import Link from 'next/link';

/** Brand mark: a café table seen from above inside a zellige diamond. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} aria-hidden="true" focusable="false">
      <rect x="4.5" y="4.5" width="23" height="23" rx="6" transform="rotate(45 16 16)" fill="hsl(var(--primary))" />
      <circle cx="16" cy="16" r="6.2" fill="none" stroke="hsl(var(--primary-foreground))" strokeWidth="2" />
      <circle cx="16" cy="16" r="1.9" fill="hsl(var(--primary-foreground))" />
    </svg>
  );
}

export function Logo({
  href = '/',
  className,
  tone = 'default',
}: {
  href?: string | null;
  className?: string;
  /** `inverse` for dark surfaces (sidebar). */
  tone?: 'default' | 'inverse';
}) {
  const content = (
    <>
      <LogoMark />
      <span
        className={cn(
          'font-display text-xl font-extrabold tracking-tight',
          tone === 'inverse' ? 'text-sidebar-foreground' : 'text-foreground',
        )}
      >
        {APP_NAME}
      </span>
    </>
  );
  const classes = cn('inline-flex items-center gap-2 rounded-md', className);
  if (!href) return <span className={classes}>{content}</span>;
  return (
    <Link href={href} className={classes} aria-label={APP_NAME}>
      {content}
    </Link>
  );
}
