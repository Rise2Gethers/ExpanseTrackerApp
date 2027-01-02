import { refreshReminders } from "../notifications/reminders";
import React, { useCallback, useState } from "react";
import { View, StyleSheet, FlatList, Alert, AppState } from "react-native";
import {
  Button,
  Icon,
  Surface,
  Text,
  TouchableRipple,
} from "react-native-paper";
import { Header } from "../components";
import { IconTile } from "../components/ItemCard";
import { radius, useAppTheme } from "../theme";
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
  relativeDay,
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
  const { colors } = useAppTheme();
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

  const receivable = forecast && forecast.income / 100;
  const payable = forecast && (forecast.expenses + forecast.cards) / 100;
  const projected =
    receivable !== undefined && payable !== undefined
      ? walletBalance + receivable - payable
      : undefined;
  const block = {
    backgroundColor: colors.surface,
    borderColor: colors.outlineVariant,
  };
  const muted = { color: colors.onSurfaceVariant };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Header
        title="Início"
        rightActionIcon="bell-outline"
        rightActionLabel="Notificações"
        onRightActionPress={() => navigation.navigate("Notifications")}
      />
      <FlatList
        data={entries}
        ListHeaderComponent={
          <View style={styles.summary}>
            <View style={[styles.wallet, { backgroundColor: colors.brand }]}>
              <TouchableRipple
                accessibilityRole="button"
                accessibilityLabel={`Saldo total: ${formatCurrency(walletBalance)}. Ver contas`}
                rippleColor="rgba(255,255,255,0.2)"
                style={styles.walletTop}
                onPress={() => navigation.navigate("Accounts")}
              >
                <View>
                  <View style={styles.between}>
                    <Text
                      variant="labelLarge"
                      style={{ color: colors.onBrandMuted }}
                    >
                      Saldo total
                    </Text>
                    <View style={styles.link}>
                      <Text
                        variant="labelMedium"
                        style={{ color: colors.onBrandMuted }}
                      >
                        Ver contas
                      </Text>
                      <Icon
                        source="chevron-right"
                        size={18}
                        color={colors.onBrandMuted}
                      />
                    </View>
                  </View>
                  <Text
                    variant="displaySmall"
                    adjustsFontSizeToFit
                    numberOfLines={1}
                    style={[styles.numbers, { color: colors.onBrand }]}
                  >
                    {formatCurrency(walletBalance)}
                  </Text>
                </View>
              </TouchableRipple>
              <View style={styles.walletBottom}>
                {[
                  { label: "A receber no mês", value: receivable },
                  { label: "A pagar no mês", value: payable },
                ].map(({ label, value }, index) => (
                  <View
                    key={label}
                    style={[
                      styles.walletPart,
                      index > 0 && {
                        borderLeftWidth: 1,
                        borderLeftColor: colors.brandLine,
                        paddingLeft: 14,
                      },
                    ]}
                  >
                    <Text
                      variant="bodySmall"
                      style={{ color: colors.onBrandMuted }}
                    >
                      {label}
                    </Text>
                    <Text
                      variant="titleMedium"
                      adjustsFontSizeToFit
                      numberOfLines={1}
                      style={[styles.numbers, { color: colors.onBrand }]}
                    >
                      {value === undefined ? "—" : formatCurrency(value)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            {pendingCount > 0 && (
              <TouchableRipple
                borderless
                accessibilityRole="button"
                onPress={() => setPendingOpen(true)}
                style={[
                  styles.pending,
                  { backgroundColor: colors.warningContainer },
                ]}
              >
                <View style={styles.pendingRow}>
                  <Icon
                    source="alert"
                    size={20}
                    color={colors.onWarningContainer}
                  />
                  <Text
                    variant="labelLarge"
                    style={{ flex: 1, color: colors.onWarningContainer }}
                  >
                    {pendingCount === 1
                      ? "1 pendência para confirmar"
                      : `${pendingCount} pendências para confirmar`}
                  </Text>
                  <Icon
                    source="chevron-right"
                    size={20}
                    color={colors.onWarningContainer}
                  />
                </View>
              </TouchableRipple>
            )}

            {forecast && projected !== undefined && (
              <Surface elevation={0} style={[styles.block, block]}>
                <View style={styles.between}>
                  <Text variant="titleSmall" style={{ flex: 1 }}>
                    Previsto para o fim do mês
                  </Text>
                  <Text
                    variant="titleMedium"
                    style={[
                      styles.numbers,
                      projected < 0 && { color: colors.error },
                    ]}
                  >
                    {formatCurrency(projected)}
                  </Text>
                </View>
                <Text variant="bodySmall" style={muted}>
                  Despesas fixas {formatCurrency(forecast.expenses / 100)} ·
                  Parcelas de cartão {formatCurrency(forecast.cards / 100)}
                </Text>
                {forecast.minimum < 0 && (
                  <Text variant="bodySmall" style={muted}>
                    Menor saldo previsto:{" "}
                    {formatCurrency(walletBalance + forecast.minimum / 100)} em{" "}
                    {displayDay(forecast.minimumDay)}
                  </Text>
                )}
              </Surface>
            )}

            {!!forecast?.upcoming.length && (
              <>
                <Text variant="titleMedium" style={styles.section}>
                  Próximos compromissos
                </Text>
                <Surface elevation={0} style={[styles.block, block]}>
                  {forecast.upcoming.slice(0, 3).map((item) => {
                    const income = item.cents > 0;
                    const late = item.due < today;
                    return (
                      <View
                        key={`${item.kind}:${item.id}`}
                        style={styles.commitment}
                      >
                        <IconTile
                          icon={
                            item.kind === "installment"
                              ? "credit-card-outline"
                              : "calendar-sync-outline"
                          }
                          tone={income ? "income" : "neutral"}
                        />
                        <View style={{ flex: 1 }}>
                          <Text variant="titleSmall" numberOfLines={1}>
                            {item.description.replace(/^\[Fixo\] /, "")}
                          </Text>
                          <Text
                            variant="bodySmall"
                            style={late ? { color: colors.error } : muted}
                          >
                            {late ? "Vencido · " : ""}
                            {item.due > today
                              ? displayDay(item.due)
                              : relativeDay(item.due, today)}
                          </Text>
                        </View>
                        <Text
                          variant="titleSmall"
                          style={[
                            styles.numbers,
                            income && { color: colors.income },
                          ]}
                        >
                          {income ? "+ " : ""}
                          {formatCurrency(Math.abs(item.cents) / 100)}
                        </Text>
                      </View>
                    );
                  })}
                </Surface>
              </>
            )}
            <View style={[styles.between, styles.section]}>
              <Text variant="titleMedium">Últimos lançamentos</Text>
              <Button compact onPress={() => navigation.navigate("History")}>
                Ver todos
              </Button>
            </View>
          </View>
        }
        keyExtractor={(item) => String(item.entry.id)}
        renderItem={({ item, index }) => (
          <TransactionRow
            showDate
            first={index === 0}
            last={index === entries.length - 1}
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
        contentContainerStyle={styles.content}
        style={{ flex: 1 }}
      />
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
  content: { paddingHorizontal: 16, paddingBottom: 20 },
  summary: { gap: 10 },
  wallet: { borderRadius: radius.large, overflow: "hidden" },
  walletTop: { padding: 16, paddingBottom: 12 },
  walletBottom: {
    flexDirection: "row",
    gap: 14,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  walletPart: { flex: 1 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  link: { flexDirection: "row", alignItems: "center" },
  numbers: { fontVariant: ["tabular-nums"] },
  pending: { borderRadius: radius.medium },
  pendingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
  },
  block: {
    padding: 12,
    gap: 4,
    borderRadius: radius.large,
    borderWidth: 1,
  },
  section: { marginTop: 8 },
  commitment: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 4,
  },
});
