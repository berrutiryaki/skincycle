// "Matcha / Adaçayı Yeşili & Sıcak Krem (Gül Kurusu vurgulu)" paleti
const withAliases = (c) => ({
  ...c,
  // Eski kodlarla geriye dönük uyum
  primaryLight: c.primarySoft,
  dangerLight: c.dangerSoft,
  warningLight: c.warningSoft,
});

export const LIGHT_COLORS = withAliases({
  isDark: false,
  background: '#F7F5F0',
  surface: '#FFFFFF',
  surfaceSoft: '#EFECE5',
  primary: '#3A5A48',
  primaryText: '#FFFFFF',
  primarySoft: '#E6EFE9',
  secondary: '#D9A7B5',
  accent: '#C97B90',
  text: '#1B241E',
  textSecondary: '#6B756E',
  border: '#E6E2D8',
  success: '#2F7A5B',
  successSoft: '#E6F4EC',
  warning: '#B87333',
  warningSoft: '#FDF2E6',
  danger: '#C64B5A',
  dangerSoft: '#FDECEF',
  screenGradient: ['#F6F4EE', '#EFF4F0', '#F9F3F4'],
  morningGradient: ['#FFF8F2', '#FDF0EB'],
  eveningGradient: ['#EEF4F0', '#E6EFEA'],
  heroGradient: ['#F4EFEA', '#ECF2EE'],
});

export const DARK_COLORS = withAliases({
  isDark: true,
  background: '#0E1612',
  surface: '#16221C',
  surfaceSoft: '#1F2F27',
  primary: '#EC9CB2',
  primaryText: '#131F18',
  primarySoft: '#23352B',
  secondary: '#4E7560',
  accent: '#8FBFA3',
  text: '#F5F7F5',
  textSecondary: '#9BAEA3',
  border: '#25372D',
  success: '#6EC4A0',
  successSoft: '#172E24',
  warning: '#E5A96D',
  warningSoft: '#2E2318',
  danger: '#EC7A88',
  dangerSoft: '#331B20',
  screenGradient: ['#0E1813', '#121E18', '#0B120E'],
  morningGradient: ['#1C2620', '#16201A'],
  eveningGradient: ['#17241F', '#121C18'],
  heroGradient: ['#1A2821', '#141F1A'],
});

// Geriye dönük uyumluluk
export const COLORS = LIGHT_COLORS;

// Açık temada çerçevesiz yumuşak gölge, koyu temada ince kenarlık
export const softCardShadow = (c) =>
  c?.isDark
    ? {
        borderWidth: 1,
        borderColor: c.border,
      }
    : {
        borderWidth: 0,
        shadowColor: '#1B241E',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.05,
        shadowRadius: 14,
        elevation: 2,
      };

export const RADIUS = { sm: 12, md: 16, lg: 22, pill: 999 };
export const SPACING = { xs: 4, sm: 8, md: 12, lg: 18, xl: 24 };

// Plus Jakarta Sans (yüklenemezse sistem fontuna düşer)
export const FONT = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
};
