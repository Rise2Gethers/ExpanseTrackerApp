import { refreshReminders } from "../notifications/reminders";
import React, { useCallback, useState } from "react";
import {
  View,
  StyleSheet,
  FlatList,
  Alert,
  AppState,
  Pressable,
} from "react-native";
import { Button, Icon, Text, useTheme } from "react-native-paper";
import { Header } from "../components";
import { PendingSheet } from "../components/PendingSheet";
import { TransactionRow } from "../components/TransactionRow";
import {
  listTransactions,
  removeTransaction,
  type Transaction,
} from "../database/transactions";
import {
  getForecast,
  listPendingCommitments,
  processDue,
} from "../database/planning";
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
  const [pendingOpen, setPendingOpen] = useState(false);
  const today = transactionDay(new Date());
  const [pendingCount, setPendingCount] = useState(0);

  const fetchData = useCallback(async () => {
    try {
      await processDue(database);
      const [wallet, transactions, projection, pending] = await Promise.all([
        database.getFirstAsync<{ value: number }>(
          "SELECT value FROM wallets WHERE id = 1",
        ),
        listTransactions(database, 5),
        getForecast(database),
        listPendingCommitments(database),
      ]);
      setWalletBalance(wallet?.value ?? 0);
      setEntries(transactions);
      setForecast(projection);
      setPendingCount(pending.length);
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
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Saldo registrado: ${formatCurrency(walletBalance)}. Abrir Histórico`}
                onPress={() => navigation.navigate("History")}
                android_ripple={{ color: "rgba(255,255,255,0.22)" }}
                style={({ pressed }) => [
                  styles.walletCard,
                  {
                    backgroundColor: theme.dark ? "#1E4789" : "#174791",
                    opacity: pressed ? 0.9 : 1,
                  },
                ]}
              >
                <View style={styles.walletIcon}>
                  <Icon source="wallet-outline" size={22} color="#FFFFFF" />
                </View>
                <Text variant="labelLarge" style={styles.walletLabel}>
                  Saldo registrado
                </Text>
                <Text
                  variant="displaySmall"
                  style={styles.walletValue}
                  adjustsFontSizeToFit
                  numberOfLines={1}
                >
                  {formatCurrency(walletBalance)}
                </Text>
                <View style={styles.walletLink}>
                  <Text variant="labelMedium" style={styles.walletLabel}>
                    Ver histórico
                  </Text>
                  <Icon source="arrow-right" size={15} color="#DEEAFE" />
                </View>
              </Pressable>
              <Button
                compact
                icon="bank-outline"
                style={{ alignSelf: "flex-end" }}
                onPress={() => navigation.navigate("Accounts")}
              >
                Ver contas
              </Button>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Abrir Pendências. ${pendingCount} itens aguardando confirmação`}
                onPress={() => setPendingOpen(true)}
                style={({ pressed }) => [
                  styles.pendingTrigger,
                  { opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <View
                  style={[
                    styles.pendingCircle,
                    { backgroundColor: theme.colors.primaryContainer },
                  ]}
                >
                  <Icon
                    source="calendar-check-outline"
                    size={25}
                    color={theme.colors.onPrimaryContainer}
                  />
                  {pendingCount > 0 && (
                    <View
                      style={[
                        styles.pendingBadge,
                        { backgroundColor: theme.colors.error },
                      ]}
                    >
                      <Text
                        style={[
                          styles.pendingBadgeText,
                          { color: theme.colors.onError },
                        ]}
                      >
                        {pendingCount > 99 ? "99+" : pendingCount}
                      </Text>
                    </View>
                  )}
                </View>
                <Text variant="labelLarge">Pendências</Text>
              </Pressable>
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
                          {item.due < today ? "Vencido · " : ""}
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
      {pendingOpen && (
        <PendingSheet
          onClose={() => setPendingOpen(false)}
          onChanged={fetchData}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  projection: { marginTop: 12, padding: 16, borderRadius: 16, gap: 6 },
  walletCard: {
    marginTop: 20,
    paddingHorizontal: 16,
    paddingVertical: 23,
    borderRadius: 22,
    alignItems: "center",
    gap: 5,
    overflow: "hidden",
  },
  walletIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  walletLabel: { color: "#DEEAFE", textAlign: "center" },
  walletValue: {
    width: "100%",
    color: "#FFFFFF",
    fontWeight: "700",
    textAlign: "center",
  },
  walletLink: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    marginTop: 5,
  },
  pendingTrigger: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 13,
  },
  pendingCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  pendingBadge: {
    position: "absolute",
    right: -4,
    top: -3,
    minWidth: 21,
    height: 21,
    paddingHorizontal: 4,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  pendingBadgeText: { fontSize: 11, fontWeight: "700" },
});
