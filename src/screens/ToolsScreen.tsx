import { ScrollView, StyleSheet, View } from "react-native";
import {
  Icon,
  Surface,
  Text,
  TouchableRipple,
  useTheme,
} from "react-native-paper";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParams } from "../../App";

type Tool = {
  title: string;
  description: string;
  icon: string;
  route: "FinancialPlan" | "ImportStatement" | "ManageCategories";
  light: { background: string; icon: string };
  dark: { background: string; icon: string };
};

const tools: Tool[] = [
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
];

export function ToolsScreen({
  navigation,
}: NativeStackScreenProps<RootStackParams, "Tools">) {
  const { colors, dark } = useTheme();
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <Surface style={[styles.card, styles.highlight]} elevation={2}>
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
          <Surface key={tool.route} style={styles.card} elevation={1}>
            <TouchableRipple
              borderless
              accessibilityRole="button"
              style={styles.touch}
              onPress={() => navigation.navigate(tool.route)}
            >
              <View style={styles.row}>
                <View
                  style={[styles.tile, { backgroundColor: tone.background }]}
                >
                  <Icon source={tool.icon} size={26} color={tone.icon} />
                </View>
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
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  card: { borderRadius: 20 },
  touch: { borderRadius: 20 },
  tile: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  row: { flexDirection: "row", alignItems: "center", padding: 16, gap: 14 },
  text: { flex: 1, gap: 2 },
  highlight: { backgroundColor: "#1D5FE0", marginBottom: 4 },
  highlightContent: { padding: 20, gap: 6 },
  highlightTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  highlightTile: { backgroundColor: "rgba(255,255,255,0.18)" },
  highlightTitle: { color: "#FFFFFF", fontWeight: "bold" },
  highlightText: { color: "#FFFFFF" },
});
