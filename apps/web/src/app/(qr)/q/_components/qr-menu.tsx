'use client';

import { ALLERGEN_LABELS, ITEM_TAG_LABELS, normalizeText, type Locale, type MenuDto, type MenuItemDto, type QrContext } from '@ordery/shared';
import { Badge, Button, Input, cn } from '@ordery/ui';
import { ChevronRight, MapPin, Search, ShoppingBag, SlidersHorizontal, Smartphone, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Image from 'next/image';
import Link from 'next/link';
import { useMemo, useState, type CSSProperties } from 'react';
import { LanguageSwitcher } from '@/components/language-switcher';
import { GooglePlayBadge } from '@/components/site/google-play-badge';
import { CartSheet } from './cart-sheet';
import { NO_DIET_FILTERS, availableDietFilters, matchesDiet, toggled } from './diet-filters';
import { ItemSheet } from './item-sheet';
import { ServiceButtons } from './service-buttons';
import { contrastOn, useCart, useDeviceOrders, useFlag } from './store';
import { fromPrice, itemDescription, itemName, money, type QrMenuVenue } from './types';

export type { QrMenuVenue } from './types';

interface Props {
  qrToken: string;
  venue: QrMenuVenue;
  context: QrContext;
  menus: MenuDto[];
  serverNow: string;
  user: { name: string; phone: string | null } | null;
  /** Store page for this visitor's platform; null hides the "Get the app" banner. */
  appUrl: string | null;
}

const TRACK_WINDOW_MS = 12 * 3600_000;

function trackItemView(venueId: string, tableId: string | null, itemId: string) {
  try {
    void fetch('/api/v1/analytics', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ events: [{ venueId, type: 'item_view', source: 'qr', tableId, meta: { itemId } }] }),
    });
  } catch {
    // analytics must never break the menu
  }
}

function FilterChip({ label, pressed, onToggle }: { label: string; pressed: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onToggle}
      className={cn(
        'shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium',
        pressed ? 'border-[var(--venue)] bg-[var(--venue)] text-[var(--venue-fg)]' : 'hover:bg-muted',
      )}
    >
      {label}
    </button>
  );
}

export function QrMenu({ qrToken, venue, context, menus, serverNow, user, appUrl }: Props) {
  const locale = useLocale() as Locale;
  const t = useTranslations();
  const cart = useCart(venue.id);
  const { orders: deviceOrders } = useDeviceOrders(venue.id);
  const [appBannerDismissed, dismissAppBanner] = useFlag('app-banner');
  const [menuId, setMenuId] = useState(menus[0]?.id ?? null);
  const [query, setQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [chosenFilters, setChosenFilters] = useState(NO_DIET_FILTERS);
  const [selected, setSelected] = useState<{ item: MenuItemDto; menu: MenuDto } | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [clockOffsetMs] = useState(() => Date.parse(serverNow) - Date.now());

  const canDineIn = context.dineInEnabled && context.table !== null;
  const canOrder = context.orderingEnabled && venue.open.isOpen && (canDineIn || context.pickupEnabled);

  const orderingNotice = !context.orderingEnabled
    ? t('ordering.qr.browseOnly')
    : !venue.open.isOpen
      ? t(venue.open.labelKey, venue.open.labelParams)
      : !canDineIn && !context.pickupEnabled
        ? t('cart.scanToOrder')
        : !canDineIn && context.table === null
          ? t('ordering.qr.pickupOnly')
          : null;

  const menu = menus.find((m) => m.id === menuId) ?? menus[0] ?? null;
  const normalizedQuery = normalizeText(query.trim());
  const offered = useMemo(() => availableDietFilters(menu), [menu]);
  // Another menu may not offer a chip picked earlier: only the visible ones filter.
  const active = useMemo(
    () => ({
      tags: chosenFilters.tags.filter((x) => offered.tags.includes(x)),
      without: chosenFilters.without.filter((x) => offered.without.includes(x)),
    }),
    [chosenFilters, offered],
  );
  const filterCount = active.tags.length + active.without.length;
  const sections = useMemo(() => {
    if (!menu) return [];
    if (!normalizedQuery && filterCount === 0) return menu.sections;
    return menu.sections
      .map((s) => ({
        ...s,
        items: s.items.filter(
          (i) =>
            matchesDiet(i, active) &&
            normalizeText(`${itemName(i, locale)} ${itemDescription(i, locale)} ${Object.values(i.name).join(' ')}`).includes(
              normalizedQuery,
            ),
        ),
      }))
      .filter((s) => s.items.length > 0);
  }, [menu, normalizedQuery, locale, active, filterCount]);

  const recentOrders = deviceOrders.filter((o) => Date.now() + clockOffsetMs - Date.parse(o.at) < TRACK_WINDOW_MS);

  const blockedReason = (item: MenuItemDto, itemMenu: MenuDto): string | null => {
    if (!item.available) return t('menu.soldOut');
    if (!itemMenu.activeNow && itemMenu.activeFrom && itemMenu.activeTo) {
      return t('menu.availableFromTo', { from: itemMenu.activeFrom, to: itemMenu.activeTo });
    }
    if (!canOrder) return orderingNotice ?? t('cart.orderingClosed');
    return null;
  };

  const style = {
    '--venue': venue.themeColor,
    '--venue-fg': contrastOn(venue.themeColor),
    '--venue-soft': `${venue.themeColor}1a`,
  } as CSSProperties;

  const updatedDays = venue.menuUpdatedAt
    ? Math.max(0, Math.floor((Date.parse(serverNow) - Date.parse(venue.menuUpdatedAt)) / 86_400_000))
    : null;

  return (
    <div style={style} className="mx-auto min-h-dvh max-w-2xl bg-background pb-36">
      <header className="relative">
        <div className="relative h-36 w-full overflow-hidden bg-[var(--venue)] sm:h-44">
          {venue.cover ? (
            <Image src={venue.cover.card} alt="" fill priority sizes="(max-width: 672px) 100vw, 672px" className="object-cover" />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-black/0" />
          <div className="absolute end-3 top-3">
            <LanguageSwitcher tone="inverse" locales={venue.languages} />
          </div>
        </div>
        <div className="flex items-end gap-3 px-4">
          <div className="relative -mt-8 size-16 shrink-0 overflow-hidden rounded-2xl border-4 border-background bg-card shadow">
            {venue.logo ? (
              <Image src={venue.logo.thumb} alt="" fill sizes="64px" className="object-cover" />
            ) : (
              <span className="flex size-full items-center justify-center bg-[var(--venue)] text-xl font-bold text-[var(--venue-fg)]">
                {venue.name.slice(0, 1)}
              </span>
            )}
          </div>
          <div className="min-w-0 pb-1 pt-2">
            <h1 className="truncate text-xl font-bold">{venue.name}</h1>
            <p className={cn('text-sm', venue.open.isOpen ? 'text-success' : 'text-muted-foreground')}>
              {t(venue.open.labelKey, venue.open.labelParams)}
            </p>
          </div>
        </div>
      </header>

      <div className="space-y-3 px-4 pt-4">
        {context.table ? (
          <p
            className="flex items-center gap-2 rounded-xl bg-[var(--venue)] px-4 py-3 font-semibold text-[var(--venue-fg)]"
            data-testid="table-banner"
          >
            <MapPin className="size-4 shrink-0" aria-hidden />
            {context.table.zone
              ? t('ordering.qr.tableBanner', { table: context.table.label, zone: context.table.zone })
              : t('ordering.qr.tableBannerNoZone', { table: context.table.label })}
          </p>
        ) : (
          <p className="rounded-xl bg-muted px-4 py-3 text-sm font-medium">{t('qrMenu.generalQr', { venue: venue.name })}</p>
        )}

        {orderingNotice ? (
          <p className="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground" role="status">
            {orderingNotice}
          </p>
        ) : null}

        {recentOrders.map((o) => (
          <Link
            key={o.id}
            href={`/q/${qrToken}/order/${o.id}?t=${encodeURIComponent(o.token)}`}
            className="flex items-center justify-between rounded-xl border bg-card px-4 py-3 text-sm font-semibold"
            data-testid="track-order-link"
          >
            {t('ordering.qr.trackOrder', { number: o.number })}
            <ChevronRight className="rtl-flip size-4" aria-hidden />
          </Link>
        ))}

        {appBannerDismissed || !appUrl ? null : (
          <div className="flex items-center gap-3 rounded-xl bg-secondary/10 px-4 py-3 text-sm">
            <Smartphone className="size-5 shrink-0 text-secondary" aria-hidden />
            <p className="flex-1">{t('qrMenu.getTheApp')}</p>
            <GooglePlayBadge compact locale={locale} href={appUrl} className="h-9 w-auto" />
            <button
              type="button"
              onClick={dismissAppBanner}
              className="tap-target -me-2 flex items-center justify-center rounded-full p-2 text-muted-foreground"
              aria-label={t('qrMenu.dismiss')}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        )}
      </div>

      <nav
        aria-label={t('ordering.qr.sections')}
        className="sticky top-0 z-20 mt-4 space-y-2 border-b bg-background/95 px-4 pb-2 pt-3 backdrop-blur"
      >
        {menus.length > 1 ? (
          <div className="flex gap-2 overflow-x-auto" role="tablist" aria-label={t('menu.title')}>
            {menus.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={m.id === menu?.id}
                onClick={() => setMenuId(m.id)}
                className={cn(
                  'shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold',
                  m.id === menu?.id ? 'bg-[var(--venue)] text-[var(--venue-fg)]' : 'bg-muted text-foreground',
                )}
              >
                {m.name}
                {m.activeFrom && m.activeTo ? (
                  <span className="ltr-nums ms-1 text-xs font-normal opacity-80">
                    {m.activeFrom}–{m.activeTo}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('menu.searchPlaceholder')}
              aria-label={t('menu.searchPlaceholder')}
              className="ps-9"
            />
          </div>
          {offered.tags.length + offered.without.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              aria-expanded={filtersOpen}
              aria-controls={filtersOpen ? 'diet-filters' : undefined}
              onClick={() => setFiltersOpen((o) => !o)}
              data-testid="diet-filters-toggle"
            >
              <SlidersHorizontal aria-hidden />
              {t('qrMenu.filters')}
              {filterCount > 0 ? <span className="ltr-nums">({filterCount})</span> : null}
            </Button>
          ) : null}
        </div>
        {filtersOpen ? (
          <div id="diet-filters" role="group" aria-label={t('qrMenu.filters')} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
            {offered.tags.map((tag) => (
              <FilterChip
                key={tag}
                label={ITEM_TAG_LABELS[tag][locale]}
                pressed={active.tags.includes(tag)}
                onToggle={() => setChosenFilters((f) => ({ ...f, tags: toggled(f.tags, tag) }))}
              />
            ))}
            {offered.without.map((allergen) => (
              <FilterChip
                key={allergen}
                label={t('qrMenu.withoutAllergen', { allergen: ALLERGEN_LABELS[allergen][locale] })}
                pressed={active.without.includes(allergen)}
                onToggle={() => setChosenFilters((f) => ({ ...f, without: toggled(f.without, allergen) }))}
              />
            ))}
          </div>
        ) : null}
        {sections.length > 1 && !normalizedQuery ? (
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
            {sections.map((s) => (
              <a
                key={s.id}
                href={`#sec-${s.id}`}
                className="shrink-0 rounded-full border px-3 py-1 text-xs font-medium hover:bg-muted"
              >
                {itemName(s, locale)}
              </a>
            ))}
          </div>
        ) : null}
      </nav>

      <main id="main" className="space-y-8 px-4 pt-4">
        {active.without.length > 0 ? (
          <p className="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground" role="status">
            {t('qrMenu.allergenNotice')}
          </p>
        ) : null}
        {!menu || menu.sections.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">{t('menu.empty')}</p>
        ) : sections.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">
            {filterCount > 0 ? t('qrMenu.noFilterMatch') : t('menu.noMatch', { query })}
          </p>
        ) : (
          sections.map((section) => (
            <section key={section.id} id={`sec-${section.id}`} className="scroll-mt-40" aria-labelledby={`h-${section.id}`}>
              <h2 id={`h-${section.id}`} className="mb-3 text-lg font-bold">
                {itemName(section, locale)}
              </h2>
              <ul className="divide-y rounded-2xl border bg-card">
                {section.items.map((item) => {
                  const soldOut = !item.available;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelected({ item, menu: menu! });
                          trackItemView(venue.id, context.table?.id ?? null, item.id);
                        }}
                        className={cn(
                          'flex w-full items-start gap-3 p-4 text-start transition-colors hover:bg-muted/50',
                          soldOut && 'opacity-55',
                        )}
                        data-testid="menu-item"
                        aria-label={`${itemName(item, locale)}, ${money(fromPrice(item), locale)}${soldOut ? `, ${t('menu.soldOut')}` : ''}`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="font-semibold">{itemName(item, locale)}</p>
                          {itemDescription(item, locale) ? (
                            <p className="line-clamp-2 text-sm text-muted-foreground">{itemDescription(item, locale)}</p>
                          ) : null}
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="ltr-nums text-sm font-bold">
                              {item.variants.length > 0
                                ? t('menu.from', { price: money(fromPrice(item), locale) })
                                : money(item.priceMillimes, locale)}
                            </span>
                            {soldOut ? <Badge variant="neutral">{t('menu.soldOut')}</Badge> : null}
                            {item.tags.slice(0, 2).map((tag) => (
                              <Badge key={tag} variant="secondary">
                                {ITEM_TAG_LABELS[tag][locale]}
                              </Badge>
                            ))}
                          </div>
                        </div>
                        {item.photo ? (
                          <div className="relative size-20 shrink-0 overflow-hidden rounded-xl bg-muted">
                            <Image src={item.photo.thumb} alt="" fill sizes="80px" loading="lazy" className={cn('object-cover', soldOut && 'grayscale')} />
                          </div>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}

        <footer className="space-y-2 pb-6 pt-2 text-center text-xs text-muted-foreground">
          {venue.taxServiceNote ? <p>{venue.taxServiceNote}</p> : null}
          {updatedDays !== null ? (
            <p>{updatedDays === 0 ? t('ordering.qr.menuUpdatedToday') : t('ordering.qr.menuUpdated', { days: updatedDays })}</p>
          ) : null}
          {/* Full page loads: these pages may be in another language / direction than this menu. */}
          <p>
            <a href={`/v/${venue.slug}`} className="underline-offset-2 hover:underline">
              {t('ordering.qr.venuePage')}
            </a>
          </p>
          {context.showBranding ? (
            <p>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full page load on purpose, see above */}
              <a href="/" className="font-semibold underline-offset-2 hover:underline" data-testid="powered-by">
                {t('ordering.qr.poweredBy')}
              </a>
            </p>
          ) : null}
        </footer>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-2xl space-y-2 border-t bg-background/95 p-3 backdrop-blur">
        {context.table ? <ServiceButtons qrToken={qrToken} /> : null}
        {canOrder && cart.count > 0 ? (
          <Button
            type="button"
            size="xl"
            className="w-full justify-between bg-[var(--venue)] text-[var(--venue-fg)] hover:opacity-90"
            onClick={() => setCartOpen(true)}
            data-testid="view-cart"
          >
            <span className="flex items-center gap-2">
              <ShoppingBag aria-hidden />
              {t('menu.viewOrder', { count: cart.count })}
            </span>
            <span className="ltr-nums">{money(cart.totalMillimes, locale)}</span>
          </Button>
        ) : null}
      </div>

      <ItemSheet
        item={selected?.item ?? null}
        blockedReason={selected ? blockedReason(selected.item, selected.menu) : null}
        onClose={() => setSelected(null)}
        onAdd={(line) => {
          cart.add(line);
          setSelected(null);
        }}
      />
      {canOrder ? (
        <CartSheet
          open={cartOpen}
          onOpenChange={setCartOpen}
          qrToken={qrToken}
          venue={venue}
          context={context}
          menus={menus}
          user={user}
          clockOffsetMs={clockOffsetMs}
        />
      ) : null}
    </div>
  );
}
