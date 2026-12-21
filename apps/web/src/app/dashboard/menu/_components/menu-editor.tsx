'use client';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ITEM_TAG_LABELS, formatTND, labelOf, type Locale } from '@ordery/shared';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  Input,
  MoneyInput,
  Skeleton,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from '@ordery/ui';
import {
  AlertTriangle,
  Calculator,
  Camera,
  Check,
  Clock,
  FileSpreadsheet,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/dashboard/confirm-dialog';
import { dashKeys, useAiStatus, useDashMutation, useErrorMessage } from '@/components/dashboard/hooks';
import { MenuImport } from '@/components/dashboard/menu-import';
import type {
  BulkPriceResult,
  ItemDto,
  MenuDto,
  MenuTreeDto,
  PhysicalSyncDto,
  SectionDto,
} from '@/components/dashboard/types';
import { api } from '@/lib/api-client';
import { BulkPriceDialog } from './bulk-price-dialog';
import { ItemSheet } from './item-sheet';
import { MenuDialog } from './menu-dialog';
import { TranslationsTab } from './translations-tab';
import { applyLayout, layoutOf, patchItem, sectionOfItem, type ItemLayout } from './tree';

export interface MenuEditorPermissions {
  write: boolean;
  bulk: boolean;
  import: boolean;
  translate: boolean;
  settings: boolean;
  swapGuide: boolean;
}

export interface MenuEditorProps {
  venueId: string;
  permissions: MenuEditorPermissions;
  resetAtMidnight: boolean;
  inAdmin?: boolean;
}

type SheetState = { item: ItemDto | null; sectionId: string } | null;

export function MenuEditor({ inAdmin, venueId, permissions, resetAtMidnight: initialReset }: MenuEditorProps) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const locale = useLocale() as Locale;
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  const ai = useAiStatus();
  const key = dashKeys.menus(venueId);
  const tree = useQuery({ queryKey: key, queryFn: () => api.get<MenuTreeDto>(`/biz/venues/${venueId}/menus`) });
  const physical = useQuery({
    queryKey: dashKeys.physicalSync(venueId),
    queryFn: () => api.get<PhysicalSyncDto>(`/biz/venues/${venueId}/physical-sync`),
    enabled: permissions.swapGuide,
  });

  const [menuId, setMenuId] = useState<string | null>(null);
  const [view, setView] = useState<'content' | 'translations'>('content');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [importMode, setImportMode] = useState<'csv' | 'photo' | null>(null);
  const [menuDialog, setMenuDialog] = useState<{ menu: MenuDto | null } | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'menu' | 'section'; id: string; name: string } | null>(null);
  const [resetAtMidnight, setResetAtMidnight] = useState(initialReset);

  const menus = useMemo(() => tree.data?.menus ?? [], [tree.data]);
  const menu = menus.find((m) => m.id === menuId) ?? menus.find((m) => m.isDefault) ?? menus[0];
  const soldOut = useMemo(
    () => menus.reduce((n, m) => n + m.sections.reduce((k, s) => k + s.items.filter((i) => !i.available).length, 0), 0),
    [menus],
  );

  const refreshPhysical = async (notify: boolean) => {
    if (!permissions.swapGuide) return;
    const before = physical.data?.pricesOutOfSync ?? 0;
    const result = await physical.refetch();
    const after = result.data?.pricesOutOfSync ?? 0;
    if (notify && after > before) {
      toast({ title: t('menuEditor.physicalImpact', { count: after }), description: t('menuUi.physicalToastHint') });
    }
  };

  const setPrice = useDashMutation({
    mutationFn: ({ id, price }: { id: string; price: number }) => api.patch<ItemDto>(`/biz/items/${id}/price`, { priceMillimes: price }),
    onMutate: ({ id, price }) => {
      const previous = queryClient.getQueryData<MenuTreeDto>(key);
      if (previous) queryClient.setQueryData(key, patchItem(previous, id, (i) => ({ ...i, priceMillimes: price })));
      return previous;
    },
    onError: (_e, _v, previous) => {
      if (previous) queryClient.setQueryData(key, previous);
    },
    onSuccess: () => void refreshPhysical(true),
    invalidate: [key],
  });

  const setAvailable = useDashMutation({
    mutationFn: ({ id, available }: { id: string; available: boolean }) =>
      api.patch<ItemDto>(`/biz/items/${id}/availability`, { available }),
    onMutate: ({ id, available }) => {
      const previous = queryClient.getQueryData<MenuTreeDto>(key);
      if (previous) queryClient.setQueryData(key, patchItem(previous, id, (i) => ({ ...i, available })));
      return previous;
    },
    onError: (_e, _v, previous) => {
      if (previous) queryClient.setQueryData(key, previous);
    },
    invalidate: [key],
  });

  const resetAll = useDashMutation({
    mutationFn: () => api.post<{ updated: number }>(`/biz/venues/${venueId}/availability/reset`),
    success: (r) => t('menuUi.backInStock', { count: r.updated }),
    invalidate: [key],
  });

  const toggleMidnight = useDashMutation({
    mutationFn: (on: boolean) => api.patch(`/biz/venues/${venueId}/settings`, { resetAvailabilityAtMidnight: on }),
    onMutate: (on) => setResetAtMidnight(on),
    onError: (_e, on) => setResetAtMidnight(!on),
    success: tc('saved'),
    invalidate: [dashKeys.venue(venueId)],
  });

  const removeEntity = useDashMutation({
    mutationFn: (c: { kind: 'menu' | 'section'; id: string }) =>
      api.delete(c.kind === 'menu' ? `/biz/menus/${c.id}` : `/biz/sections/${c.id}`),
    onSuccess: (_d, c) => {
      if (c.kind === 'menu') setMenuId(null);
      setConfirm(null);
    },
    invalidate: [key, dashKeys.physicalSync(venueId)],
  });

  if (tree.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (tree.isError || !tree.data) {
    return <ErrorState title={t('ui.loadError')} description={errorMessage(tree.error)} action={<Button onClick={() => void tree.refetch()}>{tc('retry')}</Button>} />;
  }

  const usage = tree.data.usage;
  const itemsLimitReached = usage.items.limit !== null && usage.items.count >= usage.items.limit;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label={t('menuUi.searchItems')}
            placeholder={t('menuUi.searchItems')}
            className="ps-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {permissions.bulk && menu ? (
          <Button variant="outline" onClick={() => setBulkOpen(true)}>
            <Calculator aria-hidden="true" />
            {selected.length > 0 ? t('menuUi.bulkSelected', { count: selected.length }) : t('menuEditor.bulkTitle')}
          </Button>
        ) : null}
        {permissions.import ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <FileSpreadsheet aria-hidden="true" />
                {tc('import')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setImportMode('csv')}>
                <FileSpreadsheet aria-hidden="true" />
                {t('onboarding.menuCsv')}
              </DropdownMenuItem>
              {ai.data?.photoImport ? (
                <DropdownMenuItem onSelect={() => setImportMode('photo')}>
                  <Camera aria-hidden="true" />
                  {t('onboarding.menuPhoto')}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      {/* Status strip: usage, availability, physical menu sync */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        {tree.data.updatedAt ? (
          <span className="text-muted-foreground">
            {t('menuUi.lastUpdated', {
              date: new Date(tree.data.updatedAt).toLocaleString(locale === 'ar' ? 'ar-TN' : `${locale}-TN`, {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'Africa/Tunis',
              }),
            })}
          </span>
        ) : null}
        <span className="text-muted-foreground">
          {t('menuUi.itemsUsage', {
            count: usage.items.count,
            limit: usage.items.limit === null ? t('ui.unlimited') : String(usage.items.limit),
          })}
        </span>
        {soldOut > 0 ? (
          <span className="flex items-center gap-2">
            <Badge variant="warning">{t('menuUi.soldOutCount', { count: soldOut })}</Badge>
            <Button size="sm" variant="ghost" loading={resetAll.isPending} onClick={() => resetAll.mutate(undefined)}>
              <RotateCcw aria-hidden="true" />
              {t('menuUi.resetAvailability')}
            </Button>
          </span>
        ) : null}
        {permissions.settings ? (
          <label className="ms-auto flex min-h-10 items-center gap-2">
            <Switch checked={resetAtMidnight} onCheckedChange={(v) => toggleMidnight.mutate(v)} />
            {t('menuEditor.resetAtMidnight')}
          </label>
        ) : null}
      </div>

      {itemsLimitReached ? (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-warning bg-warning/10 p-3 text-sm font-semibold">
          {t('menuEditor.limitReached', { limit: usage.items.limit ?? 0 })}
          <Link href={inAdmin ? '#premium' : '/dashboard/billing'} className="underline">
            {t('ui.upgrade')}
          </Link>
        </p>
      ) : null}

      {!inAdmin && physical.data && physical.data.menusOutOfSync > 0 ? (
        <Link
          href={physical.data.firstOrderId ? `/dashboard/physical-menu/${physical.data.firstOrderId}/swap-guide` : '/dashboard/physical-menu'}
          className="flex items-center gap-3 rounded-xl border border-warning bg-warning/10 p-3 text-sm font-semibold hover:bg-warning/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
          <span className="flex-1">
            {physical.data.layoutChanged
              ? t('menuUi.physicalLayoutChanged')
              : t('menuEditor.physicalImpact', { count: physical.data.pricesOutOfSync })}
          </span>
          <span className="underline">{t('menuUi.openSwapGuide')}</span>
        </Link>
      ) : null}

      {menus.length === 0 || !menu ? (
        <EmptyState icon={<UtensilsCrossed aria-hidden="true" />} title={t('menuEditor.emptyTitle')} description={t('menuEditor.emptyBody')} />
      ) : (
        <Tabs value={menu.id} onValueChange={(v) => setMenuId(v)} className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <TabsList className="h-auto flex-wrap">
              {menus.map((m) => (
                <TabsTrigger key={m.id} value={m.id} className="gap-1.5">
                  {m.name}
                  {m.activeFrom && m.activeTo ? (
                    <span className="ltr-nums text-xs text-muted-foreground">
                      {m.activeFrom}–{m.activeTo}
                    </span>
                  ) : null}
                  {m.activeNow && m.activeFrom ? <span className="size-2 rounded-full bg-success" aria-label={t('menuUi.activeNow')} /> : null}
                </TabsTrigger>
              ))}
            </TabsList>
            {permissions.write ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => setMenuDialog({ menu: null })}>
                  <Plus aria-hidden="true" />
                  {t('menuEditor.addMenu')}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={t('menuUi.menuActions', { name: menu.name })}>
                      <MoreHorizontal aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setMenuDialog({ menu })}>
                      <Pencil aria-hidden="true" />
                      {t('menuUi.editMenu')}
                    </DropdownMenuItem>
                    {menus.length > 1 ? (
                      <DropdownMenuItem className="text-destructive" onSelect={() => setConfirm({ kind: 'menu', id: menu.id, name: menu.name })}>
                        <Trash2 aria-hidden="true" />
                        {t('menuUi.deleteMenu')}
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : null}
          </div>
          {menu.activeFrom && menu.activeTo ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Clock className="size-4" aria-hidden="true" />
              {t('menuUi.servedBetween', { from: menu.activeFrom, to: menu.activeTo })}
              {menu.isDefault ? <Badge variant="secondary">{t('menuEditor.defaultMenu')}</Badge> : null}
            </p>
          ) : menu.isDefault ? (
            <Badge variant="secondary">{t('menuEditor.defaultMenu')}</Badge>
          ) : null}

          {menus.map((m) => (
            <TabsContent key={m.id} value={m.id}>
              {permissions.write ? (
                <Tabs value={view} onValueChange={(v) => setView(v as 'content' | 'translations')} className="space-y-4">
                  <TabsList>
                    <TabsTrigger value="content">{t('menuEditor.tabContent')}</TabsTrigger>
                    <TabsTrigger value="translations">{t('menuEditor.tabTranslations')}</TabsTrigger>
                  </TabsList>
                  <TabsContent value="content">
                    <MenuContent
                      menu={m}
                      venueId={venueId}
                      query={query}
                      permissions={permissions}
                      selected={selected}
                      onSelect={setSelected}
                      onPrice={(id, price) => setPrice.mutate({ id, price })}
                      onAvailable={(id, available) => setAvailable.mutate({ id, available })}
                      onEdit={(item, sectionId) => setSheet({ item, sectionId })}
                      onDeleteSection={(s) => setConfirm({ kind: 'section', id: s.id, name: s.name.fr })}
                      canAddItem={!itemsLimitReached}
                    />
                  </TabsContent>
                  <TabsContent value="translations">
                    <TranslationsTab venueId={venueId} menu={m} aiEnabled={Boolean(ai.data?.translate) && permissions.translate} canEdit={permissions.write} />
                  </TabsContent>
                </Tabs>
              ) : (
                <MenuContent
                  menu={m}
                  venueId={venueId}
                  query={query}
                  permissions={permissions}
                  selected={selected}
                  onSelect={setSelected}
                  onPrice={(id, price) => setPrice.mutate({ id, price })}
                  onAvailable={(id, available) => setAvailable.mutate({ id, available })}
                  onEdit={(item, sectionId) => setSheet({ item, sectionId })}
                  onDeleteSection={() => undefined}
                  canAddItem={false}
                />
              )}
            </TabsContent>
          ))}
        </Tabs>
      )}

      {sheet && menu ? (
        <ItemSheet
          key={sheet.item?.id ?? `new-${sheet.sectionId}`}
          open
          onOpenChange={(open) => !open && setSheet(null)}
          item={sheet.item}
          sectionId={sheet.sectionId}
          menu={menu}
          canEdit={permissions.write}
          onSaved={(_item, priceChanged) => {
            void queryClient.invalidateQueries({ queryKey: key });
            if (priceChanged) void refreshPhysical(true);
          }}
          onDeleted={() => {
            void queryClient.invalidateQueries({ queryKey: key });
            void refreshPhysical(false);
          }}
        />
      ) : null}

      {bulkOpen && menu ? (
        <BulkPriceDialog
          open
          onOpenChange={setBulkOpen}
          venueId={venueId}
          menu={menu}
          selected={selected.filter((id) => menu.sections.some((s) => s.items.some((i) => i.id === id)))}
          onApplied={(result: BulkPriceResult) => {
            setSelected([]);
            void queryClient.invalidateQueries({ queryKey: key });
            if (result.physicalMenusAffected > 0) void refreshPhysical(true);
          }}
        />
      ) : null}

      {importMode ? (
        <Dialog open onOpenChange={(open) => !open && setImportMode(null)}>
          <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{importMode === 'csv' ? t('onboarding.menuCsv') : t('onboarding.menuPhoto')}</DialogTitle>
              <DialogDescription>{t('menuUi.importTarget', { name: menu?.name ?? '' })}</DialogDescription>
            </DialogHeader>
            <MenuImport
              venueId={venueId}
              mode={importMode}
              menuId={menu?.id}
              allowReplace
              onDone={(result) => {
                setImportMode(null);
                void queryClient.invalidateQueries({ queryKey: key });
                if (result.physicalMenusAffected > 0) void refreshPhysical(true);
              }}
            />
          </DialogContent>
        </Dialog>
      ) : null}

      {menuDialog ? (
        <MenuDialog
          venueId={venueId}
          menu={menuDialog.menu}
          onOpenChange={(open) => !open && setMenuDialog(null)}
          onSaved={(id) => {
            setMenuId(id);
            void queryClient.invalidateQueries({ queryKey: key });
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm?.kind === 'menu' ? t('menuUi.deleteMenuTitle', { name: confirm.name }) : t('menuUi.deleteSectionTitle', { name: confirm?.name ?? '' })}
        description={confirm?.kind === 'menu' ? t('menuUi.deleteMenuBody') : t('menuUi.deleteSectionBody')}
        confirmLabel={tc('delete')}
        loading={removeEntity.isPending}
        onConfirm={() => confirm && removeEntity.mutate({ kind: confirm.kind, id: confirm.id })}
      />
    </div>
  );
}

// ── Menu content: sections + items with drag and drop ───────────────────────

const SECTION = 'section:';
const ITEM = 'item:';
const DROP = 'drop:';
const strip = (id: string | number) => String(id).replace(/^(section|item|drop):/, '');

interface MenuContentProps {
  menu: MenuDto;
  venueId: string;
  query: string;
  permissions: MenuEditorPermissions;
  selected: string[];
  onSelect: (ids: string[]) => void;
  onPrice: (id: string, price: number) => void;
  onAvailable: (id: string, available: boolean) => void;
  onEdit: (item: ItemDto | null, sectionId: string) => void;
  onDeleteSection: (section: SectionDto) => void;
  canAddItem: boolean;
}

function MenuContent(props: MenuContentProps) {
  const { menu, venueId, query, permissions } = props;
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage();
  const key = dashKeys.menus(venueId);
  const [drag, setDrag] = useState<{ sections: string[]; layout: ItemLayout; from: string | null } | null>(null);
  const [newSection, setNewSection] = useState('');
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const filtering = query.trim().length > 0;
  const dndEnabled = permissions.write && !filtering;
  const needle = query.trim().toLowerCase();
  const sectionOrder = drag?.sections ?? menu.sections.map((s) => s.id);
  const layout = drag?.layout ?? layoutOf(menu);
  const itemsById = new Map(menu.sections.flatMap((s) => s.items.map((i) => [i.id, i] as const)));
  const sectionsById = new Map(menu.sections.map((s) => [s.id, s]));

  const addSection = useDashMutation({
    mutationFn: (name: string) => api.post(`/biz/menus/${menu.id}/sections`, { name: { fr: name } }),
    onSuccess: () => setNewSection(''),
    invalidate: [key],
  });

  async function persist(sections: string[], next: ItemLayout, moved: { sectionId: string } | null) {
    const previous = queryClient.getQueryData<MenuTreeDto>(key);
    if (previous) queryClient.setQueryData(key, applyLayout(previous, menu.id, sections, next));
    try {
      if (moved) await api.post(`/biz/sections/${moved.sectionId}/items/reorder`, { ids: next[moved.sectionId] ?? [] });
      else await api.post(`/biz/menus/${menu.id}/sections/reorder`, { ids: sections });
    } catch (error) {
      if (previous) queryClient.setQueryData(key, previous);
      toast.error(errorMessage(error));
    } finally {
      await queryClient.invalidateQueries({ queryKey: key });
    }
  }

  function onDragStart(event: DragStartEvent) {
    const id = String(event.active.id);
    setDrag({
      sections: menu.sections.map((s) => s.id),
      layout: layoutOf(menu),
      from: id.startsWith(ITEM) ? (sectionOfItem(layoutOf(menu), strip(id)) ?? null) : null,
    });
  }

  function onDragOver(event: DragOverEvent) {
    const { active, over } = event;
    if (!over || !drag) return;
    const activeId = String(active.id);
    if (!activeId.startsWith(ITEM)) return;
    const itemId = strip(activeId);
    const overId = String(over.id);
    const from = sectionOfItem(drag.layout, itemId);
    const to = overId.startsWith(ITEM) ? sectionOfItem(drag.layout, strip(overId)) : overId.startsWith(DROP) || overId.startsWith(SECTION) ? strip(overId) : undefined;
    if (!from || !to || from === to) return;
    const target = [...(drag.layout[to] ?? [])];
    const overIndex = overId.startsWith(ITEM) ? target.indexOf(strip(overId)) : target.length;
    target.splice(overIndex < 0 ? target.length : overIndex, 0, itemId);
    setDrag({
      ...drag,
      layout: { ...drag.layout, [from]: (drag.layout[from] ?? []).filter((id) => id !== itemId), [to]: target },
    });
  }

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    const current = drag;
    setDrag(null);
    if (!over || !current) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    if (activeId.startsWith(SECTION)) {
      const oldIndex = current.sections.indexOf(strip(activeId));
      const newIndex = current.sections.indexOf(strip(overId.startsWith(ITEM) ? (sectionOfItem(current.layout, strip(overId)) ?? '') : overId));
      if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;
      void persist(arrayMove(current.sections, oldIndex, newIndex), current.layout, null);
      return;
    }
    const itemId = strip(activeId);
    const sectionId = sectionOfItem(current.layout, itemId);
    if (!sectionId) return;
    let list = current.layout[sectionId] ?? [];
    if (overId.startsWith(ITEM)) {
      const oldIndex = list.indexOf(itemId);
      const newIndex = list.indexOf(strip(overId));
      if (oldIndex >= 0 && newIndex >= 0 && oldIndex !== newIndex) list = arrayMove(list, oldIndex, newIndex);
    }
    const next = { ...current.layout, [sectionId]: list };
    const unchanged = current.from === sectionId && JSON.stringify(layoutOf(menu)[sectionId]) === JSON.stringify(list);
    if (!unchanged) void persist(current.sections, next, { sectionId });
  }

  const visibleSections = sectionOrder
    .map((id) => sectionsById.get(id))
    .filter((s): s is SectionDto => Boolean(s))
    .map((section) => ({
      section,
      items: (layout[section.id] ?? [])
        .map((id) => itemsById.get(id))
        .filter((i): i is ItemDto => Boolean(i))
        .filter((i) => !filtering || [i.name.fr, i.name.ar, i.name.en].some((n) => n?.toLowerCase().includes(needle))),
    }))
    .filter((s) => !filtering || s.items.length > 0);

  function submitSection(e: FormEvent) {
    e.preventDefault();
    if (newSection.trim()) addSection.mutate(newSection.trim());
  }

  return (
    <div className="space-y-4">
      {filtering && visibleSections.length === 0 ? <p className="text-sm text-muted-foreground">{t('menuUi.noMatch')}</p> : null}
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => setDrag(null)}>
        <SortableContext items={visibleSections.map((s) => SECTION + s.section.id)} strategy={verticalListSortingStrategy}>
          {visibleSections.map(({ section, items }) => (
            <SectionCard key={section.id} section={section} items={items} dndEnabled={dndEnabled} {...props} />
          ))}
        </SortableContext>
      </DndContext>
      {permissions.write ? (
        <form onSubmit={submitSection} className="flex flex-wrap gap-2 rounded-2xl border border-dashed p-3">
          <Input
            aria-label={t('menuEditor.sectionName')}
            placeholder={t('menuUi.newSectionPlaceholder')}
            className="min-w-[12rem] flex-1"
            value={newSection}
            maxLength={120}
            onChange={(e) => setNewSection(e.target.value)}
          />
          <Button type="submit" variant="soft" loading={addSection.isPending} disabled={!newSection.trim()}>
            <Plus aria-hidden="true" />
            {t('menuEditor.addSection')}
          </Button>
        </form>
      ) : null}
      {dndEnabled ? <p className="text-xs text-muted-foreground">{t('menuUi.dragHint')}</p> : null}
      {menu.sections.length === 0 && !permissions.write ? <p className="text-sm text-muted-foreground">{tc('empty')}</p> : null}
    </div>
  );
}

function DragHandle({ label, listeners, attributes }: { label: string; listeners?: Record<string, unknown>; attributes?: Record<string, unknown> }) {
  return (
    <button
      type="button"
      aria-label={label}
      className="flex size-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
      {...attributes}
      {...listeners}
    >
      <GripVertical className="size-4" aria-hidden="true" />
    </button>
  );
}

function SectionCard({
  section,
  items,
  dndEnabled,
  venueId,
  permissions,
  selected,
  onSelect,
  onEdit,
  onDeleteSection,
  canAddItem,
  ...rest
}: MenuContentProps & { section: SectionDto; items: ItemDto[]; dndEnabled: boolean }) {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: SECTION + section.id,
    disabled: !dndEnabled,
  });
  const { setNodeRef: setDropRef } = useDroppable({ id: DROP + section.id, disabled: !dndEnabled });
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(section.name.fr);
  const rename = useDashMutation({
    mutationFn: (fr: string) => api.patch(`/biz/sections/${section.id}`, { name: { ...section.name, fr } }),
    onSuccess: () => setRenaming(false),
    invalidate: [dashKeys.menus(venueId)],
  });
  const ids = items.map((i) => i.id);
  const allSelected = ids.length > 0 && ids.every((id) => selected.includes(id));

  return (
    <Card ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn('overflow-hidden', isDragging && 'z-10 opacity-80 shadow-lift')}>
      <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 p-2">
        {dndEnabled ? <DragHandle label={t('menuEditor.dragToReorder')} listeners={listeners} attributes={attributes as unknown as Record<string, unknown>} /> : null}
        {permissions.bulk && ids.length > 0 ? (
          <Checkbox
            aria-label={t('ui.selectAll')}
            checked={allSelected}
            onCheckedChange={(v) => onSelect(v === true ? [...new Set([...selected, ...ids])] : selected.filter((id) => !ids.includes(id)))}
          />
        ) : null}
        {renaming ? (
          <form
            className="flex flex-1 items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) rename.mutate(name.trim());
            }}
          >
            <Input aria-label={t('menuEditor.sectionName')} value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} className="h-9" />
            <Button type="submit" size="icon-sm" aria-label={tc('save')} loading={rename.isPending}>
              <Check aria-hidden="true" />
            </Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={tc('cancel')} onClick={() => setRenaming(false)}>
              <X aria-hidden="true" />
            </Button>
          </form>
        ) : (
          <h3 className="flex-1 text-base font-bold">
            {section.name.fr}
            <span className="ms-2 text-sm font-normal text-muted-foreground">({items.length})</span>
          </h3>
        )}
        {permissions.write && !renaming ? (
          <div className="flex items-center gap-1">
            <Button size="sm" variant="ghost" disabled={!canAddItem} onClick={() => onEdit(null, section.id)}>
              <Plus aria-hidden="true" />
              {t('menuEditor.addItem')}
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={t('menuUi.renameSection')} onClick={() => setRenaming(true)}>
              <Pencil aria-hidden="true" />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={t('menuUi.deleteSection')} onClick={() => onDeleteSection(section)}>
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </div>
      <div ref={setDropRef} className="min-h-12">
        <SortableContext items={items.map((i) => ITEM + i.id)} strategy={verticalListSortingStrategy}>
          <ul className="divide-y">
            {items.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                dndEnabled={dndEnabled}
                permissions={permissions}
                selected={selected.includes(item.id)}
                onToggleSelect={(on) => onSelect(on ? [...selected, item.id] : selected.filter((id) => id !== item.id))}
                onEdit={() => onEdit(item, section.id)}
                {...rest}
              />
            ))}
          </ul>
        </SortableContext>
        {items.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t('menuUi.sectionEmpty')}</p> : null}
      </div>
    </Card>
  );
}

function ItemRow({
  item,
  dndEnabled,
  permissions,
  selected,
  onToggleSelect,
  onEdit,
  onPrice,
  onAvailable,
}: {
  item: ItemDto;
  dndEnabled: boolean;
  permissions: MenuEditorPermissions;
  selected: boolean;
  onToggleSelect: (on: boolean) => void;
  onEdit: () => void;
  onPrice: (id: string, price: number) => void;
  onAvailable: (id: string, available: boolean) => void;
}) {
  const t = useTranslations('dashboard');
  const locale = useLocale() as Locale;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: ITEM + item.id,
    disabled: !dndEnabled,
  });
  const [price, setPrice] = useState<number | null>(item.priceMillimes);
  const [lastSeen, setLastSeen] = useState(item.priceMillimes);
  if (lastSeen !== item.priceMillimes) {
    setLastSeen(item.priceMillimes);
    setPrice(item.priceMillimes);
  }
  const name = item.name[locale] || item.name.fr;
  const missingTranslation = !item.name.ar || !item.name.en;
  const extras: ReactNode[] = [];
  if (item.variants.length > 0) extras.push(t('menuUi.variantCount', { count: item.variants.length }));
  if (item.options.length > 0) extras.push(t('menuUi.optionCount', { count: item.options.length }));

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('flex flex-wrap items-center gap-2 bg-card p-2 sm:flex-nowrap', isDragging && 'relative z-10 opacity-80 shadow-lift', !item.available && 'bg-muted/50')}
    >
      {dndEnabled ? <DragHandle label={t('menuUi.dragItem', { name })} listeners={listeners} attributes={attributes as unknown as Record<string, unknown>} /> : null}
      {permissions.bulk ? <Checkbox aria-label={t('menuUi.selectItem', { name })} checked={selected} onCheckedChange={(v) => onToggleSelect(v === true)} /> : null}
      <div className="size-12 shrink-0 overflow-hidden rounded-lg bg-muted">
        {item.photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- resized WebP thumbnail
          <img src={item.photo.thumb} alt="" className="size-full object-cover" loading="lazy" />
        ) : null}
      </div>
      <button
        type="button"
        onClick={onEdit}
        className="min-w-0 flex-1 rounded-lg px-1 py-1 text-start hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className={cn('block truncate font-semibold', !item.available && 'text-muted-foreground line-through')}>{name}</span>
        <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          {item.tags.map((tag) => (
            <Badge key={tag} variant="neutral">
              {labelOf(ITEM_TAG_LABELS[tag as keyof typeof ITEM_TAG_LABELS], locale)}
            </Badge>
          ))}
          {extras.length > 0 ? <span>{extras.join(' · ')}</span> : null}
          {permissions.write && missingTranslation ? <Badge variant="warning">{t('ui.translationMissing')}</Badge> : null}
        </span>
      </button>
      <div className="flex items-center gap-3 ms-auto">
        {permissions.write ? (
          <MoneyInput
            aria-label={t('menuUi.priceOf', { name })}
            className="w-32"
            value={price}
            onValueChange={setPrice}
            onCommit={(v) => {
              if (v !== null && v !== item.priceMillimes) onPrice(item.id, v);
              else setPrice(item.priceMillimes);
            }}
          />
        ) : (
          <span className="ltr-nums w-28 text-end font-semibold">{formatTND(item.priceMillimes, locale)}</span>
        )}
        <label className="flex min-h-11 items-center gap-2 text-xs font-semibold">
          <Switch checked={item.available} onCheckedChange={(v) => onAvailable(item.id, v)} aria-label={t('menuUi.availableItem', { name })} />
          <span className={cn('w-16', item.available ? 'text-success' : 'text-destructive')}>
            {item.available ? t('menuEditor.available') : t('menuEditor.soldOutToday')}
          </span>
        </label>
      </div>
    </li>
  );
}
