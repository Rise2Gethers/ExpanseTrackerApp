import { TransactionItem } from "./TransactionItem";
import type { Transaction } from "../database/transactions";
import { formatTransactionDate } from "../utils/transactionDates";

export function TransactionRow({
  transaction,
  onPress,
  onLongPress,
  selected,
}: {
  transaction: Transaction;
  onPress?: () => void;
  onLongPress?: () => void;
  selected?: boolean;
}) {
  const { entry, categoryName, icon } = transaction;
  const tag = /^\[(Fixo|Pagamento cartão|Antecipação cartão)\]/.exec(
    entry.description,
  )?.[1];
  const date = formatTransactionDate(entry.date);
  return (
    <TransactionItem
      title={
        transaction.origin?.kind === "opening"
          ? "Saldo inicial"
          : (categoryName ?? tag ?? "Sem categoria")
      }
      date={tag ? `${date} · ${tag}` : date}
      amount={Math.abs(entry.value)}
      type={entry.value >= 0 ? "income" : "outcome"}
      categoryIcon={icon ?? "dots-horizontal"}
      onPress={onPress}
      onLongPress={onLongPress}
      selected={selected}
    />
  );
}
