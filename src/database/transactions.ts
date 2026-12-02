import { desc, eq, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/expo-sqlite";
import type { SQLiteDatabase } from "expo-sqlite";
import { category, entry, wallet } from "./schemas/productSchema";

function transactionQuery(database: SQLiteDatabase) {
  return drizzle(database)
    .select({ entry, categoryName: category.name, icon: category.icon })
    .from(entry)
    .leftJoin(category, eq(entry.categoryId, category.id))
    .$dynamic();
}

export async function listTransactions(
  database: SQLiteDatabase,
  limit?: number,
) {
  const query = transactionQuery(database).orderBy(
    desc(entry.date),
    desc(entry.id),
  );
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
      const removed = await db
        .delete(entry)
        .where(inArray(entry.id, ids.slice(offset, offset + 300)))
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
