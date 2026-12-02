import React, { useCallback, useState } from "react";
import { View, StyleSheet, FlatList, Alert, AppState } from "react-native";
import { Text, useTheme } from "react-native-paper";
import { Header } from "../components";
import { TransactionRow } from "../components/TransactionRow";
import {
  listTransactions,
  removeTransaction,
  type Transaction,
} from "../database/transactions";
import { getForecast, processDue } from "../database/planning";
import { formatCurrency } from "../utils/transactionDates";
import { useSQLiteContext } from "expo-sqlite";
import type { MainTabParams, RootStackParams } from "../../App";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  useFocusEffect,
  type CompositeScreenProps,
} from "@react-navigation/native";

export function HomeScreen({
  navigation,
}: CompositeScreenProps<
  BottomTabScreenProps<MainTabParams, "Dashboard">,
  NativeStackScreenProps<RootStackParams>
>) {
  const theme = useTheme();
  const database = useSQLiteContext();
  const [entries, setEntries] = useState<Transaction[]>([]);
  const [walletBalance, setWalletBalance] = useState(0);
  const [forecast, setForecast] = useState({
    income: 0,
    expenses: 0,
    cards: 0,
  });
  const [loadError, setLoadError] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      await processDue(database);
      const [wallet, transactions, projection] = await Promise.all([
        database.getFirstAsync<{ value: number }>(
          "SELECT value FROM wallets WHERE id = 1",
        ),
        listTransactions(database, 5),
        getForecast(database),
      ]);
      setWalletBalance(wallet?.value ?? 0);
      setEntries(transactions);
      setForecast(projection);
      setLoadError(false);
    } catch (error) {
      console.error("Erro ao buscar dados:", error);
      setLoadError(true);
    }
  }, [database]);

  function remove(transaction: Transaction) {
    const { id, description } = transaction.entry;
    const scheduled = /^\[(Fixo|Pagamento cartão|Antecipação cartão)\]/.test(
      description,
    );
    Alert.alert(
      "Remover lançamento",
      scheduled
        ? "O saldo será atualizado. A programação ou parcela mantém sua baixa."
        : "Deseja remover este lançamento?",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Remover",
          style: "destructive",
          onPress: async () => {
            try {
              await removeTransaction(database, id);
              await fetchData();
            } catch (error) {
              console.error("Erro ao remover:", error);
              Alert.alert("Erro", "Não foi possível remover o lançamento.");
            }
          },
        },
      ],
    );
  }

  useFocusEffect(
    useCallback(() => {
      void fetchData();
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") void fetchData();
      });
      const timer = setInterval(() => {
        if (AppState.currentState === "active") void fetchData();
      }, 60_000);
      return () => {
        subscription.remove();
        clearInterval(timer);
      };
    }, [fetchData]),
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Header
        title="Resumo"
        showBackButton={false}
        leftActionIcon="menu"
        leftActionLabel="Ferramentas"
        onLeftActionPress={() => navigation.navigate("Tools")}
        rightActionIcon="cog"
        onRightActionPress={() => navigation.navigate("Settings")}
      />

      <View style={{ flex: 1, paddingHorizontal: 24, paddingBottom: 8 }}>
        <FlatList
          data={entries}
          ListHeaderComponent={
            <>
              {" "}
              {/* Wallet como TEXT, não TextInput — bug #2 do backlog resolvido */}
              <View
                style={[
                  styles.walletCard,
                  { backgroundColor: theme.colors.surface },
                ]}
              >
                <Text
                  variant="labelMedium"
                  style={{ color: theme.colors.onSurfaceVariant }}
                >
                  Saldo atual
                </Text>
                <Text
                  variant="headlineLarge"
                  style={{
                    fontWeight: "bold",
                    color: walletBalance >= 0 ? "#27AE60" : theme.colors.error,
                    marginTop: 4,
                  }}
                >
                  {walletBalance < 0 ? "-" : ""}R${" "}
                  {Math.abs(walletBalance).toFixed(2).replace(".", ",")}
                </Text>
              </View>
              {!loadError && (
                <View
                  style={[
                    styles.projection,
                    { backgroundColor: theme.colors.primaryContainer },
                  ]}
                >
                  <Text
                    variant="titleMedium"
                    style={{ color: theme.colors.onPrimaryContainer }}
                  >
                    Previsão até o fim do mês
                  </Text>
                  <Text style={{ color: theme.colors.onPrimaryContainer }}>
                    A receber · {formatCurrency(forecast.income / 100)}
                  </Text>
                  <Text style={{ color: theme.colors.onPrimaryContainer }}>
                    Despesas fixas · {formatCurrency(forecast.expenses / 100)}
                  </Text>
                  <Text style={{ color: theme.colors.onPrimaryContainer }}>
                    Parcelas de cartão · {formatCurrency(forecast.cards / 100)}
                  </Text>
                  <Text
                    variant="titleMedium"
                    style={{ color: theme.colors.onPrimaryContainer }}
                  >
                    Saldo projetado ·{" "}
                    {formatCurrency(
                      walletBalance +
                        (forecast.income - forecast.expenses - forecast.cards) /
                          100,
                    )}
                  </Text>
                </View>
              )}
              <Text
                variant="titleLarge"
                style={{
                  fontWeight: "bold",
                  color: theme.colors.onBackground,
                  marginVertical: 20,
                }}
              >
                Últimos lançamentos
              </Text>
            </>
          }
          keyExtractor={(item) => String(item.entry.id)}
          renderItem={({ item }) => (
            <TransactionRow
              transaction={item}
              onPress={() =>
                navigation.navigate("TransactionDetails", { id: item.entry.id })
              }
              onLongPress={() => remove(item)}
            />
          )}
          ListEmptyComponent={
            <Text style={{ textAlign: "center", marginTop: 40 }}>
              {loadError
                ? "Não foi possível carregar os lançamentos."
                : "Nenhum lançamento ainda. Toque em + para começar."}
            </Text>
          }
          contentContainerStyle={{ paddingBottom: 12 }}
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  projection: { marginTop: 12, padding: 16, borderRadius: 16, gap: 6 },
  walletCard: {
    marginTop: 32,
    marginBottom: 8,
    padding: 24,
    borderRadius: 20,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
  },
});
