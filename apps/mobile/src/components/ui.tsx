import { SPONSORED_LABEL, type Locale, labelOf } from '@ordery/shared';
import { type ReactNode, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Animated,
  Pressable,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';

import { TAP, colors, radius, spacing } from '@/theme';

import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** "Sponsorisé" label — mandatory on every boosted card, event and banner. */
export function SponsoredBadge({ style }: { style?: StyleProp<ViewStyle> }) {
  const { i18n } = useTranslation();
  const label = labelOf(SPONSORED_LABEL, i18n.language as Locale);
  return (
    <View
      style={[styles.sponsored, style]}
      accessibilityLabel={label}
      testID="sponsored-badge"
    >
      <Text style={styles.sponsoredText}>{label}</Text>
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
  testID,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.chipSelected,
        pressed && { opacity: 0.8 },
      ]}
    >
      {icon ? (
        <Icon name={icon} size={16} color={selected ? colors.primaryForeground : colors.foreground} />
      ) : null}
      <Text
        weight="600"
        style={{ fontSize: 14, color: selected ? colors.primaryForeground : colors.foreground }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Stars({
  rating,
  size = 14,
  onChange,
  label,
}: {
  rating: number;
  size?: number;
  onChange?: (value: number) => void;
  label?: string;
}) {
  const { t } = useTranslation();
  return (
    <View
      style={{ flexDirection: 'row', gap: onChange ? 6 : 1 }}
      accessibilityLabel={onChange ? label : t('review.stars', { count: Math.round(rating) })}
      accessibilityRole={onChange ? 'adjustable' : 'text'}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const name: IconName =
          rating >= n ? 'star' : rating >= n - 0.5 ? 'star-half' : 'star-outline';
        if (!onChange) return <Icon key={n} name={name} size={size} color={colors.star} />;
        return (
          <Pressable
            key={n}
            onPress={() => onChange(n)}
            accessibilityRole="button"
            accessibilityLabel={`${label ?? ''} ${t('review.stars', { count: n })}`}
            accessibilityState={{ selected: rating === n }}
            style={styles.starTap}
            testID={`star-${n}`}
          >
            <Icon name={name} size={size} color={colors.star} />
          </Pressable>
        );
      })}
    </View>
  );
}

export function Skeleton({
  width,
  height = 16,
  style,
  rounded = radius.sm,
}: {
  width?: number | `${number}%`;
  height?: number;
  rounded?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const opacity = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        { width: width ?? '100%', height, borderRadius: rounded, backgroundColor: colors.muted, opacity },
        style,
      ]}
    />
  );
}

export function EmptyState({
  icon = 'cafe-outline',
  title,
  body,
  action,
}: {
  icon?: IconName;
  title: string;
  body?: string;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <View style={styles.empty} accessibilityRole="summary">
      <View style={styles.emptyIcon}>
        <Icon name={icon} size={30} color={colors.primary} />
      </View>
      <Text variant="subheading" center>
        {title}
      </Text>
      {body ? (
        <Text variant="caption" center>
          {body}
        </Text>
      ) : null}
      {action ? <Button label={action.label} onPress={action.onPress} variant="outline" /> : null}
    </View>
  );
}

export function ErrorState({ onRetry, message }: { onRetry?: () => void; message?: string }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="cloud-offline-outline"
      title={message ?? t('errors.generic')}
      body={t('errors.network')}
      action={onRetry ? { label: t('common.retry'), onPress: onRetry } : undefined}
    />
  );
}

export function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text variant="subheading" accessibilityRole="header" style={{ flex: 1 }}>
        {title}
      </Text>
      {action ? (
        <Pressable
          onPress={action.onPress}
          accessibilityRole="button"
          hitSlop={10}
          style={{ minHeight: TAP, justifyContent: 'center' }}
        >
          <Text weight="700" color={colors.primary}>
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Card({ children, style, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  return (
    <View testID={testID} style={[styles.card, style]}>
      {children}
    </View>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  color = colors.foreground,
  background = colors.card,
  testID,
  size = 22,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  background?: string;
  testID?: string;
  size?: number;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.iconButton,
        { backgroundColor: background },
        pressed && { opacity: 0.75 },
      ]}
    >
      <Icon name={icon} size={size} color={color} />
    </Pressable>
  );
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />;
}

export function Pill({
  label,
  tone = 'muted',
  icon,
}: {
  label: string;
  tone?: 'muted' | 'success' | 'danger' | 'info' | 'warning';
  icon?: IconName;
}) {
  const map = {
    muted: [colors.muted, colors.mutedForeground],
    success: [colors.successSoft, colors.success],
    danger: [colors.destructiveSoft, colors.destructive],
    info: [colors.secondarySoft, colors.secondary],
    warning: [colors.accent, colors.accentForeground],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      {icon ? <Icon name={icon} size={13} color={fg} /> : null}
      <Text style={{ fontSize: 12, fontWeight: '700', color: fg }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sponsored: {
    alignSelf: 'flex-start',
    backgroundColor: colors.sponsored,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  sponsoredText: { fontSize: 11, fontWeight: '800', color: colors.sponsoredForeground },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  starTap: { minWidth: TAP, minHeight: TAP, alignItems: 'center', justifyContent: 'center' },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
    gap: spacing.md,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  iconButton: {
    width: TAP,
    height: TAP,
    borderRadius: TAP / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
});
