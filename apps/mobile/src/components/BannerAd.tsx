import type { BannerDto } from '@ordery/shared';
import { Image } from 'expo-image';
import { type Href, router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';

import { track } from '@/lib/analytics';
import { absoluteUrl } from '@/lib/config';
import { colors, radius, spacing } from '@/theme';

import { SponsoredBadge } from './ui';

/** Sponsored banner (home_top, search_inline). Impressions are counted server-side; clicks here. */
export function BannerAd({ banner, testID = 'home-banner' }: { banner: BannerDto; testID?: string }) {
  const { t } = useTranslation();
  const onPress = () => {
    if (banner.venueId) {
      track({ venueId: banner.venueId, type: 'boost_click', meta: { bannerId: banner.id } });
    }
    if (banner.targetVenueSlug) router.push(`/venue/${banner.targetVenueSlug}` as Href);
    else if (banner.targetUrl) void WebBrowser.openBrowserAsync(banner.targetUrl);
  };
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={t('common.sponsored')}
      style={styles.banner}
    >
      <Image
        source={{ uri: absoluteUrl(banner.image.card) }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        cachePolicy="memory-disk"
      />
      <SponsoredBadge style={{ position: 'absolute', top: spacing.sm, start: spacing.sm }} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    height: 150,
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.muted,
  },
});
