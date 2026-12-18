import type { VenueDetail } from '@ordery/shared';
import { directionsUrl } from '@ordery/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Alert, Linking, Platform, Pressable, ScrollView, Share, StyleSheet } from 'react-native';

import { endpoints } from '@/api/endpoints';
import { track } from '@/lib/analytics';
import { useAuth } from '@/lib/auth';
import { APP_URL } from '@/lib/config';
import { registerForPush } from '@/lib/push';
import { TAP, colors, radius, spacing } from '@/theme';

import { Icon, type IconName } from '../Icon';
import { Text } from '../Text';

function Action({
  icon,
  label,
  onPress,
  active,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={active !== undefined ? { selected: active } : undefined}
      style={({ pressed }) => [styles.action, active && styles.actionActive, pressed && { opacity: 0.75 }]}
    >
      <Icon name={icon} size={20} color={active ? colors.primaryForeground : colors.primary} />
      <Text weight="700" style={{ fontSize: 12, color: active ? colors.primaryForeground : colors.foreground }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function digits(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

export function openDirections(venue: Pick<VenueDetail, 'id' | 'lat' | 'lng' | 'name'>, t: (k: string, p?: Record<string, unknown>) => string) {
  const go = (provider: 'google' | 'waze' | 'apple') => {
    track({ venueId: venue.id, type: 'directions_click', meta: { provider } });
    void Linking.openURL(directionsUrl({ lat: venue.lat, lng: venue.lng }, provider));
  };
  const options = [
    { text: 'Google Maps', onPress: () => go('google') },
    { text: 'Waze', onPress: () => go('waze') },
    ...(Platform.OS === 'ios' ? [{ text: 'Apple Maps', onPress: () => go('apple') }] : []),
  ];
  if (Platform.OS === 'web') return go('google');
  Alert.alert(t('venue.directions'), venue.name, [...options, { text: t('common.cancel'), style: 'cancel' as const, onPress: () => undefined }]);
}

/** Call · WhatsApp · Directions · Share · Favorite · Follow. */
export function ActionBar({ venue }: { venue: VenueDetail }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { requireAuth, isSignedIn } = useAuth();
  const viewer = venue.viewer;

  const patchViewer = (patch: Partial<NonNullable<VenueDetail['viewer']>>, followerCount?: number) => {
    qc.setQueriesData<VenueDetail>({ queryKey: ['venue', venue.slug] }, (old) =>
      old
        ? {
            ...old,
            followerCount: followerCount ?? old.followerCount,
            viewer: { favorited: false, following: false, hasReviewed: false, ...old.viewer, ...patch },
          }
        : old,
    );
  };

  const fav = useMutation({
    mutationFn: (next: boolean) => (next ? endpoints.addFavorite(venue.id) : endpoints.removeFavorite(venue.id)),
    onMutate: (next) => patchViewer({ favorited: next }),
    onError: (_e, next) => patchViewer({ favorited: !next }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['favorites'] }),
  });
  const follow = useMutation({
    mutationFn: (next: boolean) => (next ? endpoints.follow(venue.id) : endpoints.unfollow(venue.id)),
    onMutate: (next) => patchViewer({ following: next }),
    onSuccess: (r) => {
      patchViewer({ following: r.following }, r.followerCount);
      // Following means "tell me about new events": ask for notifications if never asked.
      if (r.following) void registerForPush(true);
    },
    onError: (_e, next) => patchViewer({ following: !next }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['follows'] }),
  });

  const url = `${APP_URL}/v/${venue.slug}`;

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bar}>
      {venue.phone ? (
        <Action
          testID="action-call"
          icon="call"
          label={t('venue.call')}
          onPress={() => {
            track({ venueId: venue.id, type: 'call_click' });
            void Linking.openURL(`tel:${venue.phone}`);
          }}
        />
      ) : null}
      {venue.whatsapp ? (
        <Action
          testID="action-whatsapp"
          icon="logo-whatsapp"
          label={t('venue.whatsapp')}
          onPress={() => {
            track({ venueId: venue.id, type: 'whatsapp_click' });
            void Linking.openURL(`https://wa.me/${digits(venue.whatsapp ?? '')}`);
          }}
        />
      ) : null}
      <Action testID="action-directions" icon="navigate" label={t('venue.directions')} onPress={() => openDirections(venue, t)} />
      <Action
        testID="action-share"
        icon="share-social"
        label={t('venue.share')}
        onPress={() => void Share.share({ message: `${venue.name} — ${url}`, url, title: venue.name })}
      />
      <Action
        testID="action-favorite"
        icon={viewer?.favorited ? 'heart' : 'heart-outline'}
        label={viewer?.favorited ? t('venue.favorited') : t('venue.favorite')}
        active={!!viewer?.favorited}
        onPress={() => {
          if (requireAuth(`/venue/${venue.slug}`)) fav.mutate(!viewer?.favorited);
        }}
      />
      <Action
        testID="action-follow"
        icon={viewer?.following ? 'notifications' : 'notifications-outline'}
        label={viewer?.following ? t('venue.following') : t('venue.follow')}
        active={!!viewer?.following}
        onPress={() => {
          if (!isSignedIn) {
            requireAuth(`/venue/${venue.slug}`);
            return;
          }
          follow.mutate(!viewer?.following);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: spacing.lg, gap: spacing.sm, paddingVertical: spacing.sm },
  action: {
    minWidth: 72,
    minHeight: TAP + 16,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  actionActive: { backgroundColor: colors.primary, borderColor: colors.primary },
});
