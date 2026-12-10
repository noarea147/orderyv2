import { Text as RNText, type TextProps, StyleSheet } from 'react-native';

import { colors, font } from '@/theme';

type Variant = 'title' | 'heading' | 'subheading' | 'body' | 'caption' | 'label';

export interface AppTextProps extends TextProps {
  variant?: Variant;
  color?: string;
  weight?: '400' | '500' | '600' | '700' | '800';
  center?: boolean;
}

export function Text({ variant = 'body', color, weight, center, style, ...rest }: AppTextProps) {
  return (
    <RNText
      {...rest}
      style={[
        styles[variant],
        color ? { color } : null,
        weight ? { fontWeight: weight } : null,
        center ? { textAlign: 'center' } : null,
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  title: { fontSize: font.xxl, fontWeight: '800', color: colors.foreground, textAlign: 'left' },
  heading: { fontSize: font.xl, fontWeight: '700', color: colors.foreground, textAlign: 'left' },
  subheading: { fontSize: font.lg, fontWeight: '700', color: colors.foreground, textAlign: 'left' },
  body: { fontSize: font.md, color: colors.foreground, lineHeight: 22, textAlign: 'left' },
  caption: { fontSize: font.sm, color: colors.mutedForeground, lineHeight: 19, textAlign: 'left' },
  label: { fontSize: font.xs, fontWeight: '600', color: colors.mutedForeground, textAlign: 'left' },
});
