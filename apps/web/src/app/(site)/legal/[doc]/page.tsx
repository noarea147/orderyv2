import { APP_NAME } from '@ordery/shared';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDay } from '@/components/web/format';
import { pageLocale } from '@/server/web/site';

/** Legal documents and how many numbered sections each has in `web.legal.<doc>.s<n>{t,b}`. */
const DOCS = { terms: 8, privacy: 9, sponsored: 6 } as const;
type Doc = keyof typeof DOCS;
/** Date of the current version of the documents (Africa/Tunis). */
const LAST_UPDATED = '2026-12-10';

const isDoc = (value: string): value is Doc => Object.hasOwn(DOCS, value);

type Props = { params: Promise<{ doc: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { doc } = await params;
  if (!isDoc(doc)) notFound();
  const t = await getTranslations(`web.legal.${doc}`);
  return { title: t('title'), description: t('intro', { app: APP_NAME }), alternates: { canonical: `/legal/${doc}` } };
}

export default async function LegalPage({ params }: Props) {
  const { doc } = await params;
  if (!isDoc(doc)) notFound();
  const [t, locale] = await Promise.all([getTranslations(), pageLocale()]);
  const sections = Array.from({ length: DOCS[doc] }, (_, i) => i + 1);
  const others = (Object.keys(DOCS) as Doc[]).filter((d) => d !== doc);
  return (
    <div className="container grid gap-10 py-12 lg:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label={t('profile.legal')} className="space-y-2 text-sm lg:sticky lg:top-24 lg:self-start">
        {(Object.keys(DOCS) as Doc[]).map((d) => (
          <Link
            key={d}
            href={`/legal/${d}`}
            aria-current={d === doc ? 'page' : undefined}
            className="block rounded-lg px-3 py-2 font-medium hover:bg-accent aria-[current=page]:bg-accent aria-[current=page]:font-bold"
          >
            {t(`web.legal.${d}.title`)}
          </Link>
        ))}
      </nav>
      <article className="max-w-3xl space-y-8">
        <header className="space-y-3">
          <h1 className="font-display text-3xl font-extrabold sm:text-4xl">{t(`web.legal.${doc}.title`)}</h1>
          <p className="text-sm text-muted-foreground">{t('web.legal.updated', { date: formatDay(LAST_UPDATED, locale, true) })}</p>
          <p className="text-lg leading-relaxed">{t(`web.legal.${doc}.intro`, { app: APP_NAME })}</p>
        </header>
        <ol className="space-y-7">
          {sections.map((n) => (
            <li key={n} className="space-y-2">
              <h2 className="font-display text-xl font-bold">
                <span className="ltr-nums me-2 text-primary">{n}.</span>
                {t(`web.legal.${doc}.s${n}t`)}
              </h2>
              <p className="whitespace-pre-line leading-relaxed text-muted-foreground">
                {t(`web.legal.${doc}.s${n}b`, { app: APP_NAME })}
              </p>
            </li>
          ))}
        </ol>
        {doc === 'privacy' ? (
          <>
            <p className="rounded-xl border-s-4 border-secondary bg-secondary/5 p-4 text-sm">{t('legal.inpdp')}</p>
            <p>
              <Link href="/account/delete" className="font-semibold text-primary hover:underline">
                {t('accountDelete.privacyCta')}
              </Link>
            </p>
          </>
        ) : null}
        <footer className="space-y-2 border-t pt-6 text-sm text-muted-foreground">
          <p>{t('web.legal.contact')}</p>
          <p className="flex flex-wrap gap-4">
            {others.map((d) => (
              <Link key={d} href={`/legal/${d}`} className="font-semibold text-primary hover:underline">
                {t(`web.legal.${d}.title`)}
              </Link>
            ))}
          </p>
        </footer>
      </article>
    </div>
  );
}
