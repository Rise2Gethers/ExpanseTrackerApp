import type { SQLiteDatabase } from "expo-sqlite";
import { transactionDay } from "../utils/transactionDates";

export type FixedPlan = {
  id: number;
  description: string;
  category_id: number | null;
  category_name: string;
  cents: number;
  day: number;
  next_date: string;
  active: number;
};

export type Card = {
  id: number;
  name: string;
  due_day: number;
};
export type Purchase = {
  id: number;
  card_id: number;
  description: string;
  cents: number;
  installments: number;
  purchase_date: string;
};
export type Installment = {
  id: number;
  purchase_id: number;
  number: number;
  due: string;
  cents: number;
  remaining: number;
};
type Payable = Installment & {
  description: string;
  card_name: string;
  installments: number;
  category_id: number | null;
};

export const planningTableSql = `
  CREATE TABLE IF NOT EXISTS fixed_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    description TEXT NOT NULL, category_id INTEGER, category_name TEXT NOT NULL,
    cents INTEGER NOT NULL, day INTEGER NOT NULL, next_date TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1, last_posted_date TEXT
  );
  CREATE TABLE IF NOT EXISTS credit_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
    due_day INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS card_purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT, card_id INTEGER NOT NULL,
    description TEXT NOT NULL, category_id INTEGER, purchase_date TEXT NOT NULL,
    cents INTEGER NOT NULL, installments INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS card_installments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, purchase_id INTEGER NOT NULL,
    number INTEGER NOT NULL, due TEXT NOT NULL, cents INTEGER NOT NULL,
    remaining INTEGER NOT NULL, posted_at_due INTEGER NOT NULL DEFAULT 0, UNIQUE (purchase_id, number)
  );
  CREATE TABLE IF NOT EXISTS notification_preferences (
    id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS card_installments_due ON card_installments (due) WHERE remaining > 0;
`;

export const resetPlanningSql = `
  DELETE FROM card_installments;
  DELETE FROM card_purchases;
  DELETE FROM credit_cards;
  DELETE FROM fixed_plans;
`;

export function monthDate(month: string, day: number, offset = 0) {
  const [year, number] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, number - 1 + offset, 1));
  const lastDay = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  first.setUTCDate(Math.min(day, lastDay));
  return first.toISOString().slice(0, 10);
}

export function parseDay(value: string) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [, day, month, year] = match;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T12:00:00Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().startsWith(iso) &&
    Number(year) >= 1900
    ? iso
    : null;
}

async function book(
  db: SQLiteDatabase,
  cents: number,
  day: string,
  categoryId: number | null,
  description: string,
) {
  await db.runAsync(
    `INSERT INTO entries (description, category_id, date, value)
     VALUES (?, (SELECT id FROM categories WHERE id = ?), ?, ?)`,
    description,
    categoryId,
    `${day}T15:00:00.000Z`,
    cents / 100,
  );
  await db.runAsync(
    "UPDATE wallets SET value = ROUND(value + ?, 2) WHERE id = 1",
    cents / 100,
  );
}

const payableQuery = `
  SELECT i.*, p.description, p.installments, p.category_id, c.name AS card_name
  FROM card_installments i
  JOIN card_purchases p ON p.id = i.purchase_id
  JOIN credit_cards c ON c.id = p.card_id
  WHERE i.remaining > 0
`;

function installmentDescription(item: Payable, tag: string) {
  return `[${tag}] ${item.description} · ${item.card_name} · parcela ${item.number}/${item.installments}`;
}

const pendingRuns = new WeakMap<SQLiteDatabase, Promise<void>>();

export function processDue(
  db: SQLiteDatabase,
  today = transactionDay(new Date()),
) {
  const previous = pendingRuns.get(db) ?? Promise.resolve();
  const run = previous.catch(() => {}).then(() => postDue(db, today));
  pendingRuns.set(db, run);
  return run.finally(() => {
    if (pendingRuns.get(db) === run) pendingRuns.delete(db);
  });
}

async function postDue(db: SQLiteDatabase, today: string) {
  const pending = await db.getFirstAsync(
    `SELECT 1 FROM fixed_plans WHERE active = 1 AND next_date <= ?
     UNION ALL SELECT 1 FROM card_installments WHERE remaining > 0 AND due <= ? LIMIT 1`,
    today,
    today,
  );
  if (!pending) return;
  await db.withExclusiveTransactionAsync(async (tx) => {
    const fixed = await tx.getAllAsync<FixedPlan>(
      "SELECT * FROM fixed_plans WHERE active = 1 AND next_date <= ?",
      today,
    );
    for (const plan of fixed) {
      let date = plan.next_date;
      let posted = date;
      while (date <= today) {
        const detail = plan.description ? ` · ${plan.description}` : "";
        await book(
          tx,
          plan.cents,
          date,
          plan.category_id,
          `[Fixo] ${plan.category_name}${detail}`,
        );
        posted = date;
        date = monthDate(date, plan.day, 1);
      }
      await tx.runAsync(
        "UPDATE fixed_plans SET next_date = ?, last_posted_date = ? WHERE id = ?",
        date,
        posted,
        plan.id,
      );
    }
    const due = await tx.getAllAsync<Payable>(
      `${payableQuery} AND i.due <= ? ORDER BY i.due, i.id`,
      today,
    );
    for (const item of due) {
      await book(
        tx,
        -item.remaining,
        item.due,
        item.category_id,
        installmentDescription(item, "Pagamento cartão"),
      );
      await tx.runAsync(
        "UPDATE card_installments SET remaining = 0, posted_at_due = 1 WHERE id = ?",
        item.id,
      );
    }
  });
}

export async function savePurchase(
  db: SQLiteDatabase,
  purchase: Omit<Purchase, "id"> & {
    categoryId: number | null;
    firstDue: string;
  },
) {
  await db.withExclusiveTransactionAsync(async (tx) => {
    const card = await tx.getFirstAsync<Card>(
      "SELECT * FROM credit_cards WHERE id = ?",
      purchase.card_id,
    );
    if (!card) throw Error("Cartão não encontrado.");
    if (
      purchase.firstDue < purchase.purchase_date ||
      purchase.installments < 1 ||
      purchase.installments > 120 ||
      purchase.cents < purchase.installments
    ) {
      throw Error("Confira o valor, as parcelas e a data da primeira fatura.");
    }
    const result = await tx.runAsync(
      "INSERT INTO card_purchases (card_id, description, category_id, purchase_date, cents, installments) VALUES (?, ?, ?, ?, ?, ?)",
      card.id,
      purchase.description,
      purchase.categoryId,
      purchase.purchase_date,
      purchase.cents,
      purchase.installments,
    );
    const base = Math.floor(purchase.cents / purchase.installments);
    const remainder = purchase.cents % purchase.installments;
    for (let index = 0; index < purchase.installments; index++) {
      const due =
        index === 0
          ? purchase.firstDue
          : monthDate(purchase.firstDue, card.due_day, index);
      const cents = base + Number(index < remainder);
      await tx.runAsync(
        "INSERT INTO card_installments (purchase_id, number, due, cents, remaining) VALUES (?, ?, ?, ?, ?)",
        result.lastInsertRowId,
        index + 1,
        due,
        cents,
        cents,
      );
    }
  });
}

export async function advancePurchase(
  db: SQLiteDatabase,
  purchaseId: number,
  cents: number,
  installmentId?: number,
) {
  const today = transactionDay(new Date());
  await processDue(db, today);
  await db.withExclusiveTransactionAsync(async (tx) => {
    const items = await tx.getAllAsync<Payable>(
      `${payableQuery} AND p.id = ? AND (? IS NULL OR i.id = ?) ORDER BY i.due, i.id`,
      purchaseId,
      installmentId ?? null,
      installmentId ?? null,
    );
    const remaining = items.reduce((sum, item) => sum + item.remaining, 0);
    if (!Number.isSafeInteger(cents) || cents <= 0 || cents > remaining)
      throw Error("O valor ultrapassa o saldo pendente ou já foi lançado.");
    let available = cents;
    for (const item of items) {
      const paid = Math.min(item.remaining, available);
      if (!paid) break;
      await book(
        tx,
        -paid,
        today,
        item.category_id,
        installmentDescription(item, "Antecipação cartão"),
      );
      await tx.runAsync(
        "UPDATE card_installments SET remaining = remaining - ? WHERE id = ?",
        paid,
        item.id,
      );
      available -= paid;
    }
  });
}

export async function getForecast(
  db: SQLiteDatabase,
  today = transactionDay(new Date()),
) {
  const end = monthDate(today, 31);
  const result = await db.getFirstAsync<{
    income: number;
    expenses: number;
    cards: number;
  }>(
    `SELECT
      COALESCE((SELECT SUM(cents) FROM fixed_plans WHERE active = 1 AND cents > 0 AND next_date BETWEEN ? AND ?), 0) AS income,
      COALESCE((SELECT SUM(-cents) FROM fixed_plans WHERE active = 1 AND cents < 0 AND next_date BETWEEN ? AND ?), 0) AS expenses,
      COALESCE((SELECT SUM(remaining) FROM card_installments WHERE due BETWEEN ? AND ?), 0) AS cards`,
    today,
    end,
    today,
    end,
    today,
    end,
  );
  return result ?? { income: 0, expenses: 0, cards: 0 };
}
