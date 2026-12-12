import { ScrollView, StyleSheet } from "react-native";
import { List, Surface } from "react-native-paper";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParams } from "../../App";

export function ToolsScreen({
  navigation,
}: NativeStackScreenProps<RootStackParams, "Tools">) {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Surface style={styles.card}>
        <List.Item
          title="Visão geral"
          description="Gastos fixos, avulsos e no cartão, categorias e evolução"
          left={(props) => <List.Icon {...props} icon="chart-box-outline" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          onPress={() => navigation.navigate("Insights")}
        />
        <List.Item
          title="Limites e metas"
          description="Acompanhe gastos por categoria e o valor guardado"
          left={(props) => <List.Icon {...props} icon="target" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          onPress={() => navigation.navigate("FinancialPlan")}
        />
        <List.Item
          title="Gerenciar categorias"
          description="Crie, edite ou exclua categorias"
          left={(props) => <List.Icon {...props} icon="shape-outline" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          onPress={() => navigation.navigate("ManageCategories")}
        />
      </Surface>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16 },
  card: { borderRadius: 16 },
});
