import { desc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/expo-sqlite";
import type { SQLiteDatabase } from "expo-sqlite";
import { category, entry, wallet } from "./schemas/productSchema";

export async function listTransactions(
  database: SQLiteDatabase,
  limit?: number,
) {
  const query = drizzle(database)
    .select({ entry, icon: category.icon })
    .from(entry)
    .leftJoin(category, eq(entry.categoryId, category.id))
    .orderBy(desc(entry.date), desc(entry.id))
    .$dynamic();

  return (limit === undefined ? query : query.limit(limit)).all();
}

export type Transaction = Awaited<ReturnType<typeof listTransactions>>[number];

export async function removeTransaction(database: SQLiteDatabase, id: number) {
  await database.withExclusiveTransactionAsync(async (transaction) => {
    const db = drizzle(transaction);
    const [removed] = await db
      .delete(entry)
      .where(eq(entry.id, id))
      .returning();
    if (removed) {
      await db
        .update(wallet)
        .set({ value: sql`ROUND(${wallet.value} - ${removed.value}, 2)` })
        .where(eq(wallet.id, 1));
    }
  });
}
