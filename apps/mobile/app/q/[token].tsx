import { type Href, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, View } from 'react-native';

import { EmptyState } from '@/components/ui';
import { resolveQrToken } from '@/lib/qr';
import { colors } from '@/theme';

/** Deep link `ordery://q/<token>` and universal link `https://<domain>/q/<token>`. */
export default function QrLink() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!token) return;
    void resolveQrToken(token).then((r) => {
      if (r.kind === 'venue') router.replace(`/venue/${r.slug}` as Href);
      else setFailed(true);
    });
  }, [token]);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
      {failed ? (
        <EmptyState icon="qr-code-outline" title={t('scan.notFound')} action={{ label: t('errors.goHome'), onPress: () => router.replace('/') }} />
      ) : (
        <ActivityIndicator size="large" color={colors.primary} />
      )}
    </View>
  );
}
