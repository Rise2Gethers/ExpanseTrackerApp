import { refreshReminders } from "../notifications/reminders";
import { useCallback, useMemo, useRef, useState } from "react";
import { Alert, FlatList, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Searchbar,
  SegmentedButtons,
  Surface,
  Text,
  useTheme,
} from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import { processDue } from "../database/planning";
import { useSQLiteContext } from "expo-sqlite";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import type { CompositeScreenProps } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { MainTabParams, RootStackParams } from "../../App";
import { Header } from "../components";
import { DateRangeFields } from "../components/DateRangeFields";
import { TransactionRow } from "../components/TransactionRow";
import {
  listTransactions,
  removeTransactions,
  type Transaction,
} from "../database/transactions";
import {
  formatTransactionDate,
  matchesRange,
  transactionDay,
  type DateRange,
} from "../utils/transactionDates";

const emptyRange: DateRange = { start: "", end: "" };
const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export function HistoryScreen({
  navigation,
}: CompositeScreenProps<
  BottomTabScreenProps<MainTabParams, "History">,
  NativeStackScreenProps<RootStackParams>
>) {
  const theme = useTheme();
  const database = useSQLiteContext();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(
    "loading",
  );
  const [search, setSearch] = useState("");
  const [range, setRange] = useState<DateRange>(emptyRange);
  const [type, setType] = useState("all");
  const [showFilters, setShowFilters] = useState(false);
  const [selected, setSelected] = useState<Set<number> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deleteLock = useRef(false);
  const rangeInvalid = !!range.start && !!range.end && range.start > range.end;

  useFocusEffect(
    useCallback(() => {
      if (rangeInvalid) return;
      let active = true;
      setStatus((current) => (current === "loaded" ? current : "loading"));
      processDue(database)
        .then(() => listTransactions(database, undefined, range))
        .then((result) => {
          if (!active) return;
          setTransactions(result);
          setStatus("loaded");
        })
        .catch((error) => {
          console.error("Erro ao carregar o histórico:", error);
          if (active)
            setStatus((current) => (current === "loaded" ? current : "error"));
        });
      return () => {
        active = false;
      };
    }, [database, range, rangeInvalid]),
  );

  // Texto de busca montado uma vez por carregamento, não a cada tecla digitada.
  const searchable = useMemo(
    () =>
      transactions.map((transaction) => {
        const { entry, categoryName, transfer, accountName } = transaction;
        const text = normalize(
          [
            transfer ? "Transferência" : (categoryName ?? "Sem categoria"),
            accountName,
            entry.description,
            formatTransactionDate(entry.date),
            transactionDay(entry.date),
            (transfer ? transfer.cents / 100 : entry.value)
              .toFixed(2)
              .replace(".", ","),
          ].join(" "),
        );
        return { transaction, text };
      }),
    [transactions],
  );

  const filtered = useMemo(() => {
    if (rangeInvalid) return [];
    const terms = normalize(search.trim()).split(/\s+/).filter(Boolean);
    return searchable
      .filter(({ transaction: { entry, transfer }, text }) => {
        if (!matchesRange(entry.date, range)) return false;
        if (transfer && type !== "all") return false;
        if (type === "income" && entry.value < 0) return false;
        if (type === "expense" && entry.value >= 0) return false;
        return terms.every((term) => text.includes(term));
      })
      .map(({ transaction }) => transaction);
  }, [range, rangeInvalid, search, searchable, type]);

  function toggleSelection(id: number) {
    if (deleteLock.current) return;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function confirmDelete() {
    if (!selected?.size || deleteLock.current) return;
    const ids = [...selected];
    const linked = transactions.some(
      ({ entry, origin }) =>
        origin && origin.kind !== "opening" && selected.has(entry.id),
    );
    const scheduled = transactions.some(
      ({ entry }) =>
        selected.has(entry.id) &&
        /^\[(Fixo|Pagamento cartão|Antecipação cartão)\]/.test(
          entry.description,
        ),
    );
    const count =
      ids.length === 1 ? "1 lançamento" : `${ids.length} lançamentos`;
    Alert.alert(
      `Excluir ${count}?`,
      linked
        ? "Os compromissos vinculados voltarão a ficar pendentes."
        : scheduled
          ? "O saldo será atualizado. As programações e parcelas mantêm suas baixas."
          : "O saldo será atualizado automaticamente.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: async () => {
            if (deleteLock.current) return;
            deleteLock.current = true;
            setDeleting(true);
            try {
              await removeTransactions(database, ids);
              refreshReminders(database);
              const deleted = new Set(ids);
              setTransactions((current) =>
                current.filter(({ entry }) => !deleted.has(entry.id)),
              );
              setSelected(null);
            } catch (error) {
              console.error("Erro ao excluir lançamentos:", error);
              Alert.alert("Erro", "Não foi possível excluir os lançamentos.");
            } finally {
              deleteLock.current = false;
              setDeleting(false);
            }
          },
        },
      ],
    );
  }

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: theme.dark ? "#111D30" : "#EAF3FF" },
      ]}
    >
      <Header
        title="Histórico"
        showBackButton
        onBackPress={() => navigation.navigate("Dashboard")}
        rightActionIcon="menu"
        onRightActionPress={() => navigation.navigate("Tools")}
        backgroundColor={theme.dark ? "#182943" : "#D6E8FF"}
      />
      <Surface style={styles.filters}>
        <Searchbar
          placeholder="Buscar categoria, descrição ou data"
          accessibilityLabel="Buscar no histórico"
          value={search}
          onChangeText={(value) => {
            setSearch(value);
            setSelected(null);
          }}
          editable={!deleting}
        />
        <View style={styles.actions}>
          <Button
            compact
            icon="filter-variant"
            disabled={deleting}
            onPress={() => setShowFilters(!showFilters)}
          >
            Filtros
          </Button>
          {selected === null ? (
            <Button
              compact
              icon="checkbox-multiple-marked-outline"
              disabled={!filtered.length || status !== "loaded"}
              onPress={() => setSelected(new Set())}
            >
              Selecionar
            </Button>
          ) : (
            <Button
              compact
              disabled={deleting}
              onPress={() => setSelected(null)}
            >
              Cancelar seleção
            </Button>
          )}
        </View>
        {showFilters && (
          <>
            <DateRangeFields
              range={range}
              onChange={(next) => {
                setRange(next);
                setSelected(null);
              }}
              disabled={deleting}
            />
            <SegmentedButtons
              value={type}
              onValueChange={(next) => {
                setType(next);
                setSelected(null);
              }}
              buttons={[
                { value: "all", label: "Todos", disabled: deleting },
                { value: "income", label: "Receitas", disabled: deleting },
                { value: "expense", label: "Despesas", disabled: deleting },
              ]}
            />
            {rangeInvalid && (
              <Text style={{ color: theme.colors.error }}>
                A data final deve ser igual ou posterior à inicial.
              </Text>
            )}
            <Button
              compact
              disabled={deleting}
              onPress={() => {
                setRange(emptyRange);
                setType("all");
                setSearch("");
                setSelected(null);
              }}
            >
              Limpar filtros
            </Button>
          </>
        )}
        {selected !== null && (
          <View style={styles.actions}>
            <Button
              compact
              disabled={deleting || !filtered.length}
              onPress={() =>
                setSelected(new Set(filtered.map(({ entry }) => entry.id)))
              }
            >
              Selecionar todos
            </Button>
            <Button
              compact
              icon="trash-can-outline"
              textColor={theme.colors.error}
              loading={deleting}
              disabled={deleting || !selected.size}
              onPress={confirmDelete}
            >
              Excluir ({selected.size})
            </Button>
          </View>
        )}
      </Surface>
      {status === "loading" ? (
        <ActivityIndicator style={styles.feedback} />
      ) : status === "error" ? (
        <Text style={styles.feedback}>
          Não foi possível carregar o histórico.
        </Text>
      ) : (
        <FlatList
          data={filtered}
          extraData={selected}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          keyExtractor={({ entry }) => String(entry.id)}
          renderItem={({ item }) => (
            <TransactionRow
              transaction={item}
              selected={selected?.has(item.entry.id)}
              onPress={
                selected === null
                  ? () =>
                      navigation.navigate("TransactionDetails", {
                        id: item.entry.id,
                      })
                  : () => toggleSelection(item.entry.id)
              }
              onLongPress={() => toggleSelection(item.entry.id)}
            />
          )}
          ListEmptyComponent={
            <Text>
              {transactions.length
                ? "Nenhum lançamento corresponde aos filtros."
                : "Nenhum lançamento registrado."}
            </Text>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  filters: { margin: 12, padding: 10, gap: 8, borderRadius: 16 },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  list: { paddingHorizontal: 12, paddingBottom: 20 },
  feedback: { textAlign: "center", marginTop: 24 },
});
