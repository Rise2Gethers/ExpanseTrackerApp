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
  return (
    <TransactionItem
      title={categoryName ?? "Sem categoria"}
      date={formatTransactionDate(entry.date)}
      amount={Math.abs(entry.value)}
      type={entry.value >= 0 ? "income" : "outcome"}
      categoryIcon={icon ?? "dots-horizontal"}
      onPress={onPress}
      onLongPress={onLongPress}
      selected={selected}
    />
  );
}
