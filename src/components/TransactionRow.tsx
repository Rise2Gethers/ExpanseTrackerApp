import { TransactionItem } from "./TransactionItem";
import type { Transaction } from "../database/transactions";
import { relativeDay, transactionDay } from "../utils/transactionDates";

const scheduled = /^\[(Fixo|Pagamento cartão|Antecipação cartão)\]\s*/;

export function TransactionRow({
  transaction,
  showDate = false,
  onPress,
  onLongPress,
  selected,
  first,
  last,
}: {
  transaction: Transaction;
  showDate?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  selected?: boolean;
  first?: boolean;
  last?: boolean;
}) {
  const { entry, categoryName, icon, transfer, origin } = transaction;
  const date = showDate ? relativeDay(transactionDay(entry.date)) : undefined;
  const shared = { onPress, onLongPress, selected, first, last };
  const join = (...parts: (string | undefined)[]) =>
    parts.filter(Boolean).join(" · ") || undefined;

  if (transfer) {
    return (
      <TransactionItem
        {...shared}
        title="Transferência"
        details={join(entry.description, date)}
        amount={transfer.cents / 100}
        type="transfer"
        categoryIcon="swap-horizontal"
      />
    );
  }

  const kind = scheduled.exec(entry.description)?.[1];
  const description = entry.description.replace(scheduled, "").trim();
  const opening = origin?.kind === "opening";
  const category = opening ? undefined : (categoryName ?? undefined);
  return (
    <TransactionItem
      {...shared}
      title={
        opening
          ? "Saldo inicial"
          : description || category || kind || "Sem categoria"
      }
      // Sem descrição, a categoria já é o título.
      tag={description ? category : undefined}
      details={join(kind, date)}
      amount={Math.abs(entry.value)}
      type={entry.value >= 0 ? "income" : "outcome"}
      categoryIcon={icon ?? (opening ? "wallet-outline" : "dots-horizontal")}
    />
  );
}
