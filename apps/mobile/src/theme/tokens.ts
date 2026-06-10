// Munch Match design tokens — dark, photo-first.

export const colors = {
  bg: '#121214',
  surface: '#1C1C1F',
  surfaceRaised: '#26262B',
  border: '#333338',
  text: '#F5F5F2',
  textMuted: '#A0A0A8',
  accent: '#FF6B4A', // coral — right-swipe / primary actions
  accentSoft: 'rgba(255, 107, 74, 0.16)',
  nope: '#5B5B66',
  success: '#3DD68C',
  danger: '#FF5252',
  sponsored: '#FFC24A',
  overlay: 'rgba(0,0,0,0.55)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 16,
  card: 24,
  pill: 999,
} as const;

export const type = {
  title: { fontSize: 28, fontWeight: '800' as const, color: colors.text },
  heading: { fontSize: 20, fontWeight: '700' as const, color: colors.text },
  body: { fontSize: 16, fontWeight: '400' as const, color: colors.text },
  caption: { fontSize: 13, fontWeight: '500' as const, color: colors.textMuted },
} as const;
