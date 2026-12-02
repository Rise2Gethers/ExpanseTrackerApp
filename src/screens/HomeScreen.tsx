import { refreshReminders } from "../notifications/reminders";
import React, { useCallback, useState } from "react";
import { View, StyleSheet, FlatList, Alert, AppState } from "react-native";
import { Button, Text, useTheme } from "react-native-paper";
import { Header } from "../components";
import { TransactionRow } from "../components/TransactionRow";
import {
  listTransactions,
  removeTransaction,
  type Transaction,
} from "../database/transactions";
import { getForecast, processDue } from "../database/planning";
import {
  displayDay,
  formatCurrency,
  transactionDay,
} from "../utils/transactionDates";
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
  const [forecast, setForecast] =
    useState<Awaited<ReturnType<typeof getForecast>>>();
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
    const linked = transaction.origin && transaction.origin.kind !== "opening";
    Alert.alert(
      linked ? "Desfazer confirmação?" : "Remover lançamento",
      linked
        ? "O compromisso voltará a ficar pendente."
        : scheduled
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
              refreshReminders(database);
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
                  Saldo registrado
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
              {!loadError && forecast && (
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
                    Até o fim do mês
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
                  {forecast.minimum < 0 && (
                    <Text style={{ color: theme.colors.onPrimaryContainer }}>
                      Menor saldo previsto:{" "}
                      {formatCurrency(walletBalance + forecast.minimum / 100)}{" "}
                      em {displayDay(forecast.minimumDay)}
                    </Text>
                  )}
                  <Button
                    mode="contained-tonal"
                    icon="calendar-check-outline"
                    onPress={() => navigation.navigate("Commitments")}
                  >
                    Ver compromissos
                  </Button>
                </View>
              )}
              {!!forecast?.upcoming.length && (
                <View
                  style={[
                    styles.projection,
                    { backgroundColor: theme.colors.surface },
                  ]}
                >
                  <Text variant="titleMedium">Próximos compromissos</Text>
                  {forecast.upcoming.slice(0, 3).map((item) => (
                    <View
                      key={`${item.kind}:${item.id}`}
                      style={{
                        flexDirection: "row",
                        gap: 10,
                        alignItems: "center",
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text numberOfLines={1}>
                          {item.description.replace(/^\[Fixo\] /, "")}
                        </Text>
                        <Text variant="bodySmall">
                          {item.due < transactionDay(new Date())
                            ? "Vencido · "
                            : ""}
                          {displayDay(item.due)}
                        </Text>
                      </View>
                      <Text variant="labelLarge">
                        {formatCurrency(item.cents / 100)}
                      </Text>
                    </View>
                  ))}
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
