/** Design tokens — same palette as the web (`packages/ui/src/styles.css`). All text pairs meet WCAG AA. */
export const colors = {
  background: '#FBF7F1', // sand
  card: '#FFFFFF',
  foreground: '#271C17',
  muted: '#F0EAE1',
  mutedForeground: '#5C5149',
  border: '#E3D9CE',
  primary: '#A5411D', // terracotta
  primaryForeground: '#FFFFFF',
  primarySoft: '#F6E4DC',
  secondary: '#1D507C', // Sidi Bou Said blue
  secondaryForeground: '#FFFFFF',
  secondarySoft: '#E1ECF6',
  accent: '#FAEDD3', // jasmine
  accentForeground: '#43301A',
  success: '#3F6826', // olive
  successSoft: '#E5EFDC',
  warning: '#F2A20D',
  destructive: '#AC2121',
  destructiveSoft: '#F8E1E1',
  sponsored: '#FBEBC4',
  sponsoredForeground: '#5E3512',
  star: '#DB8A05',
  overlay: 'rgba(20, 14, 10, 0.45)',
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;
export const font = {
  xs: 12,
  sm: 14,
  md: 16,
  lg: 18,
  xl: 22,
  xxl: 28,
} as const;
/** Minimum touch target (iOS HIG 44 pt, Android 48 dp). */
export const TAP = 44;

export const shadow = {
  shadowColor: '#3B2414',
  shadowOpacity: 0.08,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
} as const;
