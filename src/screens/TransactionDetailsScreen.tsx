import { useEffect, useState } from "react";
import { ScrollView, StyleSheet } from "react-native";
import {
  ActivityIndicator,
  Icon,
  Surface,
  Text,
  useTheme,
} from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { getTransaction, type Transaction } from "../database/transactions";
import {
  formatCurrency,
  formatTransactionDate,
} from "../utils/transactionDates";
import type { RootStackParams } from "../../App";

export function TransactionDetailsScreen({
  route,
}: NativeStackScreenProps<RootStackParams, "TransactionDetails">) {
  const database = useSQLiteContext();
  const theme = useTheme();
  const [transaction, setTransaction] = useState<Transaction>();
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const { id } = route.params;

  useEffect(() => {
    let active = true;
    getTransaction(database, id)
      .then((result) => {
        if (!active) return;
        setTransaction(result);
        setStatus("ready");
      })
      .catch((error) => {
        console.error("Erro ao carregar lançamento:", error);
        if (active) setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [database, id]);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {status === "loading" && <ActivityIndicator />}
      {status === "error" && (
        <Text>Não foi possível carregar o lançamento.</Text>
      )}
      {status === "ready" &&
        (transaction ? (
          <Surface style={styles.card}>
            <Icon
              source={transaction.icon ?? "dots-horizontal"}
              size={30}
              color={theme.colors.primary}
            />
            <Text variant="titleLarge">
              {transaction.categoryName ?? "Sem categoria"}
            </Text>
            <Text variant="headlineMedium">
              {formatCurrency(transaction.entry.value)}
            </Text>
            <Text>
              {transaction.entry.value >= 0 ? "Receita" : "Despesa"} ·{" "}
              {formatTransactionDate(transaction.entry.date)}
            </Text>
            <Text variant="labelLarge">Descrição</Text>
            <Text selectable>
              {transaction.entry.description.trim() || "Sem descrição"}
            </Text>
          </Surface>
        ) : (
          <Text>Lançamento não encontrado.</Text>
        ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20 },
  card: { padding: 20, gap: 10, borderRadius: 18 },
});
