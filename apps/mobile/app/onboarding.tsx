import { LOCALES, type Locale } from '@ordery/shared';
import { type Href, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandLogo } from '@/components/BrandLogo';
import { Button } from '@/components/Button';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/Text';
import { onboardedStore } from '@/lib/boot';
import { useLocale } from '@/lib/locale';
import { useLocation } from '@/lib/location';
import { TAP, colors, radius, spacing } from '@/theme';

const LANG_NAMES: Record<Locale, string> = { fr: 'Français', ar: 'العربية', en: 'English' };

function Step({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <View style={{ alignItems: 'center', gap: spacing.md }}>
      {icon === 'language' ? <BrandLogo size={84} /> : (
        <View style={styles.bigIcon}>
          <Icon name={icon} size={44} color={colors.primary} />
        </View>
      )}
      <Text variant="title" center accessibilityRole="header">
        {title}
      </Text>
      <Text variant="body" center style={{ color: colors.mutedForeground }}>
        {body}
      </Text>
    </View>
  );
}

export default function Onboarding() {
  const { t } = useTranslation();
  const { locale, setLocale } = useLocale();
  const { requestPermission } = useLocation();
  const [step, setStep] = useState(0);

  const finish = (next?: Href) => {
    onboardedStore.set(true);
    router.replace('/');
    if (next) router.push(next);
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.dots} accessibilityLabel={`${step + 1} / 3`}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[styles.dot, i === step && styles.dotActive]} />
        ))}
      </View>

      {step === 0 ? (
        <View style={styles.body}>
          <Step icon="language" title={t('onboarding.chooseLanguage')} body={t('common.tagline')} />
          <View style={{ gap: spacing.sm, marginTop: spacing.xl }}>
            {LOCALES.map((l) => (
              <Pressable
                key={l}
                testID={`lang-${l}`}
                onPress={() => void setLocale(l)}
                accessibilityRole="radio"
                accessibilityState={{ selected: locale === l }}
                style={[styles.lang, locale === l && styles.langActive]}
              >
                <Text weight="700" style={{ flex: 1, fontSize: 17 }}>
                  {LANG_NAMES[l]}
                </Text>
                {locale === l ? <Icon name="checkmark-circle" size={22} color={colors.primary} /> : null}
              </Pressable>
            ))}
          </View>
          <View style={{ flex: 1 }} />
          <Button label={t('common.continue')} size="lg" onPress={() => setStep(1)} testID="onboarding-next" />
        </View>
      ) : null}

      {step === 1 ? (
        <View style={styles.body}>
          <Step icon="location" title={t('onboarding.locationTitle')} body={t('onboarding.locationBody')} />
          <View style={{ flex: 1 }} />
          <Button
            label={t('onboarding.allowLocation')}
            size="lg"
            icon="navigate"
            onPress={() => void requestPermission().finally(() => setStep(2))}
            testID="allow-location"
          />
          <Button label={t('onboarding.notNow')} variant="ghost" onPress={() => setStep(2)} />
        </View>
      ) : null}

      {step === 2 ? (
        <View style={styles.body}>
          <Step icon="heart" title={t('onboarding.loginTitle')} body={t('onboarding.loginBody')} />
          <View style={{ flex: 1 }} />
          <Button
            label={t('auth.login')}
            size="lg"
            onPress={() => finish('/login' as Href)}
            testID="onboarding-login"
          />
          <Button
            label={t('auth.continueAsGuest')}
            variant="ghost"
            onPress={() => finish()}
            testID="onboarding-skip"
          />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1, padding: spacing.xl, gap: spacing.sm },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingTop: spacing.lg },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.border },
  dotActive: { width: 24, backgroundColor: colors.primary },
  bigIcon: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xxl,
  },
  lang: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: TAP + 12,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  langActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
});
