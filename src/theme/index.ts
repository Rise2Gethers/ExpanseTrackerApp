import { MD3DarkTheme, MD3LightTheme, useTheme } from "react-native-paper";

// O peso vem do arquivo da fonte. Não use fontWeight junto com estas famílias:
// no Android ele faz o texto voltar para a fonte do sistema.
export const fonts = {
  regular: "Figtree_400Regular",
  medium: "Figtree_500Medium",
  semibold: "Figtree_600SemiBold",
  bold: "Figtree_700Bold",
};

// 8 em etiquetas, 12 em ícones e campos, 16 em cartões.
export const radius = { small: 8, medium: 12, large: 16 };

const base = MD3LightTheme.fonts;
const face = <T extends object>(variant: T, fontFamily: string) => ({
  ...variant,
  fontFamily,
  fontWeight: "normal" as const,
  letterSpacing: 0,
});

const paperFonts: typeof base = {
  default: face(base.default, fonts.regular),
  displayLarge: face(base.displayLarge, fonts.bold),
  displayMedium: face(base.displayMedium, fonts.bold),
  displaySmall: face(base.displaySmall, fonts.bold),
  headlineLarge: face(base.headlineLarge, fonts.bold),
  headlineMedium: face(base.headlineMedium, fonts.bold),
  headlineSmall: face(base.headlineSmall, fonts.bold),
  titleLarge: face(base.titleLarge, fonts.bold),
  titleMedium: face(base.titleMedium, fonts.semibold),
  titleSmall: face(base.titleSmall, fonts.semibold),
  labelLarge: face(base.labelLarge, fonts.semibold),
  labelMedium: face(base.labelMedium, fonts.medium),
  labelSmall: face(base.labelSmall, fonts.medium),
  bodyLarge: face(base.bodyLarge, fonts.regular),
  bodyMedium: face(base.bodyMedium, fonts.regular),
  bodySmall: face(base.bodySmall, fonts.regular),
};

// Cores iguais nos dois temas: saldo e botão de lançar.
const brand = {
  brand: "#2340C7",
  onBrand: "#FFFFFF",
  onBrandMuted: "#DDE3FF",
  brandLine: "#6F84E6",
};

// --- TEMA CLARO ---
export const lightTheme = {
  ...MD3LightTheme,
  fonts: paperFonts,
  colors: {
    ...MD3LightTheme.colors,
    ...brand,
    primary: "#2340C7",
    onPrimary: "#FFFFFF",
    primaryContainer: "#E5EAFF",
    onPrimaryContainer: "#1B2F94",
    secondary: "#59617D",
    onSecondary: "#FFFFFF",
    secondaryContainer: "#E5EAFF",
    onSecondaryContainer: "#1B2F94",
    tertiary: "#0B6473",
    onTertiary: "#FFFFFF",
    tertiaryContainer: "#D5F5FA",
    onTertiaryContainer: "#06434D",
    background: "#F3F5FB",
    onBackground: "#141A33",
    surface: "#FFFFFF",
    onSurface: "#141A33",
    surfaceVariant: "#E6EAF5",
    onSurfaceVariant: "#59617D",
    surfaceDisabled: "rgba(20, 26, 51, 0.12)",
    onSurfaceDisabled: "rgba(20, 26, 51, 0.38)",
    outline: "#7E86A1",
    outlineVariant: "#DDE2EF",
    inverseSurface: "#141A33",
    inverseOnSurface: "#F3F5FB",
    inversePrimary: "#B3C0FF",
    backdrop: "rgba(20, 26, 51, 0.5)",
    // Vermelho só para o que está vencido, com erro ou será excluído.
    error: "#B3261E",
    onError: "#FFFFFF",
    errorContainer: "#FDE3E0",
    onErrorContainer: "#7A1710",
    // Verde só para receitas.
    income: "#14713F",
    onIncome: "#FFFFFF",
    incomeContainer: "#DCF3E6",
    // Amarelo para o que precisa ser conferido.
    warningContainer: "#FFE999",
    onWarningContainer: "#5C4300",
    cardFace: "#141A33",
    elevation: {
      level0: "transparent",
      level1: "#FFFFFF",
      level2: "#FFFFFF",
      level3: "#EFF2FA",
      level4: "#EBEEF8",
      level5: "#E6EAF5",
    },
  },
};

export type AppTheme = typeof lightTheme;

// --- TEMA ESCURO ---
export const darkTheme: AppTheme = {
  ...MD3DarkTheme,
  fonts: paperFonts,
  colors: {
    ...MD3DarkTheme.colors,
    ...brand,
    primary: "#B3C0FF",
    onPrimary: "#14226B",
    primaryContainer: "#2A3566",
    onPrimaryContainer: "#DDE3FF",
    secondary: "#AAB2CE",
    onSecondary: "#1B2033",
    secondaryContainer: "#2A3566",
    onSecondaryContainer: "#DDE3FF",
    tertiary: "#7DE3F0",
    onTertiary: "#06434D",
    tertiaryContainer: "#0D4450",
    onTertiaryContainer: "#C9F5FB",
    background: "#10131F",
    onBackground: "#ECEFFB",
    surface: "#1B2033",
    onSurface: "#ECEFFB",
    surfaceVariant: "#2B3250",
    onSurfaceVariant: "#AAB2CE",
    surfaceDisabled: "rgba(236, 239, 251, 0.12)",
    onSurfaceDisabled: "rgba(236, 239, 251, 0.38)",
    outline: "#7E87A8",
    outlineVariant: "#2B3250",
    inverseSurface: "#ECEFFB",
    inverseOnSurface: "#141A33",
    inversePrimary: "#2340C7",
    backdrop: "rgba(5, 7, 15, 0.6)",
    error: "#FFB0A8",
    onError: "#5F120C",
    errorContainer: "#5C1D18",
    onErrorContainer: "#FFD9D4",
    income: "#86DDB0",
    onIncome: "#0B3A20",
    incomeContainer: "#173D2B",
    warningContainer: "#5A4600",
    onWarningContainer: "#FFE58A",
    cardFace: "#2A3566",
    elevation: {
      level0: "transparent",
      level1: "#1B2033",
      level2: "#20263C",
      level3: "#262D47",
      level4: "#29304C",
      level5: "#2D3553",
    },
  },
};

export const useAppTheme = () => useTheme<AppTheme>();
