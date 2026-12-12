import { type AppTheme, appThemes } from '../constants/colors';

export type WidgetThemeTokens = {
  primaryText: string;
  secondaryText: string;
  accent: string;
  heroTimeText: string;
  accentSoft: string;
  surfaceGradient: {
    from: string;
    to: string;
    orientation: 'TL_BR';
  };
  readingMist: string;
  surfaceBorder: string;
  glassRimHighlight: string;
  glassRimTint: string;
  hairlineColor: string;
  ambientPrimary: string;
  ambientSecondary: string;
  ambientTertiary: string;
  countSurface: string;
  heroGradient: {
    from: string;
    to: string;
    orientation: 'TL_BR';
  };
  heroBorder: string;
  heroShadow: string;
  queueSurface: string;
  queueBorder: string;
  queueShadow: string;
  rowActionSurface: string;
  addButtonGradient: {
    from: string;
    to: string;
    orientation: 'TOP_BOTTOM';
  };
  addButtonGlassFill: string;
  addButtonBorder: string;
  addButtonText: string;
};

export const WIDGET_READING_SWEEP_VECTOR = {
  x1: 0,
  y1: 0.38,
  x2: 1,
  y2: 0.62,
} as const;

export const WIDGET_READING_SWEEP_STOPS = [
  [0, 1],
  [0.58, 0.88],
  [0.78, 0.56],
  [1, 0.06],
] as const;

export const widgetThemes: Record<AppTheme, WidgetThemeTokens> = {
  sky: {
    primaryText: '#172036',
    secondaryText: '#222C46',
    accent: appThemes.sky.accent,
    heroTimeText: '#6A2E04',
    accentSoft: appThemes.sky.accentSoft,
    surfaceGradient: { from: '#FFF7EB4D', to: '#FFD7A82E', orientation: 'TL_BR' },
    readingMist: '#FFFBF4A8',
    surfaceBorder: 'rgba(255,255,255,0.78)',
    glassRimHighlight: '#FFFFFF',
    glassRimTint: '#F6AD55',
    hairlineColor: 'rgba(255,255,255,0.58)',
    ambientPrimary: '#F6AD55',
    ambientSecondary: '#F9A8D4',
    ambientTertiary: '#7DD3FC',
    countSurface: 'rgba(255,255,255,0.44)',
    heroGradient: { from: '#FFFFFF4D', to: '#FFD7A82E', orientation: 'TL_BR' },
    heroBorder: 'rgba(255,255,255,0.68)',
    heroShadow: 'rgba(144,84,28,0.10)',
    queueSurface: 'rgba(255,253,248,0.36)',
    queueBorder: 'rgba(255,255,255,0.28)',
    queueShadow: 'rgba(98,64,38,0.06)',
    rowActionSurface: 'rgba(255,255,255,0.42)',
    addButtonGradient: { from: '#FFFFFFC6', to: '#FFF4E6B8', orientation: 'TOP_BOTTOM' },
    addButtonGlassFill: '#FFFDF9A8',
    addButtonBorder: 'rgba(255,255,255,0.92)',
    addButtonText: '#172036',
  },
  lavender: {
    primaryText: '#172036',
    secondaryText: '#222C46',
    accent: appThemes.lavender.accent,
    heroTimeText: '#3A2694',
    accentSoft: appThemes.lavender.accentSoft,
    surfaceGradient: { from: '#F5F0FF4D', to: '#CDBEFF2E', orientation: 'TL_BR' },
    readingMist: '#FAF8FFA8',
    surfaceBorder: 'rgba(255,255,255,0.78)',
    glassRimHighlight: '#FFFFFF',
    glassRimTint: '#B79DFF',
    hairlineColor: 'rgba(255,255,255,0.58)',
    ambientPrimary: '#A78BFA',
    ambientSecondary: '#7DD3FC',
    ambientTertiary: '#F9A8D4',
    countSurface: 'rgba(255,255,255,0.44)',
    heroGradient: { from: '#FFFFFF4D', to: '#CDBEFF2E', orientation: 'TL_BR' },
    heroBorder: 'rgba(255,255,255,0.68)',
    heroShadow: 'rgba(82,66,145,0.10)',
    queueSurface: 'rgba(252,250,255,0.36)',
    queueBorder: 'rgba(255,255,255,0.28)',
    queueShadow: 'rgba(63,53,112,0.06)',
    rowActionSurface: 'rgba(255,255,255,0.42)',
    addButtonGradient: { from: '#FFFFFFC6', to: '#F3EDFFB8', orientation: 'TOP_BOTTOM' },
    addButtonGlassFill: '#FDFCFFA8',
    addButtonBorder: 'rgba(255,255,255,0.92)',
    addButtonText: '#172036',
  },
  mint: {
    primaryText: '#172036',
    secondaryText: '#222C46',
    accent: appThemes.mint.accent,
    heroTimeText: '#074B45',
    accentSoft: appThemes.mint.accentSoft,
    surfaceGradient: { from: '#EEFCF64D', to: '#AEEAD52E', orientation: 'TL_BR' },
    readingMist: '#F7FFFCA8',
    surfaceBorder: 'rgba(255,255,255,0.78)',
    glassRimHighlight: '#FFFFFF',
    glassRimTint: '#5EEAD4',
    hairlineColor: 'rgba(255,255,255,0.58)',
    ambientPrimary: '#5EEAD4',
    ambientSecondary: '#93C5FD',
    ambientTertiary: '#C4B5FD',
    countSurface: 'rgba(255,255,255,0.44)',
    heroGradient: { from: '#FFFFFF4D', to: '#AEEAD52E', orientation: 'TL_BR' },
    heroBorder: 'rgba(255,255,255,0.68)',
    heroShadow: 'rgba(22,107,85,0.10)',
    queueSurface: 'rgba(248,255,252,0.36)',
    queueBorder: 'rgba(255,255,255,0.28)',
    queueShadow: 'rgba(21,85,70,0.06)',
    rowActionSurface: 'rgba(255,255,255,0.42)',
    addButtonGradient: { from: '#FFFFFFC6', to: '#E8FCF4B8', orientation: 'TOP_BOTTOM' },
    addButtonGlassFill: '#FAFFFDA8',
    addButtonBorder: 'rgba(255,255,255,0.92)',
    addButtonText: '#172036',
  },
};

export function getWidgetTheme(theme: string | undefined): WidgetThemeTokens {
  if (theme === 'sky' || theme === 'lavender' || theme === 'mint') {
    return widgetThemes[theme];
  }

  return widgetThemes.lavender;
}
