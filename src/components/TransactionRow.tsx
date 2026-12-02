import { TransactionItem } from "./TransactionItem";
import type { Transaction } from "../database/transactions";

const formatarData = (dataIso: string): string => {
  const date = new Date(dataIso);
  const options: Intl.DateTimeFormatOptions = {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour12: false,
  };
  const formatter = new Intl.DateTimeFormat("pt-BR", options);
  const parts = formatter.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "??";
  return `${get("hour")}:${get("minute")}h - ${get("day")}/${get("month")}/${get("year")}`;
};

export function TransactionRow({ transaction }: { transaction: Transaction }) {
  const { entry, icon } = transaction;
  return (
    <TransactionItem
      title={entry.description}
      date={formatarData(entry.date)}
      amount={Math.abs(entry.value)}
      type={entry.value >= 0 ? "income" : "outcome"}
      categoryIcon={icon ?? "dots-horizontal"}
    />
  );
}
