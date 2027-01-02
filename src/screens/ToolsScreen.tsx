import { ScrollView, StyleSheet, View } from "react-native";
import { Icon, Surface, Text, TouchableRipple } from "react-native-paper";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import type { CompositeScreenProps } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { MainTabParams, RootStackParams } from "../../App";
import { Header } from "../components";
import { IconTile } from "../components/ItemCard";
import { radius, useAppTheme } from "../theme";

type Tool = {
  title: string;
  description: string;
  icon: string;
  route:
    | "FixedPlans"
    | "Accounts"
    | "FinancialPlan"
    | "ImportStatement"
    | "ManageCategories"
    | "Settings";
  light: { background: string; icon: string };
  dark: { background: string; icon: string };
};

const tools: Tool[] = [
  {
    title: "Valores fixos",
    description: "Salário, aluguel e contas que se repetem todo mês",
    icon: "calendar-sync-outline",
    route: "FixedPlans",
    light: { background: "#E5EAFF", icon: "#2340C7" },
    dark: { background: "#2A3566", icon: "#B3C0FF" },
  },
  {
    title: "Contas",
    description: "Veja o saldo de cada conta e transfira entre elas",
    icon: "bank-outline",
    route: "Accounts",
    light: { background: "#D5F5FA", icon: "#0B6473" },
    dark: { background: "#0D4450", icon: "#7DE3F0" },
  },
  {
    title: "Limites e metas",
    description: "Acompanhe gastos por categoria e o valor guardado",
    icon: "target",
    route: "FinancialPlan",
    light: { background: "#DDF5E8", icon: "#17663D" },
    dark: { background: "#173D2A", icon: "#8FE0B4" },
  },
  {
    title: "Importar extrato bancário",
    description: "Lance as movimentações da conta pelo arquivo OFX",
    icon: "bank-transfer-in",
    route: "ImportStatement",
    light: { background: "#FFE9D9", icon: "#A3450A" },
    dark: { background: "#4A2A15", icon: "#FFBE94" },
  },
  {
    title: "Gerenciar categorias",
    description: "Crie, edite ou exclua categorias",
    icon: "shape-outline",
    route: "ManageCategories",
    light: { background: "#ECE4FF", icon: "#5B34B5" },
    dark: { background: "#33255C", icon: "#CDB8FF" },
  },
  {
    title: "Configurações",
    description: "Tema, notificações, backup e exportação",
    icon: "cog-outline",
    route: "Settings",
    light: { background: "#E6EAF5", icon: "#59617D" },
    dark: { background: "#2B3250", icon: "#AAB2CE" },
  },
];

export function ToolsScreen({
  navigation,
}: CompositeScreenProps<
  BottomTabScreenProps<MainTabParams, "Tools">,
  NativeStackScreenProps<RootStackParams>
>) {
  const { colors, dark } = useAppTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Header title="Mais" />
      <ScrollView contentContainerStyle={styles.content}>
        <Surface
          style={[styles.card, { backgroundColor: colors.brand }]}
          elevation={0}
        >
          <TouchableRipple
            borderless
            accessibilityRole="button"
            rippleColor="rgba(255,255,255,0.2)"
            style={styles.touch}
            onPress={() => navigation.navigate("Insights")}
          >
            <View style={styles.highlightContent}>
              <View style={styles.highlightTop}>
                <View style={[styles.tile, styles.highlightTile]}>
                  <Icon source="chart-box-outline" size={26} color="#FFFFFF" />
                </View>
                <Icon source="arrow-right" size={24} color="#FFFFFF" />
              </View>
              <Text variant="titleLarge" style={styles.highlightTitle}>
                Visão geral
              </Text>
              <Text variant="bodyMedium" style={styles.highlightText}>
                Veja para onde vai o seu dinheiro: gastos fixos, avulsos e no
                cartão, por categoria e mês a mês
              </Text>
            </View>
          </TouchableRipple>
        </Surface>

        {tools.map((tool) => {
          const tone = dark ? tool.dark : tool.light;
          return (
            <Surface
              key={tool.route}
              elevation={0}
              style={[
                styles.card,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.outlineVariant,
                  borderWidth: 1,
                },
              ]}
            >
              <TouchableRipple
                borderless
                accessibilityRole="button"
                style={styles.touch}
                onPress={() => navigation.navigate(tool.route)}
              >
                <View style={styles.row}>
                  <IconTile
                    icon={tool.icon}
                    background={tone.background}
                    color={tone.icon}
                  />
                  <View style={styles.text}>
                    <Text variant="titleMedium">{tool.title}</Text>
                    <Text
                      variant="bodySmall"
                      style={{ color: colors.onSurfaceVariant }}
                    >
                      {tool.description}
                    </Text>
                  </View>
                  <Icon
                    source="chevron-right"
                    size={24}
                    color={colors.onSurfaceVariant}
                  />
                </View>
              </TouchableRipple>
            </Surface>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingTop: 4, gap: 10 },
  card: { borderRadius: radius.large },
  touch: { borderRadius: radius.large },
  tile: {
    width: 48,
    height: 48,
    borderRadius: radius.medium,
    alignItems: "center",
    justifyContent: "center",
  },
  row: { flexDirection: "row", alignItems: "center", padding: 12, gap: 12 },
  text: { flex: 1, gap: 2 },
  highlightContent: { padding: 16, gap: 4 },
  highlightTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  highlightTile: { backgroundColor: "rgba(255,255,255,0.18)" },
  highlightTitle: { color: "#FFFFFF" },
  highlightText: { color: "#FFFFFF" },
});
