import { useCallback, useState } from "react";
import { FlatList, View } from "react-native";
import { ActivityIndicator, Text, useTheme } from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { Header } from "../components";
import { TransactionRow } from "../components/TransactionRow";
import { listTransactions, type Transaction } from "../database/transactions";

export function HistoryScreen() {
  const theme = useTheme();
  const database = useSQLiteContext();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(
    "loading",
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setStatus("loading");
      listTransactions(database)
        .then((result) => {
          if (!active) return;
          setTransactions(result);
          setStatus("loaded");
        })
        .catch((error) => {
          console.error("Erro ao carregar o histórico:", error);
          if (active) setStatus("error");
        });
      return () => {
        active = false;
      };
    }, [database]),
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Header title="Histórico" showBackButton={false} />
      {status === "loading" ? (
        <ActivityIndicator style={{ marginTop: 24 }} />
      ) : status === "error" ? (
        <Text style={{ textAlign: "center", marginTop: 24 }}>
          Não foi possível carregar o histórico.
        </Text>
      ) : (
        <FlatList
          data={transactions}
          contentContainerStyle={{ padding: 20 }}
          keyExtractor={({ entry }) => String(entry.id)}
          renderItem={({ item }) => <TransactionRow transaction={item} />}
          ListEmptyComponent={<Text>Nenhum lançamento registrado.</Text>}
        />
      )}
    </View>
  );
}
