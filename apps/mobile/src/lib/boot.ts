import { type Locale, isRtl, toLocale } from '@ordery/shared';

import { cartStore } from './cart';
import { applyDirection, deviceLocale, initI18n } from './i18n';
import { guestStore, localOrdersStore } from './orders';
import { STORAGE_KEYS, getJson } from './storage';
import { createStore } from './store';
import { tableStore } from './table';

export const onboardedStore = createStore<boolean>(false, STORAGE_KEYS.onboarded);

/** Everything the app needs before the first render (persisted locale, cart, table, onboarding flag). */
export async function boot(): Promise<{ locale: Locale; onboarded: boolean }> {
  const saved = await getJson<string | null>(STORAGE_KEYS.locale, null);
  const locale = saved ? toLocale(saved) : deviceLocale();
  initI18n(locale);
  applyDirection(locale);
  if (typeof document !== 'undefined') document.documentElement.dir = isRtl(locale) ? 'rtl' : 'ltr';
  await Promise.all([
    cartStore.hydrate(),
    tableStore.hydrate(),
    onboardedStore.hydrate(),
    localOrdersStore.hydrate(),
    guestStore.hydrate(),
  ]);
  return { locale, onboarded: onboardedStore.get() };
}
