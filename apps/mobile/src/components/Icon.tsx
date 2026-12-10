import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { I18nManager } from 'react-native';

import { colors } from '@/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

const DIRECTIONAL = new Set<string>([
  'chevron-forward',
  'chevron-back',
  'arrow-forward',
  'arrow-back',
  'chevron-forward-outline',
  'arrow-forward-outline',
]);

/** Ionicons wrapper; arrows / chevrons are mirrored in RTL. */
export function Icon({
  name,
  size = 20,
  color = colors.foreground,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  const flip = I18nManager.isRTL && DIRECTIONAL.has(name);
  return (
    <Ionicons
      name={name}
      size={size}
      color={color}
      style={flip ? { transform: [{ scaleX: -1 }] } : undefined}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  );
}
