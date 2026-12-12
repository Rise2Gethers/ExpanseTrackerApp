import { useCallback, useMemo, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { ActivityIndicator, Surface, Text, useTheme } from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import { processDue } from "../database/planning";
import { useSQLiteContext } from "expo-sqlite";
import { DateRangeFields } from "../components/DateRangeFields";
import { listTransactions, type Transaction } from "../database/transactions";
import { summarizeCashFlow } from "../utils/cashFlow";
import {
  displayDay,
  formatCurrency,
  transactionDay,
  type DateRange,
} from "../utils/transactionDates";

function initialRange(): DateRange {
  const end = transactionDay(new Date());
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 29);
  return { start: start.toISOString().slice(0, 10), end };
}

function CashFlowBar({
  label,
  cents,
  peak,
  color,
}: {
  label: string;
  cents: number;
  peak: number;
  color: string;
}) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${formatCurrency(cents / 100)}`}
      style={styles.barRow}
    >
      <View style={styles.barLabel}>
        <Text variant="labelMedium">{label}</Text>
        <Text variant="labelMedium">{formatCurrency(cents / 100)}</Text>
      </View>
      <View style={styles.track}>
        <View
          style={[
            styles.bar,
            {
              backgroundColor: color,
              width: `${peak ? (cents / peak) * 100 : 0}%`,
            },
          ]}
        />
      </View>
    </View>
  );
}

export function CashFlowScreen() {
  const database = useSQLiteContext();
  const theme = useTheme();
  const [range, setRange] = useState(initialRange);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(
    "loading",
  );
  const invalidRange = range.start > range.end;

  useFocusEffect(
    useCallback(() => {
      if (invalidRange) return;
      let active = true;
      setStatus("loading");
      processDue(database)
        .then(() => listTransactions(database, undefined, range))
        .then((rows) => {
          if (!active) return;
          setTransactions(rows);
          setStatus("loaded");
        })
        .catch((error) => {
          console.error("Erro ao carregar movimentação:", error);
          if (active) setStatus("error");
        });
      return () => {
        active = false;
      };
    }, [database, range, invalidRange]),
  );

  const chart = useMemo(
    () => summarizeCashFlow(transactions, range),
    [range, transactions],
  );
  const incomeColor = theme.dark ? "#78D7A0" : "#17663D";
  const expenseColor = theme.colors.error;
  const visible = status === "loaded" && !invalidRange;

  return (
    <FlatList
      data={visible ? chart.series : []}
      keyboardShouldPersistTaps="handled"
      keyExtractor={({ key }) => key}
      contentContainerStyle={styles.content}
      ListHeaderComponent={
        <Surface style={styles.card}>
          <Text variant="titleMedium">Período</Text>
          <DateRangeFields range={range} onChange={setRange} />
          {invalidRange && (
            <Text style={{ color: expenseColor }}>
              A data final deve ser igual ou posterior à inicial.
            </Text>
          )}
          {status === "loading" && <ActivityIndicator />}
          {status === "error" && (
            <Text>Não foi possível carregar o gráfico.</Text>
          )}
          {visible && (
            <>
              <Text style={{ color: incomeColor }}>
                Receitas · {formatCurrency(chart.income / 100)}
              </Text>
              <Text style={{ color: expenseColor }}>
                Despesas · {formatCurrency(chart.expenses / 100)}
              </Text>
              <Text>
                Saldo do período ·{" "}
                {formatCurrency((chart.income - chart.expenses) / 100)}
              </Text>
              {!!chart.series.length && (
                <Text variant="labelMedium">
                  {chart.monthly ? "Valores por mês" : "Valores por dia"}
                </Text>
              )}
            </>
          )}
        </Surface>
      }
      ListEmptyComponent={
        visible ? <Text>Nenhum lançamento no período.</Text> : undefined
      }
      renderItem={({ item }) => (
        <Surface style={styles.card}>
          <Text variant="titleSmall">{displayDay(item.key)}</Text>
          <CashFlowBar
            label="Receitas"
            cents={item.income}
            peak={chart.peak}
            color={incomeColor}
          />
          <CashFlowBar
            label="Despesas"
            cents={item.expenses}
            peak={chart.peak}
            color={expenseColor}
          />
        </Surface>
      )}
    />
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  card: { padding: 14, gap: 8, borderRadius: 14 },
  barRow: { gap: 4 },
  barLabel: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  track: { height: 10 },
  bar: { height: "100%", borderRadius: 5 },
});
