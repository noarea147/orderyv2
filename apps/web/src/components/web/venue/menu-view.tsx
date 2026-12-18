'use client';

import {
  ALLERGEN_LABELS,
  ITEM_TAG_LABELS,
  formatTND,
  labelOf,
  normalizeText,
  optionGroupName,
  pickTranslation,
  type Locale,
  type MenuDto,
} from '@ordery/shared';
import { Badge, EmptyState, Input, cn } from '@ordery/ui';
import { Search, UtensilsCrossed } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Image from 'next/image';
import { useMemo, useState } from 'react';

type Item = MenuDto['sections'][number]['items'][number];

function variantName(v: { name: string; nameAr?: string | null; nameEn?: string | null }, locale: Locale) {
  if (locale === 'ar' && v.nameAr) return v.nameAr;
  if (locale === 'en' && v.nameEn) return v.nameEn;
  return v.name;
}

function ItemRow({ item, locale }: { item: Item; locale: Locale }) {
  const t = useTranslations();
  const name = pickTranslation(item.name, locale);
  const description = item.description ? pickTranslation(item.description, locale) : '';
  const prices = item.variants.length ? item.variants.map((v) => v.priceMillimes) : [item.priceMillimes];
  const minPrice = Math.min(...prices);
  const optionGroups = [...new Map(item.options.map((o) => [o.group, optionGroupName(o, locale)])).values()];
  return (
    <li
      className={cn(
        'flex gap-3 rounded-xl p-3 transition-colors hover:bg-accent/40 sm:gap-4',
        !item.available && 'opacity-60',
      )}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h4 className={cn('font-semibold leading-snug', !item.available && 'line-through decoration-1')}>{name}</h4>
          {!item.available ? <Badge variant="outline">{t('menu.soldOut')}</Badge> : null}
          {item.tags.map((tag) => (
            <Badge key={tag} variant={tag === 'popular' || tag === 'new' ? 'default' : 'outline'} className="text-[11px]">
              {labelOf(ITEM_TAG_LABELS[tag], locale)}
            </Badge>
          ))}
        </div>
        {description ? <p className="text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
        {item.variants.length > 1 ? (
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            {item.variants.map((v) => (
              <span key={v.id}>
                {variantName(v, locale)} <span className="ltr-nums font-semibold text-foreground">{formatTND(v.priceMillimes, locale)}</span>
              </span>
            ))}
          </p>
        ) : null}
        {optionGroups.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            {t('menu.options')}: {optionGroups.join(' · ')}
          </p>
        ) : null}
        {item.allergens.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            {t('menu.allergens')}: {item.allergens.map((a) => labelOf(ALLERGEN_LABELS[a], locale)).join(', ')}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <p className="ltr-nums whitespace-nowrap font-display text-base font-bold text-primary">
          {item.variants.length > 1 ? t('menu.from', { price: formatTND(minPrice, locale) }) : formatTND(minPrice, locale)}
        </p>
        {item.photo ? (
          <Image
            src={item.photo.thumb}
            alt={name}
            width={88}
            height={88}
            className="size-20 rounded-lg object-cover sm:size-[88px]"
            loading="lazy"
          />
        ) : null}
      </div>
    </li>
  );
}

/** Public menu: menu switcher (time windows), section jump links, in-menu search, sold-out greyed. */
export function MenuView({ menus }: { menus: MenuDto[] }) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const [menuId, setMenuId] = useState(menus[0]?.id ?? null);
  const [query, setQuery] = useState('');
  const menu = menus.find((m) => m.id === menuId) ?? menus[0];

  const sections = useMemo(() => {
    if (!menu) return [];
    const needle = normalizeText(query.trim());
    if (!needle) return menu.sections;
    return menu.sections
      .map((section) => ({
        ...section,
        items: section.items.filter((item) =>
          [item.name.fr, item.name.ar, item.name.en, item.description?.fr, item.description?.en, item.description?.ar]
            .filter(Boolean)
            .some((text) => normalizeText(text as string).includes(needle)),
        ),
      }))
      .filter((section) => section.items.length > 0);
  }, [menu, query]);

  if (!menu) {
    return <EmptyState icon={<UtensilsCrossed className="size-6" aria-hidden="true" />} title={t('menu.empty')} />;
  }

  return (
    <div className="space-y-4">
      {menus.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('menu.title')}>
          {menus.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={m.id === menu.id}
              onClick={() => setMenuId(m.id)}
              className={cn(
                'rounded-full border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                m.id === menu.id ? 'border-secondary bg-secondary text-secondary-foreground' : 'bg-card hover:bg-accent',
              )}
            >
              {m.name}
              {m.activeFrom && m.activeTo ? (
                <span className="ltr-nums ms-1.5 text-xs font-normal opacity-80">
                  {m.activeFrom}–{m.activeTo}
                </span>
              ) : null}
              {m.activeNow && (m.activeFrom || m.activeTo) ? (
                <span className="ms-1.5 inline-block size-2 rounded-full bg-success align-middle" aria-label={t('menu.availableNow')} />
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      {menu.activeFrom && menu.activeTo && !menu.activeNow ? (
        <p className="rounded-lg bg-accent px-3 py-2 text-sm">
          {t('menu.availableFromTo', { from: menu.activeFrom, to: menu.activeTo })}
        </p>
      ) : null}

      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('menu.searchPlaceholder')}
          aria-label={t('menu.searchPlaceholder')}
          className="ps-9"
        />
      </div>

      {!query && menu.sections.length > 1 ? (
        <nav aria-label={t('web.venue.sections')} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {menu.sections.map((section) => (
            <a
              key={section.id}
              href={`#section-${section.id}`}
              className="shrink-0 rounded-full bg-muted px-3 py-1.5 text-sm font-medium hover:bg-accent"
            >
              {pickTranslation(section.name, locale)}
            </a>
          ))}
        </nav>
      ) : null}

      {sections.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">{t('menu.noMatch', { query })}</p>
      ) : (
        <div className="space-y-6">
          {sections.map((section) => (
            <section key={section.id} id={`section-${section.id}`} className="scroll-mt-36">
              <h3 className="mb-1 border-b pb-2 font-display text-lg font-bold">{pickTranslation(section.name, locale)}</h3>
              <ul className="divide-y divide-border/60">
                {section.items.map((item) => (
                  <ItemRow key={item.id} item={item} locale={locale} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
