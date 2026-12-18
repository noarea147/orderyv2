import { type Locale, isRtl, messages, toLocale } from '@ordery/shared';
import { getLocales } from 'expo-localization';
import i18next from 'i18next';
import { I18nManager } from 'react-native';
import { initReactI18next } from 'react-i18next';

export const i18n = i18next.createInstance();

/** Device language → fr / ar / en (French by default, as the spec asks). */
export function deviceLocale(): Locale {
  try {
    const tag = getLocales()[0]?.languageCode ?? 'fr';
    return toLocale(tag);
  } catch {
    return 'fr';
  }
}

export function initI18n(locale: Locale): typeof i18n {
  if (!i18n.isInitialized) {
    void i18n.use(initReactI18next).init({
      resources: {
        fr: { translation: messages.fr },
        ar: { translation: messages.ar },
        en: { translation: messages.en },
      },
      lng: locale,
      fallbackLng: 'fr',
      interpolation: { prefix: '{', suffix: '}', escapeValue: false },
      returnNull: false,
      initImmediate: false,
      react: { useSuspense: false },
    });
  } else if (i18n.language !== locale) {
    void i18n.changeLanguage(locale);
  }
  return i18n;
}

export function currentLocale(): Locale {
  return toLocale(i18n.language);
}

/** Whether the native layout direction must change (Arabic ↔ Latin) — needs an app reload. */
export function needsDirectionReload(locale: Locale): boolean {
  return I18nManager.isRTL !== isRtl(locale);
}

export function applyDirection(locale: Locale): void {
  I18nManager.allowRTL(true);
  I18nManager.forceRTL(isRtl(locale));
  I18nManager.swapLeftAndRightInRTL(true);
}
