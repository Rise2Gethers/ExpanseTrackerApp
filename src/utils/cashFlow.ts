import type { Transaction } from "../database/transactions";
import {
  matchesRange,
  transactionDay,
  type DateRange,
} from "./transactionDates";

export function summarizeCashFlow(
  transactions: Transaction[],
  range: DateRange,
) {
  const minimum = range.start ? Date.parse(range.start) : NaN;
  const maximum = range.end ? Date.parse(range.end) : NaN;
  const monthly = !(maximum - minimum < 31 * 86400000);
  const periods = new Map<
    string,
    { key: string; income: number; expenses: number }
  >();
  let income = 0;
  let expenses = 0;

  for (const { entry, origin, transfer } of transactions) {
    if (transfer || origin?.kind === "opening") continue;
    if (!matchesRange(entry.date, range)) continue;
    const day = transactionDay(entry.date);
    if (!day) continue;
    const key = monthly ? day.slice(0, 7) : day;
    const period = periods.get(key) ?? { key, income: 0, expenses: 0 };
    const cents = Math.round(Math.abs(entry.value) * 100);
    if (entry.value >= 0) {
      period.income += cents;
      income += cents;
    } else {
      period.expenses += cents;
      expenses += cents;
    }
    periods.set(key, period);
  }

  const series = [...periods.values()].sort((left, right) =>
    left.key.localeCompare(right.key),
  );
  const peak = series.reduce(
    (max, period) => Math.max(max, period.income, period.expenses),
    0,
  );
  return { series, peak, income, expenses, monthly };
}
