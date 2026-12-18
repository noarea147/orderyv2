import { APP_NAME } from '@ordery/shared/constants';
import { cn } from '@ordery/ui';
import Image from 'next/image';
import Link from 'next/link';

export function LogoMark({ className }: { className?: string }) {
  return (
    <Image src="/ordery.png" unoptimized alt="" width={40} height={40} className={cn('size-10 shrink-0 rounded-[26%] shadow-sm', className)} />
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
          'font-display text-2xl font-extrabold tracking-[-0.05em]',
          tone === 'inverse' ? 'text-sidebar-foreground' : 'text-foreground',
        )}
      >
        {APP_NAME}
      </span>
    </>
  );
  const classes = cn('inline-flex shrink-0 items-center gap-2 rounded-md', className);
  if (!href) return <span className={classes}>{content}</span>;
  return (
    <Link href={href} className={classes} aria-label={APP_NAME}>
      {content}
    </Link>
  );
}
