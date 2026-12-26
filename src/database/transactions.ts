import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/expo-sqlite";
import type { SQLiteDatabase } from "expo-sqlite";
import { primaryAccountId } from "./accounts";
import type { DateRange } from "../utils/transactionDates";
import {
  account,
  category,
  entry,
  entryOrigin,
  transfer,
  wallet,
} from "./schemas/productSchema";

function transactionQuery(database: SQLiteDatabase) {
  return drizzle(database)
    .select({
      entry,
      categoryName: category.name,
      icon: category.icon,
      origin: entryOrigin,
      accountName: account.name,
      transfer,
    })
    .from(entry)
    .leftJoin(category, eq(entry.categoryId, category.id))
    .leftJoin(entryOrigin, eq(entry.id, entryOrigin.entryId))
    .leftJoin(account, eq(entry.accountId, account.id))
    .leftJoin(transfer, eq(entry.id, transfer.entryId))
    .$dynamic();
}

function shiftDay(day: string, days: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// O período (dias de Brasília) é aplicado no SQL com um dia de folga em cada
// ponta, pois as datas ficam gravadas em UTC; quem chama refina o resultado
// com matchesRange. Assim o banco usa o índice por data e não lê tudo.
export async function listTransactions(
  database: SQLiteDatabase,
  limit?: number,
  range?: DateRange,
) {
  const bounds = [
    range?.start ? gte(entry.date, shiftDay(range.start, -1)) : undefined,
    range?.end ? lt(entry.date, shiftDay(range.end, 2)) : undefined,
  ];
  const query = transactionQuery(database)
    .where(and(...bounds))
    .orderBy(desc(entry.date), desc(entry.id));
  return (limit === undefined ? query : query.limit(limit)).all();
}

export async function getTransaction(database: SQLiteDatabase, id: number) {
  return transactionQuery(database).where(eq(entry.id, id)).get();
}

export type Transaction = Awaited<ReturnType<typeof listTransactions>>[number];

export async function removeTransactions(
  database: SQLiteDatabase,
  ids: number[],
) {
  if (ids.length === 0) return;
  await database.withExclusiveTransactionAsync(async (transaction) => {
    const db = drizzle(transaction);
    let removedCents = 0;
    for (let offset = 0; offset < ids.length; offset += 300) {
      const chunk = ids.slice(offset, offset + 300);
      const linked = await db
        .select({ origin: entryOrigin, value: entry.value })
        .from(entryOrigin)
        .innerJoin(entry, eq(entry.id, entryOrigin.entryId))
        .where(inArray(entryOrigin.entryId, chunk));
      for (const { origin, value } of linked) {
        if (origin.kind === "fixed") {
          await transaction.runAsync(
            "UPDATE fixed_occurrences SET confirmed = 0 WHERE id = ?",
            origin.sourceId,
          );
        } else if (origin.kind === "installment") {
          await transaction.runAsync(
            "UPDATE card_installments SET remaining = remaining + ?, posted_at_due = 0 WHERE id = ?",
            Math.round(Math.abs(value) * 100),
            origin.sourceId,
          );
        }
      }
      await db.delete(transfer).where(inArray(transfer.entryId, chunk));
      await db.delete(entryOrigin).where(inArray(entryOrigin.entryId, chunk));
      await transaction.runAsync(
        `DELETE FROM receipts WHERE entry_id IN (${chunk.map(() => "?").join(", ")})`,
        ...chunk,
      );
      await transaction.runAsync(
        `DELETE FROM statement_entries WHERE entry_id IN (${chunk.map(() => "?").join(", ")})`,
        ...chunk,
      );
      const removed = await db
        .delete(entry)
        .where(inArray(entry.id, chunk))
        .returning({ value: entry.value });
      for (const row of removed) removedCents += Math.round(row.value * 100);
    }
    await db
      .update(wallet)
      .set({ value: sql`ROUND(${wallet.value} - ${removedCents / 100}, 2)` })
      .where(eq(wallet.id, 1));
  });
}

export function removeTransaction(database: SQLiteDatabase, id: number) {
  return removeTransactions(database, [id]);
}

export async function editManualTransaction(
  database: SQLiteDatabase,
  id: number,
  description: string,
  cents: number,
  date: string,
) {
  if (!Number.isSafeInteger(cents) || cents <= 0)
    throw Error("Informe um valor válido.");
  await database.withExclusiveTransactionAsync(async (tx) => {
    const db = drizzle(tx);
    const current = await getTransaction(tx, id);
    if (
      !current ||
      current.origin ||
      current.transfer ||
      /^\[(Fixo|Pagamento cartão|Antecipação cartão)\]/.test(
        current.entry.description,
      )
    ) {
      throw Error("Este lançamento precisa ser ajustado na origem.");
    }
    const value = (current.entry.value < 0 ? -cents : cents) / 100;
    await db
      .update(entry)
      .set({ value, description, date })
      .where(eq(entry.id, id));
    await db
      .update(wallet)
      .set({
        value: sql`ROUND(${wallet.value} + ${value - current.entry.value}, 2)`,
      })
      .where(eq(wallet.id, 1));
  });
}

export async function getOpeningBalance(
  database: SQLiteDatabase,
  accountId = primaryAccountId,
) {
  return database.getFirstAsync<{ id: number; value: number; date: string }>(
    "SELECT e.id, e.value, e.date FROM entries e JOIN entry_origins o ON o.entry_id = e.id WHERE o.kind = 'opening' AND e.account_id = ?",
    accountId,
  );
}

export async function setOpeningBalance(
  database: SQLiteDatabase,
  cents: number,
  date: string,
  accountId = primaryAccountId,
) {
  if (!Number.isSafeInteger(cents)) throw Error("Informe um saldo válido.");
  await database.withExclusiveTransactionAsync(async (tx) => {
    if (
      !(await tx.getFirstAsync(
        "SELECT id FROM accounts WHERE id = ?",
        accountId,
      ))
    ) {
      throw Error("Conta não encontrada.");
    }
    const current = await getOpeningBalance(tx, accountId);
    const value = cents / 100;
    if (current) {
      await tx.runAsync(
        "UPDATE entries SET value = ?, date = ? WHERE id = ?",
        value,
        date,
        current.id,
      );
    } else {
      const record = await tx.runAsync(
        "INSERT INTO entries (description, date, value, account_id) VALUES ('Saldo inicial', ?, ?, ?)",
        date,
        value,
        accountId,
      );
      await tx.runAsync(
        "INSERT INTO entry_origins (entry_id, kind, source_id) VALUES (?, 'opening', 0)",
        record.lastInsertRowId,
      );
    }
    await tx.runAsync(
      "UPDATE wallets SET value = ROUND(value + ?, 2) WHERE id = 1",
      value - (current?.value ?? 0),
    );
  });
}
