'use client';

import {
  PHYSICAL_MENU_FONT_PAIRS,
  PHYSICAL_MENU_LANGUAGES,
  PHYSICAL_MENU_LOGO_PLACEMENTS,
  TILE_CHARS,
  priceToTiles,
  type Locale,
  type TileCounts,
} from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  FormField,
  Input,
  NativeSelect,
  Skeleton,
  Spinner,
  cn,
  toast,
} from '@ordery/ui';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, QrCode, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, isApiClientError } from '@/lib/api-client';
import { useErrorMessage } from '@/components/dashboard/hooks';
import type { QuoteResult } from '@/server/physical-menu/orders';
import type { TemplateDto } from '@/server/physical-menu/templates';
import { money } from './format';
import { Stepper } from './stepper';
import { Tile, TileStrip } from './tiles';

type Text = { fr: string; ar: string | null; en: string | null };

export interface WizardMenu {
  id: string;
  name: string;
  sections: {
    id: string;
    name: Text;
    items: { id: string; name: Text; prices: number[]; variants: string[] }[];
  }[];
}

export interface WizardInitial {
  orderId: string;
  templateId: string;
  size: string;
  customSizeMm: { width: number; height: number } | null;
  material: string;
  quantity: number;
  menuId: string | null;
  sectionsIncluded: string[];
  itemsIncluded: string[];
  language: string;
  priceFormat: string;
  headroom: boolean;
  colorTheme: string | null;
  logoPlacement: string;
  fontPair: string;
}

type WizardTemplate = TemplateDto & { fromMillimes: number };

interface Props {
  venueId: string;
  venueName: string;
  hasLogo: boolean;
  themeColor: string;
  tableCount: number;
  menus: WizardMenu[];
  templates: WizardTemplate[];
  discountPercent: number;
  spareKit: number;
  shortPossibleEverywhere: boolean;
  initial: WizardInitial | null;
}

const PALETTE = ['#B4532A', '#1F5F8B', '#4D6B2F', '#1F1A17', '#8A1C3B', '#0F766E'];

const pick = (text: Text, locale: Locale): string =>
  (locale === 'ar' ? text.ar : locale === 'en' ? text.en : null) || text.fr;

function useDebounced<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function defaultSize(template: WizardTemplate): string {
  return template.sizes.find((s) => s !== 'custom') ?? template.sizes[0] ?? 'A4';
}

export function OrderWizard(props: Props) {
  const { venueId, menus, templates, initial } = props;
  const t = useTranslations('physicalMenu');
  const tw = useTranslations('physicalMenu.wizard');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const errorMessage = useErrorMessage();

  const firstTemplate = templates.find((x) => x.id === initial?.templateId) ?? templates[0];
  const [step, setStep] = useState(initial ? 1 : 0);
  const [maxStep, setMaxStep] = useState(initial ? 4 : 0);
  const [templateId, setTemplateId] = useState(firstTemplate?.id ?? '');
  const template = templates.find((x) => x.id === templateId) ?? firstTemplate;
  const [size, setSize] = useState(initial?.size ?? (firstTemplate ? defaultSize(firstTemplate) : 'A4'));
  const [customW, setCustomW] = useState(initial?.customSizeMm?.width ?? 500);
  const [customH, setCustomH] = useState(initial?.customSizeMm?.height ?? 700);
  const [material, setMaterial] = useState(initial?.material ?? firstTemplate?.materials[0] ?? 'laminated_card');
  const [quantity, setQuantity] = useState(initial?.quantity ?? 1);
  const [menuId, setMenuId] = useState(
    menus.find((m) => m.id === initial?.menuId)?.id ?? menus[0]?.id ?? '',
  );
  const menu = menus.find((m) => m.id === menuId) ?? menus[0];
  const allItemIds = useMemo(() => menu?.sections.flatMap((s) => s.items.map((i) => i.id)) ?? [], [menu]);
  const [selected, setSelected] = useState<Set<string>>(() => {
    if (!initial || initial.menuId !== menuId) return new Set(allItemIds);
    if (initial.itemsIncluded.length > 0) return new Set(initial.itemsIncluded);
    if (initial.sectionsIncluded.length > 0) {
      const wanted = new Set(initial.sectionsIncluded);
      return new Set(menu?.sections.filter((s) => wanted.has(s.id)).flatMap((s) => s.items.map((i) => i.id)));
    }
    return new Set(allItemIds);
  });
  const [language, setLanguage] = useState(initial?.language ?? (locale === 'ar' ? 'fr_ar' : 'fr'));
  const [priceFormat, setPriceFormat] = useState(initial?.priceFormat ?? 'full');
  const [headroom, setHeadroom] = useState(initial?.headroom ?? true);
  const [colorTheme, setColorTheme] = useState(initial?.colorTheme ?? props.themeColor);
  const [logoPlacement, setLogoPlacement] = useState(initial?.logoPlacement ?? (props.hasLogo ? 'top_center' : 'none'));
  const [fontPair, setFontPair] = useState(initial?.fontPair ?? 'cairo_inter');
  const [submitting, setSubmitting] = useState(false);

  function chooseTemplate(next: WizardTemplate) {
    setTemplateId(next.id);
    if (!(next.sizes as string[]).includes(size)) setSize(defaultSize(next));
    if (!(next.materials as string[]).includes(material)) setMaterial(next.materials[0] ?? material);
    if (next.layout.qr === 'per_table' && props.tableCount > 0) setQuantity(Math.min(props.tableCount, 200));
  }

  function chooseMenu(id: string) {
    setMenuId(id);
    const m = menus.find((x) => x.id === id);
    setSelected(new Set(m?.sections.flatMap((s) => s.items.map((i) => i.id)) ?? []));
  }

  // Body sent to the API: empty lists mean "everything" (items added later are included at proof time).
  const body = useMemo(() => {
    const sections = menu?.sections ?? [];
    const allSelected = allItemIds.length > 0 && allItemIds.every((id) => selected.has(id));
    const sectionsWithSelection = sections.filter((s) => s.items.some((i) => selected.has(i.id)));
    const wholeSections = sectionsWithSelection.every((s) => s.items.every((i) => selected.has(i.id)));
    return {
      venueId,
      templateId,
      size,
      customSizeMm: size === 'custom' ? { width: customW, height: customH } : null,
      material,
      quantity,
      menuId,
      sectionsIncluded: allSelected ? [] : sectionsWithSelection.map((s) => s.id),
      itemsIncluded: allSelected || wholeSections ? [] : [...selected].filter((id) => allItemIds.includes(id)),
      language,
      priceFormat,
      headroom,
      colorTheme,
      logoPlacement,
      fontPair,
    };
  }, [venueId, templateId, size, customW, customH, material, quantity, menuId, menu, allItemIds, selected, language, priceFormat, headroom, colorTheme, logoPlacement, fontPair]);
  const debouncedBody = useDebounced(body);
  const nothingSelected = selected.size === 0;

  const quote = useQuery({
    queryKey: ['physical-menu', 'quote', debouncedBody],
    queryFn: () => api.post<QuoteResult>('/biz/physical-menu/quote', debouncedBody),
    enabled: !nothingSelected && !!templateId,
    placeholderData: (previous) => previous,
    retry: false,
  });
  const q = quote.data;
  const quoteError = quote.error;
  const shortRefused = isApiClientError(quoteError) && quoteError.code === 'SHORT_FORMAT_PRECISION';
  useEffect(() => {
    if (shortRefused) setPriceFormat('full');
  }, [shortRefused]);

  const stepValid = [
    !!template,
    !nothingSelected && !!q && q.fits && !quote.isError,
    true,
    quantity >= 1 && !!q && !quote.isError && (size !== 'custom' || (customW >= 50 && customH >= 50)),
    !!q && q.fits,
  ];

  function go(next: number) {
    setStep(next);
    setMaxStep((m) => Math.max(m, next));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function generate() {
    setSubmitting(true);
    try {
      const order = initial
        ? await api.put<{ id: string }>(`/biz/physical-menu/${initial.orderId}`, body)
        : await api.post<{ id: string }>('/biz/physical-menu', body);
      await api.post(`/biz/physical-menu/${order.id}/proof`);
      toast.success(tw('proofGenerated'));
      router.push(`/dashboard/physical-menu/${order.id}`);
      router.refresh();
    } catch (error) {
      toast.error(errorMessage(error));
      setSubmitting(false);
    }
  }

  if (!template) return null;

  return (
    <div className="space-y-6">
      <Stepper current={step} onSelect={go} maxReachable={maxStep} />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          {step === 0 ? (
            <TemplateStep templates={templates} templateId={templateId} color={colorTheme} onChoose={chooseTemplate} />
          ) : null}
          {step === 1 ? (
            <ContentStep
              menus={menus}
              menu={menu}
              onMenu={chooseMenu}
              selected={selected}
              setSelected={setSelected}
              language={language}
              setLanguage={setLanguage}
              priceFormat={priceFormat}
              setPriceFormat={setPriceFormat}
              headroom={headroom}
              setHeadroom={setHeadroom}
              shortPossible={q ? q.shortFormatPossible : props.shortPossibleEverywhere}
              shortRefused={shortRefused}
            />
          ) : null}
          {step === 2 ? (
            <StyleStep
              body={debouncedBody}
              colorTheme={colorTheme}
              setColorTheme={setColorTheme}
              venueColor={props.themeColor}
              logoPlacement={logoPlacement}
              setLogoPlacement={setLogoPlacement}
              hasLogo={props.hasLogo}
              fontPair={fontPair}
              setFontPair={setFontPair}
            />
          ) : null}
          {step === 3 ? (
            <MaterialStep
              template={template}
              size={size}
              setSize={setSize}
              customW={customW}
              customH={customH}
              setCustomW={setCustomW}
              setCustomH={setCustomH}
              material={material}
              setMaterial={setMaterial}
              quantity={quantity}
              setQuantity={setQuantity}
              tableCount={props.tableCount}
            />
          ) : null}
          {step === 4 ? <KitStep quote={q} menu={menu} selected={selected} priceFormat={priceFormat} spareKit={props.spareKit} /> : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <Button variant="ghost" onClick={() => (step === 0 ? router.push('/dashboard/physical-menu') : go(step - 1))}>
              <ArrowLeft aria-hidden className="rtl-flip" />
              {tw('back')}
            </Button>
            {step < 4 ? (
              <Button onClick={() => go(step + 1)} disabled={!stepValid[step] || (step > 0 && quote.isFetching && !q)}>
                {tw('next')}
                <ArrowRight aria-hidden className="rtl-flip" />
              </Button>
            ) : (
              <Button size="lg" onClick={() => void generate()} loading={submitting} disabled={!stepValid[4] || submitting}>
                {submitting ? tw('generating') : tw('generateAndContinue')}
              </Button>
            )}
          </div>
        </div>
        <aside className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:self-start">
          <SummaryCard
            template={template}
            quote={q}
            loading={quote.isFetching}
            error={quote.isError && !shortRefused ? errorMessage(quoteError) : null}
            nothingSelected={nothingSelected}
            discountPercent={props.discountPercent}
            size={size === 'custom' ? `${customW}×${customH} mm` : size}
            materialLabel={t(`materials.${material}` as 'materials.pvc_forex')}
            quantity={quantity}
          />
        </aside>
      </div>
    </div>
  );
}

// ── Step 1: template ─────────────────────────────────────────────────────────
function TemplateStep({
  templates,
  templateId,
  color,
  onChoose,
}: {
  templates: WizardTemplate[];
  templateId: string;
  color: string;
  onChoose: (t: WizardTemplate) => void;
}) {
  const t = useTranslations('physicalMenu');
  const tw = useTranslations('physicalMenu.wizard');
  const locale = useLocale() as Locale;
  return (
    <section aria-labelledby="pm-template" className="space-y-3">
      <h2 id="pm-template" className="text-lg font-bold">
        {tw('chooseTemplate')}
      </h2>
      <div role="radiogroup" aria-labelledby="pm-template" className="grid gap-4 sm:grid-cols-2">
        {templates.map((tpl) => {
          const active = tpl.id === templateId;
          return (
            <button
              key={tpl.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChoose(tpl)}
              className={cn(
                'flex flex-col gap-3 rounded-xl border-2 bg-card p-3 text-start transition hover:border-primary/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring',
                active ? 'border-primary shadow-md' : 'border-border',
              )}
            >
              {/* Generated vector preview of the real layout, in the venue colour. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`${tpl.previewUrl}?color=${encodeURIComponent(color)}`}
                alt=""
                className="mx-auto h-44 w-auto rounded-md bg-muted object-contain p-2"
                loading="lazy"
              />
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex items-center gap-2 font-bold">
                  {tpl.name}
                  {active ? <CheckCircle2 aria-hidden className="size-4 text-primary" /> : null}
                </span>
                <Badge variant="outline" className="w-fit">
                  {t(`formats.${tpl.format}` as 'formats.wall_board')}
                </Badge>
                <span className="text-sm text-muted-foreground">{tw('capacity', { count: tpl.layout.capacity })}</span>
                <span className="ltr-nums text-sm text-muted-foreground">
                  {tw('sizes', { sizes: tpl.sizes.map((s) => (s === 'custom' ? tw('customSize') : s)).join(' · ') })}
                </span>
                <span className="flex items-center gap-1 text-sm text-muted-foreground">
                  <QrCode aria-hidden className="size-4" />
                  {tw(`qr.${tpl.layout.qr}` as 'qr.venue')}
                </span>
                <span className="ltr-nums text-sm text-muted-foreground">
                  {tw('tileSize', { w: tpl.layout.tileMm.width, h: tpl.layout.tileMm.height })}
                </span>
                <span className="ltr-nums mt-auto font-semibold">{tw('fromPrice', { price: money(tpl.fromMillimes, locale) })}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ── Step 2: content ──────────────────────────────────────────────────────────
function ContentStep(props: {
  menus: WizardMenu[];
  menu: WizardMenu | undefined;
  onMenu: (id: string) => void;
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
  language: string;
  setLanguage: (v: string) => void;
  priceFormat: string;
  setPriceFormat: (v: string) => void;
  headroom: boolean;
  setHeadroom: (v: boolean) => void;
  shortPossible: boolean;
  shortRefused: boolean;
}) {
  const t = useTranslations('physicalMenu');
  const tw = useTranslations('physicalMenu.wizard');
  const locale = useLocale() as Locale;
  const { menu, selected, setSelected } = props;
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setSelected(next);
  };
  const allIds = menu?.sections.flatMap((s) => s.items.map((i) => i.id)) ?? [];
  return (
    <div className="space-y-6">
      <section aria-labelledby="pm-content" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="pm-content" className="text-lg font-bold">
            {t('sectionsIncluded')}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {props.menus.length > 1 ? (
              <FormField label={tw('menu')} className="min-w-40">
                <NativeSelect value={menu?.id} onChange={(e) => props.onMenu(e.target.value)}>
                  {props.menus.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => toggle(allIds, true)}>
              {tw('selectAll')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => toggle(allIds, false)}>
              {tw('selectNone')}
            </Button>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          {tw('itemsSelected', { count: selected.size })} · {tw('variantsNote')}
        </p>
        <div className="space-y-3">
          {menu?.sections.map((section) => {
            const ids = section.items.map((i) => i.id);
            const count = ids.filter((id) => selected.has(id)).length;
            const state = count === 0 ? false : count === ids.length ? true : 'indeterminate';
            return (
              <fieldset key={section.id} className="rounded-xl border bg-card p-3">
                <legend className="sr-only">{pick(section.name, locale)}</legend>
                <label className="flex cursor-pointer items-center gap-3 font-semibold">
                  <Checkbox checked={state} onCheckedChange={(v) => toggle(ids, v === true)} aria-label={pick(section.name, locale)} />
                  {pick(section.name, locale)}
                  <span className="ltr-nums text-sm font-normal text-muted-foreground">
                    {count}/{ids.length}
                  </span>
                </label>
                <ul className="mt-2 grid gap-1 ps-7 sm:grid-cols-2">
                  {section.items.map((item) => (
                    <li key={item.id}>
                      <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <Checkbox
                          checked={selected.has(item.id)}
                          onCheckedChange={(v) => toggle([item.id], v === true)}
                          aria-label={pick(item.name, locale)}
                        />
                        <span className="truncate">{pick(item.name, locale)}</span>
                        {item.variants.length > 0 ? (
                          <Badge variant="neutral" className="ltr-nums">
                            ×{item.variants.length}
                          </Badge>
                        ) : null}
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            );
          })}
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t('language')}</legend>
          {PHYSICAL_MENU_LANGUAGES.map((lang) => (
            <label key={lang} className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="radio"
                name="pm-language"
                value={lang}
                checked={props.language === lang}
                onChange={() => props.setLanguage(lang)}
                className="size-4 accent-[hsl(var(--primary))]"
              />
              {t(`languages.${lang}`)}
            </label>
          ))}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t('priceFormat')}</legend>
          {(['full', 'short'] as const).map((format) => {
            const disabled = format === 'short' && !props.shortPossible;
            return (
              <label key={format} className={cn('flex items-center gap-2 text-sm', disabled ? 'opacity-60' : 'cursor-pointer')}>
                <input
                  type="radio"
                  name="pm-format"
                  value={format}
                  checked={props.priceFormat === format}
                  disabled={disabled}
                  onChange={() => props.setPriceFormat(format)}
                  className="size-4 accent-[hsl(var(--primary))]"
                />
                {format === 'full' ? t('formatFull') : t('formatShort')}
              </label>
            );
          })}
          {!props.shortPossible || props.shortRefused ? (
            <p className="text-xs text-muted-foreground">{t('shortNotPossible')}</p>
          ) : null}
          <label className="flex cursor-pointer items-start gap-2 pt-2 text-sm">
            <Checkbox checked={props.headroom} onCheckedChange={(v) => props.setHeadroom(v === true)} className="mt-0.5" />
            <span>
              {t('headroom')}
              <span className="block text-xs text-muted-foreground">{tw('headroomHint')}</span>
            </span>
          </label>
        </fieldset>
      </section>
    </div>
  );
}

// ── Step 3: style + live PDF preview ─────────────────────────────────────────
function StyleStep(props: {
  body: Record<string, unknown>;
  colorTheme: string;
  setColorTheme: (v: string) => void;
  venueColor: string;
  logoPlacement: string;
  setLogoPlacement: (v: string) => void;
  hasLogo: boolean;
  fontPair: string;
  setFontPair: (v: string) => void;
}) {
  const t = useTranslations('physicalMenu');
  const tw = useTranslations('physicalMenu.wizard');
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [nonce, setNonce] = useState(0);
  const current = useRef<string | null>(null);
  const bodyKey = JSON.stringify(props.body);

  useEffect(() => {
    const controller = new AbortController();
    setState('loading');
    fetch('/api/v1/biz/physical-menu/preview.pdf', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: bodyKey,
      signal: controller.signal,
      credentials: 'same-origin',
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const blob = await res.blob();
        const next = URL.createObjectURL(blob);
        if (current.current) URL.revokeObjectURL(current.current);
        current.current = next;
        setUrl(next);
        setState('ready');
      })
      .catch((err: unknown) => {
        if ((err as { name?: string }).name !== 'AbortError') setState('error');
      });
    return () => controller.abort();
  }, [bodyKey, nonce]);

  useEffect(
    () => () => {
      if (current.current) URL.revokeObjectURL(current.current);
    },
    [],
  );

  return (
    <div className="grid gap-6 xl:grid-cols-[280px_1fr]">
      <div className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t('colorTheme')}</legend>
          <div className="flex flex-wrap items-center gap-2">
            {[props.venueColor, ...PALETTE.filter((c) => c.toLowerCase() !== props.venueColor.toLowerCase())].map((c, i) => (
              <button
                key={c}
                type="button"
                onClick={() => props.setColorTheme(c)}
                aria-label={i === 0 ? tw('themeFromVenue') : c}
                aria-pressed={props.colorTheme.toLowerCase() === c.toLowerCase()}
                className={cn(
                  'tap-target size-9 rounded-full border-2 shadow-sm',
                  props.colorTheme.toLowerCase() === c.toLowerCase() ? 'border-foreground ring-2 ring-ring ring-offset-2' : 'border-background',
                )}
                style={{ backgroundColor: c }}
              />
            ))}
            <label className="flex items-center gap-2 text-sm">
              <span className="sr-only">{tw('customColor')}</span>
              <input
                type="color"
                value={props.colorTheme}
                onChange={(e) => props.setColorTheme(e.target.value.toUpperCase())}
                className="h-9 w-12 cursor-pointer rounded border"
              />
            </label>
          </div>
        </fieldset>
        <FormField label={t('logoPlacement')} hint={props.hasLogo ? undefined : tw('noLogo')}>
          <NativeSelect value={props.logoPlacement} onChange={(e) => props.setLogoPlacement(e.target.value)}>
            {PHYSICAL_MENU_LOGO_PLACEMENTS.map((p) => (
              <option key={p} value={p}>
                {t(`logoPlacements.${p}`)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t('fontPair')}</legend>
          {PHYSICAL_MENU_FONT_PAIRS.map((pair) => (
            <label key={pair} className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="radio"
                name="pm-font"
                checked={props.fontPair === pair}
                onChange={() => props.setFontPair(pair)}
                className="size-4 accent-[hsl(var(--primary))]"
              />
              {tw(`fontPairs.${pair}`)}
            </label>
          ))}
        </fieldset>
        <p className="text-xs text-muted-foreground">{tw('styleTip')}</p>
      </div>
      <section aria-labelledby="pm-preview" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 id="pm-preview" className="font-bold">
            {tw('livePreview')}
          </h2>
          <Button variant="ghost" size="sm" onClick={() => setNonce((n) => n + 1)}>
            <RefreshCw aria-hidden />
            {tw('refreshPreview')}
          </Button>
        </div>
        <div className="relative h-[70vh] min-h-96 overflow-hidden rounded-xl border bg-muted">
          {url ? <iframe title={tw('livePreview')} src={`${url}#toolbar=0&view=FitH`} className="size-full" /> : null}
          {state === 'loading' ? (
            <div className="absolute inset-0 flex items-center justify-center gap-2 bg-background/60 text-sm" role="status">
              <Spinner /> {tw('previewLoading')}
            </div>
          ) : null}
          {state === 'error' ? (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-destructive" role="alert">
              {tw('previewError')}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

// ── Step 4: material, size, quantity ─────────────────────────────────────────
function MaterialStep(props: {
  template: WizardTemplate;
  size: string;
  setSize: (v: string) => void;
  customW: number;
  customH: number;
  setCustomW: (v: number) => void;
  setCustomH: (v: number) => void;
  material: string;
  setMaterial: (v: string) => void;
  quantity: number;
  setQuantity: (v: number) => void;
  tableCount: number;
}) {
  const t = useTranslations('physicalMenu');
  const tw = useTranslations('physicalMenu.wizard');
  const perTable = props.template.layout.qr === 'per_table';
  return (
    <div className="space-y-5">
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">{t('size')}</legend>
        <div className="flex flex-wrap gap-2">
          {props.template.sizes.map((s) => (
            <Button
              key={s}
              type="button"
              variant={props.size === s ? 'primary' : 'outline'}
              aria-pressed={props.size === s}
              onClick={() => props.setSize(s)}
              className="ltr-nums"
            >
              {s === 'custom' ? tw('customSize') : s}
            </Button>
          ))}
        </div>
        {props.size === 'custom' ? (
          <div className="grid max-w-sm grid-cols-2 gap-3 pt-2">
            <FormField label={tw('widthMm')}>
              <Input type="number" min={50} max={2000} value={props.customW} onChange={(e) => props.setCustomW(Number(e.target.value))} />
            </FormField>
            <FormField label={tw('heightMm')}>
              <Input type="number" min={50} max={3000} value={props.customH} onChange={(e) => props.setCustomH(Number(e.target.value))} />
            </FormField>
          </div>
        ) : null}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">{t('material')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {props.template.materials.map((m) => (
            <label
              key={m}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3',
                props.material === m ? 'border-primary bg-primary/5' : 'border-border',
              )}
            >
              <input
                type="radio"
                name="pm-material"
                checked={props.material === m}
                onChange={() => props.setMaterial(m)}
                className="mt-1 size-4 accent-[hsl(var(--primary))]"
              />
              <span>
                <span className="font-semibold">{t(`materials.${m}` as 'materials.pvc_forex')}</span>
                <span className="block text-xs text-muted-foreground">{tw(`materialHints.${m}` as 'materialHints.pvc_forex')}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <FormField
        label={t('quantity')}
        hint={perTable ? tw('perTableHint', { count: props.tableCount }) : undefined}
        className="max-w-xs"
      >
        <Input
          type="number"
          min={1}
          max={200}
          value={props.quantity}
          onChange={(e) => props.setQuantity(Math.max(1, Math.min(200, Math.floor(Number(e.target.value) || 1))))}
        />
      </FormField>
    </div>
  );
}

// ── Step 5: digit kit ────────────────────────────────────────────────────────
function KitStep({
  quote,
  menu,
  selected,
  priceFormat,
  spareKit,
}: {
  quote: QuoteResult | undefined;
  menu: WizardMenu | undefined;
  selected: Set<string>;
  priceFormat: string;
  spareKit: number;
}) {
  const t = useTranslations('physicalMenu');
  const tw = useTranslations('physicalMenu.wizard');
  const ts = useTranslations('swapGuide');
  const locale = useLocale() as Locale;
  if (!quote) return <Skeleton className="h-64 w-full" />;
  const kit = quote.digitKit;
  const top = [...TILE_CHARS]
    .filter((c) => kit.needed[c] > 0)
    .sort((a, b) => kit.needed[b] - kit.needed[a])
    .slice(0, 3);
  const samples = (menu?.sections ?? [])
    .flatMap((s) => s.items)
    .filter((i) => selected.has(i.id))
    .slice(0, 3)
    .map((i) => ({ name: pick(i.name, locale), price: i.prices[0] ?? 0 }));
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('kitTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground">{tw('kitIntro')}</p>
          <ul className="space-y-1 font-semibold">
            {top.map((c) => (
              <li key={c} className="flex items-center gap-2">
                <Tile value={c} className="h-7 w-5 text-sm" />
                {t('kitNeed', { count: kit.needed[c], digit: c === '_' ? t('kitBlank') : c })}
              </li>
            ))}
          </ul>
          <p className="text-sm">
            {t('kitSpares', { count: spareKit })} · {t('kitTotal', { count: kit.totalTiles })}
            {quote.copies > 1 ? ` · ${tw('kitCopies', { count: quote.copies })}` : ''}
          </p>
          <KitTable needed={kit.needed} spares={kit.spares} total={kit.total} />
        </CardContent>
      </Card>
      {samples.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{tw('slotPreview')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {samples.map((s) => (
              <div key={s.name} className="flex flex-wrap items-center justify-between gap-3 border-b pb-2 last:border-0">
                <span className="font-medium">{s.name}</span>
                <TileStrip
                  tiles={priceToTiles(s.price, priceFormat === 'short' ? 'short' : 'full', quote.slotWidth)}
                  size="sm"
                  blankLabel={ts('blank')}
                />
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

export function KitTable({ needed, spares, total }: { needed: TileCounts; spares: TileCounts; total: TileCounts }) {
  const tw = useTranslations('physicalMenu.wizard');
  const t = useTranslations('physicalMenu');
  const rows = TILE_CHARS.filter((c) => total[c] > 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-96 text-sm">
        <caption className="sr-only">{t('kitTitle')}</caption>
        <thead>
          <tr className="text-muted-foreground">
            <th scope="row" className="py-1 text-start font-medium">
              {tw('kitTile')}
            </th>
            {rows.map((c) => (
              <th key={c} scope="col" className="px-1 py-1">
                <Tile value={c} className="h-7 w-5 text-sm" />
                <span className="sr-only">{c === '_' ? t('kitBlank') : c}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="ltr-nums text-center">
          {(
            [
              ['kitNeeded', needed],
              ['kitSpare', spares],
              ['kitTotalCol', total],
            ] as const
          ).map(([label, counts]) => (
            <tr key={label} className={cn('border-t', label === 'kitTotalCol' && 'font-bold')}>
              <th scope="row" className="py-1 text-start font-medium">
                {tw(label)}
              </th>
              {rows.map((c) => (
                <td key={c} className="px-1 py-1">
                  {counts[c]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Sidebar summary with live server quote ───────────────────────────────────
function SummaryCard(props: {
  template: WizardTemplate;
  quote: QuoteResult | undefined;
  loading: boolean;
  error: string | null;
  nothingSelected: boolean;
  discountPercent: number;
  size: string;
  materialLabel: string;
  quantity: number;
}) {
  const t = useTranslations('physicalMenu');
  const tw = useTranslations('physicalMenu.wizard');
  const locale = useLocale() as Locale;
  const q = props.quote;
  return (
    <Card aria-live="polite">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center justify-between gap-2 text-base">
          {props.template.name}
          {props.loading ? <Spinner className="size-4" /> : null}
        </CardTitle>
        <p className="ltr-nums text-sm text-muted-foreground">
          {props.size} · {props.materialLabel} · × {props.quantity}
        </p>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {props.nothingSelected ? (
          <p className="text-destructive">{tw('selectSomething')}</p>
        ) : props.error ? (
          <p className="text-destructive" role="alert">
            {props.error}
          </p>
        ) : !q ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <>
            <p
              className={cn(
                'flex items-center gap-2 rounded-lg p-2 font-semibold',
                q.fits ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive',
              )}
            >
              {q.fits ? <CheckCircle2 aria-hidden className="size-4" /> : <AlertTriangle aria-hidden className="size-4" />}
              <span className="ltr-nums">
                {q.fits ? t('fits', { count: q.itemCount, capacity: q.capacity }) : t('tooMany', { count: q.itemCount, capacity: q.capacity })}
              </span>
            </p>
            {!q.fits ? <p className="text-xs text-muted-foreground">{tw('fitsHint')}</p> : null}
            <dl className="ltr-nums space-y-1">
              <Row label={tw('unitPrice')} value={money(q.price.unitMillimes, locale)} />
              <Row label={tw('print')} value={money(q.price.printMillimes, locale)} />
              <Row label={tw('tiles', { count: q.digitKit.totalTiles })} value={money(q.price.tilesMillimes, locale)} />
              {q.price.discountMillimes > 0 ? (
                <Row
                  label={`${t('discount')} (${props.discountPercent}%)`}
                  value={`− ${money(q.price.discountMillimes, locale)}`}
                  className="text-success"
                />
              ) : null}
              <Row label={t('shipping')} value={money(q.price.shippingMillimes, locale)} />
              <Row label={tw('total')} value={money(q.price.totalMillimes, locale)} className="border-t pt-2 text-base font-extrabold" />
            </dl>
            <p className="text-xs text-muted-foreground">{tw('priceNote')}</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn('flex items-center justify-between gap-2', className)}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
