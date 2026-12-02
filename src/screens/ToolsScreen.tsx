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
          title="Compromissos"
          description="Confirme pagamentos e recebimentos"
          left={(props) => (
            <List.Icon {...props} icon="calendar-check-outline" />
          )}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          onPress={() => navigation.navigate("Commitments")}
        />
        <List.Item
          title="Valores fixos"
          description="Programe receitas e despesas mensais"
          left={(props) => <List.Icon {...props} icon="calendar-sync" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          onPress={() => navigation.navigate("FixedPlans")}
        />
        <List.Item
          title="Cartões de crédito"
          description="Gerencie compras, parcelas e antecipações"
          left={(props) => <List.Icon {...props} icon="credit-card-outline" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          onPress={() => navigation.navigate("CreditCards")}
        />
        <List.Item
          title="Gráfico de receitas e despesas"
          description="Compare os valores por período"
          left={(props) => <List.Icon {...props} icon="chart-bar" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          onPress={() => navigation.navigate("CashFlow")}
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
