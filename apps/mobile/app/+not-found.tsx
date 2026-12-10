import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { EmptyState } from '@/components/ui';
import { colors } from '@/theme';

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
      <EmptyState icon="compass-outline" title={t('errors.notFound')} body={t('errors.notFoundBody')} action={{ label: t('errors.goHome'), onPress: () => router.replace('/') }} />
    </View>
  );
}
