import type { SQLiteDatabase } from "expo-sqlite";
import { monthDate } from "./planning";
import { transactionDay } from "../utils/transactionDates";

export const budgetGoalTablesSql = `
  CREATE TABLE IF NOT EXISTS category_budgets (
    category_id INTEGER PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
    limit_cents INTEGER NOT NULL CHECK(limit_cents > 0)
  );
  CREATE TABLE IF NOT EXISTS savings_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    target_cents INTEGER NOT NULL CHECK(target_cents > 0),
    saved_cents INTEGER NOT NULL CHECK(saved_cents >= 0)
  );
`;

export type CategoryBudget = {
  categoryId: number;
  name: string;
  limitCents: number;
  spentCents: number;
};

export type SavingsGoal = {
  id: number;
  name: string;
  targetCents: number;
  savedCents: number;
};

export async function listCategoryBudgets(database: SQLiteDatabase, month: string) {
  const previous = new Date(`${month}-01T00:00:00Z`);
  previous.setUTCDate(0);
  const [limits, expenses] = await Promise.all([
    database.getAllAsync<Omit<CategoryBudget, "spentCents">>(`
      SELECT b.category_id AS categoryId, c.name, b.limit_cents AS limitCents
      FROM category_budgets b JOIN categories c ON c.id = b.category_id
      ORDER BY c.name COLLATE NOCASE
    `),
    database.getAllAsync<{ categoryId: number; date: string; value: number }>(`
      SELECT e.category_id AS categoryId, e.date, e.value
      FROM entries e JOIN category_budgets b ON b.category_id = e.category_id
      LEFT JOIN entry_origins o ON o.entry_id = e.id
      WHERE e.value < 0 AND e.date >= ? AND e.date < ?
        AND (o.kind IS NULL OR o.kind <> 'opening')
    `, previous.toISOString().slice(0, 10), monthDate(month, 2, 1)),
  ]);

  const totals = new Map<number, number>();
  for (const expense of expenses) {
    if (transactionDay(expense.date).slice(0, 7) !== month) continue;
    totals.set(expense.categoryId, (totals.get(expense.categoryId) ?? 0) + Math.round(-expense.value * 100));
  }
  return limits.map((limit) => ({ ...limit, spentCents: totals.get(limit.categoryId) ?? 0 }));
}

export async function saveCategoryBudget(database: SQLiteDatabase, categoryId: number, limitCents: number) {
  if (!Number.isSafeInteger(limitCents) || limitCents <= 0) {
    throw new Error("Informe um limite maior que zero.");
  }
  const result = await database.runAsync(`
    INSERT INTO category_budgets (category_id, limit_cents)
    SELECT c.id, ? FROM categories c WHERE c.id = ?
      AND (c.is_income = 0 OR EXISTS (SELECT 1 FROM category_budgets b WHERE b.category_id = c.id))
    ON CONFLICT(category_id) DO UPDATE SET limit_cents = excluded.limit_cents
  `, limitCents, categoryId);
  if (!result.changes) throw new Error("Escolha uma categoria de despesa disponível.");
}

export async function removeCategoryBudget(database: SQLiteDatabase, categoryId: number) {
  await database.runAsync("DELETE FROM category_budgets WHERE category_id = ?", categoryId);
}

export function listSavingsGoals(database: SQLiteDatabase) {
  return database.getAllAsync<SavingsGoal>(`
    SELECT id, name, target_cents AS targetCents, saved_cents AS savedCents
    FROM savings_goals ORDER BY saved_cents >= target_cents, id DESC
  `);
}

export async function saveSavingsGoal(database: SQLiteDatabase, goal: Omit<SavingsGoal, "id"> & { id?: number }) {
  const name = goal.name.trim();
  if (!name || name.length > 60) throw new Error("Informe um nome com até 60 caracteres.");
  if (!Number.isSafeInteger(goal.targetCents) || goal.targetCents <= 0 ||
      !Number.isSafeInteger(goal.savedCents) || goal.savedCents < 0) {
    throw new Error("Informe um valor-alvo positivo e um valor guardado válido.");
  }
  if (goal.id === undefined) {
    await database.runAsync(
      "INSERT INTO savings_goals (name, target_cents, saved_cents) VALUES (?, ?, ?)",
      name, goal.targetCents, goal.savedCents,
    );
    return;
  }
  const result = await database.runAsync(
    "UPDATE savings_goals SET name = ?, target_cents = ?, saved_cents = ? WHERE id = ?",
    name, goal.targetCents, goal.savedCents, goal.id,
  );
  if (!result.changes) throw new Error("Meta não encontrada.");
}

export async function removeSavingsGoal(database: SQLiteDatabase, id: number) {
  await database.runAsync("DELETE FROM savings_goals WHERE id = ?", id);
}
