import { type Locale, isRtl } from '@ordery/shared';
import { reloadAppAsync } from 'expo';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { Alert, Platform } from 'react-native';

import { authToken } from '@/api/client';
import { endpoints } from '@/api/endpoints';

import { applyDirection, i18n, needsDirectionReload } from './i18n';
import { STORAGE_KEYS, setJson } from './storage';

interface LocaleValue {
  locale: Locale;
  setLocale: (next: Locale) => Promise<void>;
}

const Ctx = createContext<LocaleValue | null>(null);

export function LocaleProvider({ initial, children }: { initial: Locale; children: ReactNode }) {
  const [locale, setState] = useState<Locale>(initial);

  const setLocale = useCallback(async (next: Locale) => {
    await i18n.changeLanguage(next);
    setState(next);
    await setJson(STORAGE_KEYS.locale, next);
    if (authToken()) void endpoints.updateMe({ locale: next }).catch(() => undefined);
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.documentElement.dir = isRtl(next) ? 'rtl' : 'ltr';
      document.documentElement.lang = next;
    } else if (needsDirectionReload(next)) {
      applyDirection(next);
      Alert.alert(i18n.t('onboarding.restartForRtl'), undefined, [
        { text: i18n.t('mobile.later'), style: 'cancel' },
        { text: i18n.t('onboarding.restartNow'), onPress: () => void reloadAppAsync() },
      ]);
    }
  }, []);

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLocale(): LocaleValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLocale outside LocaleProvider');
  return v;
}
