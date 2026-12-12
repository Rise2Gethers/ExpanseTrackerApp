import { useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Chip,
  Divider,
  Icon,
  SegmentedButtons,
  Surface,
  Text,
  useTheme,
} from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParams } from "../../App";
import { DateRangeFields } from "../components/DateRangeFields";
import { accountChoices } from "../database/accounts";
import {
  listCategoryBudgets,
  type CategoryBudget,
} from "../database/budgetGoals";
import { processDue } from "../database/planning";
import { listTransactions, type Transaction } from "../database/transactions";
import {
  change,
  kindLabels,
  loadRange,
  noFilters,
  periodLabels,
  periodRange,
  summarizeInsights,
  type CategoryInsight,
  type InsightFilters,
  type PeriodPreset,
  type SpendingKind,
} from "../utils/insights";
import {
  displayDay,
  formatCurrency,
  transactionDay,
  type DateRange,
} from "../utils/transactionDates";

// Cores dos gráficos, validadas para daltonismo e contraste nos dois temas.
// Os textos usam sempre as cores de texto do tema, nunca a cor da série.
const chartColors = {
  light: {
    fixed: "#257de0",
    single: "#f47230",
    card: "#00b894",
    income: "#17663D",
    expense: "#FF5252",
    rank: "#257de0",
  },
  dark: {
    fixed: "#338ced",
    single: "#e76624",
    card: "#00a888",
    income: "#2E9E5E",
    expense: "#FF5252",
    rank: "#338ced",
  },
};

const kinds: SpendingKind[] = ["fixed", "single", "card"];
const presets = Object.keys(periodLabels) as PeriodPreset[];
const money = (cents: number) => formatCurrency(cents / 100);
const percent = (value: number) =>
  `${(value * 100).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`;
const monthShort = new Intl.DateTimeFormat("pt-BR", {
  month: "short",
  timeZone: "UTC",
});
const monthLong = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const monthName = (month: string, format: Intl.DateTimeFormat) =>
  format.format(new Date(`${month}-15T12:00:00Z`)).replace(".", "");

type Option = { id: number | null; name: string };

function toggle<T>(list: T[], value: T) {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

export function InsightsScreen({
  navigation,
}: NativeStackScreenProps<RootStackParams, "Insights">) {
  const db = useSQLiteContext();
  const theme = useTheme();
  const colors = theme.dark ? chartColors.dark : chartColors.light;
  const muted = theme.colors.onSurfaceVariant;

  const [preset, setPreset] = useState<PeriodPreset | "custom">("month");
  const [custom, setCustom] = useState<DateRange>(() =>
    periodRange("month", transactionDay(new Date())),
  );
  const range =
    preset === "custom"
      ? custom
      : periodRange(preset, transactionDay(new Date()));
  const invalidRange = !range.start || !range.end || range.start > range.end;

  const [filters, setFilters] = useState<InsightFilters>(noFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [side, setSide] = useState<"expenses" | "income">("expenses");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);

  const [data, setData] = useState<{
    transactions: Transaction[];
    categories: Option[];
    accounts: Option[];
    budgets: CategoryBudget[];
  }>();
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(
    "loading",
  );

  useFocusEffect(
    useCallback(() => {
      if (invalidRange) return;
      let active = true;
      setStatus("loading");
      processDue(db)
        .then(() =>
          Promise.all([
            listTransactions(db, undefined, loadRange(range)),
            db.getAllAsync<Option>(
              "SELECT id, name FROM categories ORDER BY name COLLATE NOCASE",
            ),
            accountChoices(db),
            listCategoryBudgets(db, range.end.slice(0, 7)),
          ]),
        )
        .then(([transactions, categories, accounts, budgets]) => {
          if (!active) return;
          setData({ transactions, categories, accounts, budgets });
          setStatus("loaded");
        })
        .catch((error) => {
          console.error("Erro ao carregar a visão geral:", error);
          if (active) setStatus("error");
        });
      return () => {
        active = false;
      };
      // range é recalculado a cada render; as datas são a dependência real.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [db, range.start, range.end, invalidRange]),
  );

  const insights = useMemo(
    () =>
      data && !invalidRange
        ? summarizeInsights(data.transactions, range, filters)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, range.start, range.end, invalidRange, filters],
  );

  const filterCount =
    filters.categories.length + filters.accounts.length + filters.kinds.length;
  const categoryOptions: Option[] = [
    ...(data?.categories ?? []),
    { id: null, name: "Sem categoria" },
  ];

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      style={{ backgroundColor: theme.colors.background }}
    >
      {/* ── Período e filtros ─────────────────────────────────────────── */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {presets.map((item) => (
          <Chip
            key={item}
            selected={preset === item}
            showSelectedCheck={false}
            onPress={() => setPreset(item)}
          >
            {periodLabels[item]}
          </Chip>
        ))}
        <Chip
          selected={preset === "custom"}
          showSelectedCheck={false}
          icon="calendar-range"
          onPress={() => {
            setCustom(range);
            setPreset("custom");
          }}
        >
          Personalizado
        </Chip>
      </ScrollView>
      {preset === "custom" && (
        <Surface style={styles.card}>
          <DateRangeFields range={custom} onChange={setCustom} />
          {invalidRange && (
            <Text style={{ color: theme.colors.error }}>
              A data final deve ser igual ou posterior à inicial.
            </Text>
          )}
        </Surface>
      )}
      <View style={styles.rowBetween}>
        <Text variant="bodyMedium" style={{ color: muted }}>
          {invalidRange
            ? "Período inválido"
            : `${displayDay(range.start)} a ${displayDay(range.end)}`}
        </Text>
        <Button
          compact
          icon={showFilters ? "chevron-up" : "filter-variant"}
          onPress={() => setShowFilters((value) => !value)}
        >
          {filterCount ? `Filtros (${filterCount})` : "Filtros"}
        </Button>
      </View>
      {showFilters && (
        <Surface style={styles.card}>
          <Text variant="labelLarge">Tipo de lançamento</Text>
          <View style={styles.wrap}>
            {kinds.map((kind) => (
              <Chip
                key={kind}
                selected={filters.kinds.includes(kind)}
                onPress={() =>
                  setFilters({ ...filters, kinds: toggle(filters.kinds, kind) })
                }
              >
                {kindLabels[kind]}
              </Chip>
            ))}
          </View>
          {(data?.accounts.length ?? 0) > 1 && (
            <>
              <Text variant="labelLarge">Contas</Text>
              <View style={styles.wrap}>
                {data?.accounts.map(({ id, name }) => (
                  <Chip
                    key={id}
                    selected={filters.accounts.includes(id as number)}
                    onPress={() =>
                      setFilters({
                        ...filters,
                        accounts: toggle(filters.accounts, id as number),
                      })
                    }
                  >
                    {name}
                  </Chip>
                ))}
              </View>
            </>
          )}
          <Text variant="labelLarge">Categorias</Text>
          <View style={styles.wrap}>
            {categoryOptions.map(({ id, name }) => (
              <Chip
                key={String(id)}
                selected={filters.categories.includes(id)}
                onPress={() =>
                  setFilters({
                    ...filters,
                    categories: toggle(filters.categories, id),
                  })
                }
              >
                {name}
              </Chip>
            ))}
          </View>
          <Text variant="bodySmall" style={{ color: muted }}>
            Sem nenhuma opção marcada, todas entram na conta.
          </Text>
          {filterCount > 0 && (
            <Button
              icon="filter-remove-outline"
              onPress={() => setFilters(noFilters)}
            >
              Limpar filtros
            </Button>
          )}
        </Surface>
      )}

      {status === "error" && (
        <Surface style={styles.card}>
          <Text>Não foi possível carregar a visão geral.</Text>
        </Surface>
      )}
      {status === "loading" && !insights && <ActivityIndicator />}

      {insights && (
        <>
          {/* ── Números do período ────────────────────────────────────── */}
          <View style={styles.tiles}>
            <StatTile
              label="Receitas"
              cents={insights.income}
              previous={insights.previous.income}
              muted={muted}
            />
            <StatTile
              label="Despesas"
              cents={insights.expenses}
              previous={insights.previous.expenses}
              muted={muted}
            />
          </View>
          <Surface style={styles.card}>
            <Text variant="labelLarge" style={{ color: muted }}>
              Saldo do período
            </Text>
            <Text variant="headlineMedium" style={styles.bold}>
              {money(insights.net)}
            </Text>
            <Text variant="bodySmall" style={{ color: muted }}>
              Receitas menos despesas, sem transferências entre contas nem saldo
              inicial. Comparação com {displayDay(insights.previousRange.start)}{" "}
              a {displayDay(insights.previousRange.end)}.
            </Text>
          </Surface>

          {/* ── Composição dos gastos ─────────────────────────────────── */}
          <Surface style={styles.card}>
            <Text variant="titleMedium">Para onde foi o dinheiro</Text>
            <Composition
              values={insights.composition}
              total={insights.expenses}
              colors={colors}
              track={theme.colors.surfaceVariant}
              surface={theme.colors.surface}
              muted={muted}
            />
            <Divider />
            <Indicator
              icon="lock-outline"
              label="Receita comprometida com fixos"
              value={
                insights.committedShare === null
                  ? "Sem receitas no período"
                  : percent(insights.committedShare)
              }
            />
            <Indicator
              icon="chart-timeline-variant"
              label="Média mensal de despesas (12 meses)"
              value={money(insights.monthlyAverageExpenses)}
            />
          </Surface>

          {/* ── Categorias ────────────────────────────────────────────── */}
          <Surface style={styles.card}>
            <Text variant="titleMedium">Por categoria</Text>
            <SegmentedButtons
              value={side}
              onValueChange={(value) => {
                setSide(value as typeof side);
                setExpanded(null);
              }}
              buttons={[
                { value: "expenses", label: "Despesas" },
                { value: "income", label: "Receitas" },
              ]}
            />
            <CategoryList
              items={
                side === "expenses"
                  ? insights.expenseCategories
                  : insights.incomeCategories
              }
              color={colors.rank}
              track={theme.colors.surfaceVariant}
              muted={muted}
              expanded={expanded}
              onToggle={(key) =>
                setExpanded((current) => (current === key ? null : key))
              }
              onOpen={(id) => navigation.navigate("TransactionDetails", { id })}
            />
          </Surface>

          {/* ── Evolução mensal ───────────────────────────────────────── */}
          <Surface style={styles.card}>
            <Text variant="titleMedium">Últimos 12 meses</Text>
            <Trend
              points={insights.trend}
              colors={colors}
              muted={muted}
              selected={selectedMonth ?? insights.trend[11].month}
              onSelect={setSelectedMonth}
              highlight={theme.colors.surfaceVariant}
            />
          </Surface>

          {/* ── Limites do mês ────────────────────────────────────────── */}
          {data && data.budgets.length > 0 && (
            <Surface style={styles.card}>
              <Text variant="titleMedium">
                Limites de {monthName(range.end.slice(0, 7), monthLong)}
              </Text>
              {data.budgets.map((budget) => (
                <BudgetRow
                  key={budget.categoryId}
                  budget={budget}
                  muted={muted}
                />
              ))}
            </Surface>
          )}
        </>
      )}
    </ScrollView>
  );
}

function Delta({
  current,
  previous,
  muted,
}: {
  current: number;
  previous: number;
  muted: string;
}) {
  const value = change(current, previous);
  if (value === null)
    return (
      <Text variant="bodySmall" style={{ color: muted }}>
        Sem base de comparação
      </Text>
    );
  const icon = value > 0 ? "arrow-up" : value < 0 ? "arrow-down" : "minus";
  return (
    <View style={styles.inline}>
      <Icon source={icon} size={14} color={muted} />
      <Text variant="bodySmall" style={{ color: muted }}>
        {percent(Math.abs(value))} vs período anterior
      </Text>
    </View>
  );
}

function StatTile({
  label,
  cents,
  previous,
  muted,
}: {
  label: string;
  cents: number;
  previous: number;
  muted: string;
}) {
  return (
    <Surface style={[styles.card, styles.tile]}>
      <Text variant="labelLarge" style={{ color: muted }}>
        {label}
      </Text>
      <Text
        variant="titleLarge"
        style={styles.bold}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {money(cents)}
      </Text>
      <Delta current={cents} previous={previous} muted={muted} />
    </Surface>
  );
}

function Composition({
  values,
  total,
  colors,
  track,
  surface,
  muted,
}: {
  values: Record<SpendingKind, number>;
  total: number;
  colors: Record<SpendingKind, string>;
  track: string;
  surface: string;
  muted: string;
}) {
  if (!total)
    return <Text style={{ color: muted }}>Nenhuma despesa no período.</Text>;
  return (
    <View style={{ gap: 10 }}>
      <View
        style={[styles.stack, { backgroundColor: track }]}
        accessible
        accessibilityLabel={kinds
          .map((kind) => `${kindLabels[kind]}: ${money(values[kind])}`)
          .join(", ")}
      >
        {kinds
          .filter((kind) => values[kind] > 0)
          .map((kind, index) => (
            <View
              key={kind}
              style={{
                flex: values[kind],
                backgroundColor: colors[kind],
                // 2px de separação entre segmentos, na cor da superfície.
                borderLeftWidth: index ? 2 : 0,
                borderLeftColor: surface,
              }}
            />
          ))}
      </View>
      {kinds.map((kind) => (
        <View key={kind} style={styles.rowBetween}>
          <View style={styles.inline}>
            <View style={[styles.swatch, { backgroundColor: colors[kind] }]} />
            <Text>{kindLabels[kind]}</Text>
          </View>
          <Text>
            {money(values[kind])}{" "}
            <Text style={{ color: muted }}>
              · {percent(values[kind] / total)}
            </Text>
          </Text>
        </View>
      ))}
    </View>
  );
}

function Indicator({
  icon,
  label,
  value,
}: {
  icon: string;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.rowBetween}>
      <View style={[styles.inline, { flex: 1 }]}>
        <Icon source={icon} size={18} />
        <Text style={{ flexShrink: 1 }}>{label}</Text>
      </View>
      <Text style={styles.bold}>{value}</Text>
    </View>
  );
}

function CategoryList({
  items,
  color,
  track,
  muted,
  expanded,
  onToggle,
  onOpen,
}: {
  items: CategoryInsight[];
  color: string;
  track: string;
  muted: string;
  expanded: string | null;
  onToggle: (key: string) => void;
  onOpen: (id: number) => void;
}) {
  if (!items.length)
    return <Text style={{ color: muted }}>Nenhum lançamento no período.</Text>;
  const peak = items[0].cents;
  return (
    <View style={{ gap: 4 }}>
      {items.map((item) => {
        const key = String(item.id);
        const open = expanded === key;
        const delta = change(item.cents, item.previousCents);
        return (
          <View key={key}>
            <Pressable
              onPress={() => onToggle(key)}
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              accessibilityLabel={`${item.name}: ${money(item.cents)}, ${percent(item.share)} do total`}
              style={styles.categoryRow}
            >
              <View style={styles.rowBetween}>
                <View style={[styles.inline, { flex: 1 }]}>
                  <Icon source={item.icon ?? "shape-outline"} size={18} />
                  <Text style={{ flexShrink: 1 }} numberOfLines={1}>
                    {item.name}
                  </Text>
                </View>
                <Text style={styles.bold}>{money(item.cents)}</Text>
              </View>
              <View style={[styles.track, { backgroundColor: track }]}>
                <View
                  style={[
                    styles.bar,
                    {
                      backgroundColor: color,
                      width: `${(item.cents / peak) * 100}%`,
                    },
                  ]}
                />
              </View>
              <View style={styles.rowBetween}>
                <Text variant="bodySmall" style={{ color: muted }}>
                  {percent(item.share)} do total · {item.items.length}{" "}
                  {item.items.length === 1 ? "lançamento" : "lançamentos"}
                </Text>
                <Text variant="bodySmall" style={{ color: muted }}>
                  {delta === null
                    ? "novo no período"
                    : `${delta > 0 ? "▲" : delta < 0 ? "▼" : "="} ${percent(Math.abs(delta))}`}
                </Text>
              </View>
            </Pressable>
            {open && (
              <View style={styles.items}>
                {item.items.slice(0, 10).map(({ entry }) => (
                  <Pressable
                    key={entry.id}
                    onPress={() => onOpen(entry.id)}
                    accessibilityRole="button"
                    style={styles.itemRow}
                  >
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1}>
                        {entry.description || item.name}
                      </Text>
                      <Text variant="bodySmall" style={{ color: muted }}>
                        {displayDay(transactionDay(entry.date))}
                      </Text>
                    </View>
                    <Text>{formatCurrency(Math.abs(entry.value))}</Text>
                  </Pressable>
                ))}
                {item.items.length > 10 && (
                  <Text variant="bodySmall" style={{ color: muted }}>
                    + {item.items.length - 10} lançamentos menores
                  </Text>
                )}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

function Trend({
  points,
  colors,
  muted,
  selected,
  onSelect,
  highlight,
}: {
  points: { month: string; income: number; expenses: number }[];
  colors: { income: string; expense: string };
  muted: string;
  selected: string;
  onSelect: (month: string) => void;
  highlight: string;
}) {
  const peak = Math.max(1, ...points.flatMap((p) => [p.income, p.expenses]));
  const current = points.find(({ month }) => month === selected) ?? points[11];
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.inline}>
        <View style={[styles.swatch, { backgroundColor: colors.income }]} />
        <Text variant="bodySmall">Receitas</Text>
        <View
          style={[
            styles.swatch,
            { backgroundColor: colors.expense, marginLeft: 12 },
          ]}
        />
        <Text variant="bodySmall">Despesas</Text>
      </View>
      <View style={styles.trend}>
        {points.map((point) => (
          <Pressable
            key={point.month}
            onPress={() => onSelect(point.month)}
            accessibilityRole="button"
            accessibilityState={{ selected: point.month === current.month }}
            accessibilityLabel={`${monthName(point.month, monthLong)}: receitas ${money(point.income)}, despesas ${money(point.expenses)}`}
            style={[
              styles.trendColumn,
              point.month === current.month && { backgroundColor: highlight },
            ]}
          >
            <View style={styles.trendBars}>
              {[
                { cents: point.income, color: colors.income },
                { cents: point.expenses, color: colors.expense },
              ].map(({ cents, color }, index) => (
                <View
                  key={index}
                  style={[
                    styles.trendBar,
                    {
                      backgroundColor: color,
                      height: `${(cents / peak) * 100}%`,
                      minHeight: cents ? 2 : 0,
                    },
                  ]}
                />
              ))}
            </View>
            <Text variant="labelSmall" style={{ color: muted }}>
              {monthName(point.month, monthShort)}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.trendDetail}>
        <Text variant="labelLarge" style={styles.capitalize}>
          {monthName(current.month, monthLong)}
        </Text>
        <Text>Receitas · {money(current.income)}</Text>
        <Text>Despesas · {money(current.expenses)}</Text>
        <Text style={styles.bold}>
          Saldo · {money(current.income - current.expenses)}
        </Text>
      </View>
    </View>
  );
}

function BudgetRow({
  budget,
  muted,
}: {
  budget: CategoryBudget;
  muted: string;
}) {
  const ratio = budget.spentCents / budget.limitCents;
  const status =
    ratio > 1
      ? { icon: "alert-circle-outline", label: "Limite estourado" }
      : ratio >= 0.8
        ? { icon: "alert-outline", label: "Perto do limite" }
        : { icon: "check-circle-outline", label: "Dentro do limite" };
  return (
    <View style={styles.rowBetween}>
      <View style={[styles.inline, { flex: 1 }]}>
        <Icon source={status.icon} size={18} />
        <View style={{ flexShrink: 1 }}>
          <Text numberOfLines={1}>{budget.name}</Text>
          <Text variant="bodySmall" style={{ color: muted }}>
            {status.label} · {percent(ratio)}
          </Text>
        </View>
      </View>
      <Text>
        {money(budget.spentCents)}{" "}
        <Text style={{ color: muted }}>/ {money(budget.limitCents)}</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  chips: { gap: 8, alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  card: { padding: 16, gap: 10, borderRadius: 16 },
  tiles: { flexDirection: "row", gap: 12 },
  tile: { flex: 1, gap: 4 },
  bold: { fontWeight: "700" },
  capitalize: { textTransform: "capitalize" },
  inline: { flexDirection: "row", alignItems: "center", gap: 6 },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  stack: {
    flexDirection: "row",
    height: 16,
    borderRadius: 4,
    overflow: "hidden",
  },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  categoryRow: { gap: 6, paddingVertical: 8 },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  bar: { height: "100%", borderRadius: 4 },
  items: { paddingLeft: 24, paddingBottom: 8, gap: 2 },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 6,
  },
  trend: { flexDirection: "row", height: 150, gap: 2 },
  trendColumn: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    borderRadius: 6,
    paddingTop: 4,
  },
  trendBars: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 2,
  },
  trendBar: {
    width: 7,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  trendDetail: { gap: 2 },
});
