import type { Transaction } from "../database/transactions";
import { monthDate } from "../database/planning";
import {
  matchesRange,
  transactionDay,
  type DateRange,
} from "./transactionDates";

// Visão geral financeira (regime de caixa): cada lançamento conta na data em
// que o dinheiro entrou ou saiu da conta. Compras no cartão entram quando a
// fatura/parcela é paga. Transferências e saldo inicial não são receita nem
// despesa e ficam de fora.

export type SpendingKind = "fixed" | "single" | "card";

export const kindLabels: Record<SpendingKind, string> = {
  fixed: "Fixo",
  single: "Avulso",
  card: "Cartão",
};

export function spendingKind({
  entry,
  origin,
  transfer,
}: Transaction): SpendingKind | null {
  if (transfer || origin?.kind === "opening") return null;
  if (origin?.kind === "fixed") return "fixed";
  if (origin?.kind === "installment") return "card";
  // Lançamentos antigos, anteriores ao vínculo de origem, são reconhecidos
  // pela descrição gerada pelo app.
  if (/^\[Fixo\]/.test(entry.description)) return "fixed";
  if (/^\[(Pagamento|Antecipação) cartão\]/.test(entry.description))
    return "card";
  return "single";
}

export type PeriodPreset = "month" | "lastMonth" | "quarter" | "year" | "12m";

export const periodLabels: Record<PeriodPreset, string> = {
  month: "Este mês",
  lastMonth: "Mês passado",
  quarter: "3 meses",
  year: "Este ano",
  "12m": "12 meses",
};

export function periodRange(preset: PeriodPreset, today: string): DateRange {
  switch (preset) {
    case "month":
      return { start: monthDate(today, 1), end: today };
    case "lastMonth":
      return { start: monthDate(today, 1, -1), end: monthDate(today, 31, -1) };
    case "quarter":
      return { start: monthDate(today, 1, -2), end: today };
    case "year":
      return { start: `${today.slice(0, 4)}-01-01`, end: today };
    case "12m":
      return { start: monthDate(today, 1, -11), end: today };
  }
}

function shiftDay(day: string, days: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function monthIndex(day: string) {
  return Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
}

// Período imediatamente anterior, de mesmo tamanho. Quando começa no dia 1,
// compara meses com meses (1 a 12/dez ↔ 1 a 12/nov); senão, dias com dias.
export function previousRange({ start, end }: DateRange): DateRange {
  if (start.endsWith("-01")) {
    const months = monthIndex(end) - monthIndex(start) + 1;
    return {
      start: monthDate(start, 1, -months),
      end: monthDate(end, Number(end.slice(8, 10)), -months),
    };
  }
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  return { start: shiftDay(start, -days), end: shiftDay(start, -1) };
}

// Janela que precisa ser carregada do banco: o período, o anterior (para a
// comparação) e os 12 meses da evolução mensal.
export function loadRange(range: DateRange): DateRange {
  const previous = previousRange(range);
  const trendStart = monthDate(range.end, 1, -11);
  return {
    start: [previous.start, trendStart].sort()[0],
    end: range.end,
  };
}

export type InsightFilters = {
  categories: (number | null)[]; // vazio = todas
  accounts: number[]; // vazio = todas
  kinds: SpendingKind[]; // vazio = todos
};

export const noFilters: InsightFilters = {
  categories: [],
  accounts: [],
  kinds: [],
};

export type CategoryInsight = {
  id: number | null;
  name: string;
  icon: string | null;
  cents: number;
  previousCents: number;
  share: number;
  items: Transaction[];
};

type Classified = {
  transaction: Transaction;
  kind: SpendingKind;
  day: string;
  cents: number; // sempre positivo
  income: boolean;
};

function classify(
  transactions: Transaction[],
  filters: InsightFilters,
): Classified[] {
  const result: Classified[] = [];
  for (const transaction of transactions) {
    const kind = spendingKind(transaction);
    if (!kind) continue;
    const { entry } = transaction;
    if (filters.kinds.length && !filters.kinds.includes(kind)) continue;
    if (filters.accounts.length && !filters.accounts.includes(entry.accountId))
      continue;
    if (
      filters.categories.length &&
      !filters.categories.includes(entry.categoryId ?? null)
    )
      continue;
    const day = transactionDay(entry.date);
    if (!day) continue;
    result.push({
      transaction,
      kind,
      day,
      cents: Math.round(Math.abs(entry.value) * 100),
      income: entry.value > 0,
    });
  }
  return result;
}

function rankCategories(
  current: Classified[],
  previous: Classified[],
): CategoryInsight[] {
  const total = current.reduce((sum, item) => sum + item.cents, 0);
  const groups = new Map<string, CategoryInsight>();
  const key = (item: Classified) => String(item.transaction.entry.categoryId);
  for (const item of current) {
    const group = groups.get(key(item)) ?? {
      id: item.transaction.entry.categoryId ?? null,
      name: item.transaction.categoryName ?? "Sem categoria",
      icon: item.transaction.icon ?? null,
      cents: 0,
      previousCents: 0,
      share: 0,
      items: [],
    };
    group.cents += item.cents;
    group.items.push(item.transaction);
    groups.set(key(item), group);
  }
  for (const item of previous) {
    const group = groups.get(key(item));
    if (group) group.previousCents += item.cents;
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      share: total ? group.cents / total : 0,
      items: group.items.sort(
        (a, b) => Math.abs(b.entry.value) - Math.abs(a.entry.value),
      ),
    }))
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}

export function summarizeInsights(
  transactions: Transaction[],
  range: DateRange,
  filters: InsightFilters = noFilters,
) {
  const rows = classify(transactions, filters);
  const previous = previousRange(range);
  const inRange = rows.filter((row) =>
    matchesRange(row.transaction.entry.date, range),
  );
  const inPrevious = rows.filter((row) =>
    matchesRange(row.transaction.entry.date, previous),
  );
  const sum = (items: Classified[], income: boolean) =>
    items.reduce(
      (total, item) => total + (item.income === income ? item.cents : 0),
      0,
    );

  const income = sum(inRange, true);
  const expenses = sum(inRange, false);
  const composition: Record<SpendingKind, number> = {
    fixed: 0,
    single: 0,
    card: 0,
  };
  for (const row of inRange)
    if (!row.income) composition[row.kind] += row.cents;

  const trendEnd = range.end.slice(0, 7);
  const trend = Array.from({ length: 12 }, (_, index) => ({
    month: monthDate(range.end, 1, index - 11).slice(0, 7),
    income: 0,
    expenses: 0,
  }));
  for (const row of rows) {
    const point = trend.find(({ month }) => month === row.day.slice(0, 7));
    if (!point || row.day.slice(0, 7) > trendEnd) continue;
    if (row.income) point.income += row.cents;
    else point.expenses += row.cents;
  }
  const activeMonths = trend.filter((point) => point.income || point.expenses);

  return {
    range,
    previousRange: previous,
    income,
    expenses,
    net: income - expenses,
    previous: {
      income: sum(inPrevious, true),
      expenses: sum(inPrevious, false),
    },
    composition,
    // Quanto da receita do período já está comprometido com despesas fixas.
    committedShare: income ? composition.fixed / income : null,
    monthlyAverageExpenses: activeMonths.length
      ? Math.round(
          activeMonths.reduce((total, point) => total + point.expenses, 0) /
            activeMonths.length,
        )
      : 0,
    expenseCategories: rankCategories(
      inRange.filter((row) => !row.income),
      inPrevious.filter((row) => !row.income),
    ),
    incomeCategories: rankCategories(
      inRange.filter((row) => row.income),
      inPrevious.filter((row) => row.income),
    ),
    trend,
  };
}

export type Insights = ReturnType<typeof summarizeInsights>;

// Variação percentual em relação ao período anterior; null quando não há base.
export function change(current: number, previous: number) {
  return previous ? (current - previous) / previous : null;
}
