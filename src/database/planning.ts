import type { SQLiteDatabase } from "expo-sqlite";
import { transactionDay } from "../utils/transactionDates";
import { primaryAccountId } from "./accounts";
import { linkReceipt, type ReceiptDraft } from "./receipts";

export type FixedPlan = {
  id: number;
  description: string;
  category_id: number | null;
  category_name: string;
  cents: number;
  day: number;
  next_date: string;
  active: number;
  auto_confirm: number;
  account_id: number;
};

export type Card = {
  id: number;
  name: string;
  due_day: number;
  closing_day: number | null;
  account_id: number;
};
export type Purchase = {
  id: number;
  card_id: number;
  description: string;
  cents: number;
  installments: number;
  purchase_date: string;
  subscription_id: number | null;
};
export type Subscription = {
  id: number;
  card_id: number;
  description: string;
  category_id: number | null;
  cents: number;
  day: number;
  next_date: string;
  active: number;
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
    active INTEGER NOT NULL DEFAULT 1, last_posted_date TEXT, auto_confirm INTEGER NOT NULL DEFAULT 0,
    account_id INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS credit_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
    due_day INTEGER NOT NULL, closing_day INTEGER, account_id INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS card_purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT, card_id INTEGER NOT NULL,
    description TEXT NOT NULL, category_id INTEGER, purchase_date TEXT NOT NULL,
    cents INTEGER NOT NULL, installments INTEGER NOT NULL, subscription_id INTEGER
  );
  CREATE TABLE IF NOT EXISTS card_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, card_id INTEGER NOT NULL,
    description TEXT NOT NULL, category_id INTEGER,
    cents INTEGER NOT NULL CHECK(cents > 0), day INTEGER NOT NULL,
    next_date TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS card_installments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, purchase_id INTEGER NOT NULL,
    number INTEGER NOT NULL, due TEXT NOT NULL, cents INTEGER NOT NULL,
    remaining INTEGER NOT NULL, posted_at_due INTEGER NOT NULL DEFAULT 0, UNIQUE (purchase_id, number)
  );
  CREATE TABLE IF NOT EXISTS fixed_occurrences (
    id INTEGER PRIMARY KEY AUTOINCREMENT, plan_id INTEGER NOT NULL,
    due TEXT NOT NULL, cents INTEGER NOT NULL, description TEXT NOT NULL,
    category_id INTEGER, confirmed INTEGER NOT NULL DEFAULT 0, UNIQUE(plan_id, due)
  );
  CREATE TABLE IF NOT EXISTS entry_origins (
    entry_id INTEGER PRIMARY KEY, kind TEXT NOT NULL, source_id INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS notification_preferences (
    id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS card_installments_due ON card_installments (due) WHERE remaining > 0;
`;

export const resetPlanningSql = `
  DELETE FROM entry_origins;
  DELETE FROM fixed_occurrences;
  DELETE FROM card_installments;
  DELETE FROM card_purchases;
  DELETE FROM card_subscriptions;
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

export function invoiceClosingDate(
  month: string,
  card: Pick<Card, "closing_day" | "due_day">,
) {
  if (card.closing_day === null) return null;
  return monthDate(
    month,
    card.closing_day,
    card.closing_day >= card.due_day ? -1 : 0,
  );
}

export function suggestFirstDue(purchaseDate: string, card: Card) {
  for (const offset of [0, 1]) {
    const due = monthDate(purchaseDate, card.due_day, offset);
    const closing = invoiceClosingDate(due, card);
    if (purchaseDate < (closing ?? due)) return due;
  }
  return monthDate(purchaseDate, card.due_day, 2);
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
  origin: { kind: "fixed" | "installment"; id: number },
) {
  // A conta vem do valor fixo ou do cartão de origem. Se ela não existir mais
  // (ou o registro for anterior à escolha de conta), usa a conta principal.
  const source =
    origin.kind === "fixed"
      ? `SELECT p.account_id FROM fixed_occurrences o
         JOIN fixed_plans p ON p.id = o.plan_id WHERE o.id = ?`
      : `SELECT c.account_id FROM card_installments i
         JOIN card_purchases pu ON pu.id = i.purchase_id
         JOIN credit_cards c ON c.id = pu.card_id WHERE i.id = ?`;
  const account = await db.getFirstAsync<{ id: number }>(
    `SELECT COALESCE((SELECT id FROM accounts WHERE id = (${source})), ?) AS id`,
    origin.id,
    primaryAccountId,
  );
  const entry = await db.runAsync(
    `INSERT INTO entries (description, category_id, date, value, account_id)
     VALUES (?, (SELECT id FROM categories WHERE id = ?), ?, ?, ?)`,
    description,
    categoryId,
    `${day}T15:00:00.000Z`,
    cents / 100,
    account?.id ?? primaryAccountId,
  );
  await db.runAsync(
    "INSERT INTO entry_origins (entry_id, kind, source_id) VALUES (?, ?, ?)",
    entry.lastInsertRowId,
    origin.kind,
    origin.id,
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
     UNION ALL
     SELECT 1 FROM card_subscriptions WHERE active = 1 AND next_date <= ?
     LIMIT 1`,
    today,
    today,
  );
  if (!pending) return;
  await db.withExclusiveTransactionAsync(async (tx) => {
    await chargeSubscriptions(tx, today);
    const fixed = await tx.getAllAsync<FixedPlan>(
      "SELECT * FROM fixed_plans WHERE active = 1 AND next_date <= ?",
      today,
    );
    for (const plan of fixed) {
      let date = plan.next_date;
      let posted: string | null = null;
      while (date <= today) {
        const description = fixedDescription(plan);
        const occurrence = await createFixedOccurrence(
          tx,
          plan,
          date,
          plan.auto_confirm,
        );
        if (occurrence.changes && plan.auto_confirm) {
          await book(tx, plan.cents, date, plan.category_id, description, {
            kind: "fixed",
            id: occurrence.lastInsertRowId,
          });
        }
        if (
          occurrence.changes ||
          (await tx.getFirstAsync(
            "SELECT id FROM fixed_occurrences WHERE plan_id = ? AND due = ? AND confirmed = 0",
            plan.id,
            date,
          ))
        )
          posted = date;
        date = monthDate(date, plan.day, 1);
      }
      await tx.runAsync(
        "UPDATE fixed_plans SET next_date = ?, last_posted_date = COALESCE(?, last_posted_date) WHERE id = ?",
        date,
        posted,
        plan.id,
      );
    }
  });
}

export async function savePurchase(
  db: SQLiteDatabase,
  purchase: Omit<Purchase, "id" | "subscription_id"> & {
    categoryId: number | null;
    firstDue?: string;
  },
  receipt?: ReceiptDraft,
) {
  await db.withExclusiveTransactionAsync(async (tx) => {
    const card = await tx.getFirstAsync<Card>(
      "SELECT * FROM credit_cards WHERE id = ?",
      purchase.card_id,
    );
    if (!card) throw Error("Cartão não encontrado.");
    const firstDue =
      purchase.firstDue ?? suggestFirstDue(purchase.purchase_date, card);
    if (
      firstDue < purchase.purchase_date ||
      purchase.installments < 1 ||
      purchase.installments > 120 ||
      purchase.cents < purchase.installments
    ) {
      throw Error("Confira o valor, as parcelas e a data da primeira fatura.");
    }
    const purchaseId = await insertPurchase(
      tx,
      card,
      { ...purchase, subscriptionId: null },
      firstDue,
    );
    if (receipt) {
      await linkReceipt(tx, receipt, { purchaseId }, purchase.categoryId);
    }
  });
}

async function insertPurchase(
  tx: SQLiteDatabase,
  card: Card,
  purchase: {
    description: string;
    categoryId: number | null;
    purchase_date: string;
    cents: number;
    installments: number;
    subscriptionId: number | null;
  },
  firstDue: string,
) {
  const result = await tx.runAsync(
    "INSERT INTO card_purchases (card_id, description, category_id, purchase_date, cents, installments, subscription_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
    card.id,
    purchase.description,
    purchase.categoryId,
    purchase.purchase_date,
    purchase.cents,
    purchase.installments,
    purchase.subscriptionId,
  );
  const base = Math.floor(purchase.cents / purchase.installments);
  const remainder = purchase.cents % purchase.installments;
  for (let index = 0; index < purchase.installments; index++) {
    const due =
      index === 0 ? firstDue : monthDate(firstDue, card.due_day, index);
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
  return result.lastInsertRowId;
}

// Lança no cartão cada cobrança de assinatura cuja data já chegou, como uma
// compra à vista na fatura calculada pelo fechamento.
async function chargeSubscriptions(tx: SQLiteDatabase, today: string) {
  const subscriptions = await tx.getAllAsync<Subscription & Card>(
    `SELECT s.*, c.name, c.due_day, c.closing_day, c.account_id
     FROM card_subscriptions s JOIN credit_cards c ON c.id = s.card_id
     WHERE s.active = 1 AND s.next_date <= ?`,
    today,
  );
  for (const subscription of subscriptions) {
    const card: Card = {
      id: subscription.card_id,
      name: subscription.name,
      due_day: subscription.due_day,
      closing_day: subscription.closing_day,
      account_id: subscription.account_id,
    };
    let date = subscription.next_date;
    while (date <= today) {
      await insertPurchase(
        tx,
        card,
        {
          description: subscription.description,
          categoryId: subscription.category_id,
          purchase_date: date,
          cents: subscription.cents,
          installments: 1,
          subscriptionId: subscription.id,
        },
        suggestFirstDue(date, card),
      );
      date = monthDate(date, subscription.day, 1);
    }
    await tx.runAsync(
      "UPDATE card_subscriptions SET next_date = ? WHERE id = ?",
      date,
      subscription.id,
    );
  }
}

export function listSubscriptions(db: SQLiteDatabase, cardId: number) {
  return db.getAllAsync<Subscription>(
    "SELECT * FROM card_subscriptions WHERE card_id = ? AND active = 1 ORDER BY day, id",
    cardId,
  );
}

export async function saveSubscription(
  db: SQLiteDatabase,
  subscription: {
    cardId: number;
    description: string;
    categoryId: number | null;
    cents: number;
    firstDate: string;
  },
  today = transactionDay(new Date()),
) {
  const description = subscription.description.trim();
  if (
    !description ||
    !Number.isSafeInteger(subscription.cents) ||
    subscription.cents <= 0 ||
    parseDay(displayIso(subscription.firstDate)) !== subscription.firstDate
  ) {
    throw Error("Confira a descrição, o valor e a data da primeira cobrança.");
  }
  await db.withExclusiveTransactionAsync(async (tx) => {
    if (
      !(await tx.getFirstAsync(
        "SELECT id FROM credit_cards WHERE id = ?",
        subscription.cardId,
      ))
    ) {
      throw Error("Cartão não encontrado.");
    }
    await tx.runAsync(
      "INSERT INTO card_subscriptions (card_id, description, category_id, cents, day, next_date) VALUES (?, ?, ?, ?, ?, ?)",
      subscription.cardId,
      description,
      subscription.categoryId,
      subscription.cents,
      Number(subscription.firstDate.slice(8, 10)),
      subscription.firstDate,
    );
  });
  await processDue(db, today);
}

// O novo valor vale para as próximas cobranças; as já lançadas não mudam.
export async function updateSubscriptionAmount(
  db: SQLiteDatabase,
  id: number,
  cents: number,
) {
  if (!Number.isSafeInteger(cents) || cents <= 0)
    throw Error("Informe um valor válido.");
  const result = await db.runAsync(
    "UPDATE card_subscriptions SET cents = ? WHERE id = ? AND active = 1",
    cents,
    id,
  );
  if (!result.changes) throw Error("Assinatura não encontrada.");
}

// Cancela as próximas cobranças; as já lançadas continuam na fatura.
export async function cancelSubscription(db: SQLiteDatabase, id: number) {
  await db.runAsync(
    "UPDATE card_subscriptions SET active = 0 WHERE id = ?",
    id,
  );
}

// Só exclui compras sem pagamento registrado, para não deixar lançamentos do
// Histórico apontando para parcelas que não existem mais.
export async function deletePurchase(db: SQLiteDatabase, purchaseId: number) {
  await db.withExclusiveTransactionAsync(async (tx) => {
    const paid = await tx.getFirstAsync(
      `SELECT 1 FROM entry_origins o
       JOIN card_installments i ON i.id = o.source_id
       WHERE o.kind = 'installment' AND i.purchase_id = ? LIMIT 1`,
      purchaseId,
    );
    if (paid) {
      throw Error(
        "Esta compra tem pagamentos registrados. Desfaça-os no Histórico antes de excluir.",
      );
    }
    await tx.runAsync("DELETE FROM receipts WHERE purchase_id = ?", purchaseId);
    await tx.runAsync(
      "DELETE FROM card_installments WHERE purchase_id = ?",
      purchaseId,
    );
    const removed = await tx.runAsync(
      "DELETE FROM card_purchases WHERE id = ?",
      purchaseId,
    );
    if (!removed.changes) throw Error("Compra não encontrada.");
  });
}

export async function deleteCard(db: SQLiteDatabase, cardId: number) {
  await db.withExclusiveTransactionAsync(async (tx) => {
    const used = await tx.getFirstAsync(
      `SELECT 1 FROM card_purchases WHERE card_id = ?
       UNION ALL SELECT 1 FROM card_subscriptions WHERE card_id = ? AND active = 1
       LIMIT 1`,
      cardId,
      cardId,
    );
    if (used) {
      throw Error(
        "Este cartão tem compras ou assinaturas. Exclua-as ou cancele-as antes.",
      );
    }
    await tx.runAsync(
      "DELETE FROM card_subscriptions WHERE card_id = ?",
      cardId,
    );
    await tx.runAsync("DELETE FROM credit_cards WHERE id = ?", cardId);
  });
}

// Remove o valor fixo e as ocorrências ainda não confirmadas. As já
// confirmadas ficam, pois o Histórico usa essa ligação para desfazer.
export async function deleteFixedPlan(db: SQLiteDatabase, planId: number) {
  await db.withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync(
      "DELETE FROM fixed_occurrences WHERE plan_id = ? AND confirmed = 0",
      planId,
    );
    await tx.runAsync("DELETE FROM fixed_plans WHERE id = ?", planId);
  });
}

function displayIso(day: string) {
  return day.split("-").reverse().join("/");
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
        installmentDescription(
          item,
          item.due > today ? "Antecipação cartão" : "Pagamento cartão",
        ),
        { kind: "installment", id: item.id },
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

function fixedDescription(plan: FixedPlan) {
  return `[Fixo] ${plan.category_name}${plan.description ? ` · ${plan.description}` : ""}`;
}

function createFixedOccurrence(
  db: SQLiteDatabase,
  plan: FixedPlan,
  due: string,
  confirmed: number,
) {
  return db.runAsync(
    "INSERT OR IGNORE INTO fixed_occurrences (plan_id, due, cents, description, category_id, confirmed) VALUES (?, ?, ?, ?, ?, ?)",
    plan.id,
    due,
    plan.cents,
    fixedDescription(plan),
    plan.category_id,
    confirmed,
  );
}

async function upcomingFixedPlans(db: SQLiteDatabase, end?: string) {
  const plans = await db.getAllAsync<FixedPlan>(
    `SELECT p.* FROM fixed_plans p
     WHERE p.active = 1 AND (? IS NULL OR p.next_date <= ?)
       AND NOT EXISTS (
         SELECT 1 FROM fixed_occurrences o WHERE o.plan_id = p.id AND o.due = p.next_date
       )`,
    end ?? null,
    end ?? null,
  );
  return plans.map((plan): Commitment => ({
    kind: "fixed",
    id: -plan.id,
    due: plan.next_date,
    description: plan.description || plan.category_name,
    cents: plan.cents,
  }));
}

export type Commitment = {
  kind: "fixed" | "installment";
  id: number;
  due: string;
  description: string;
  cents: number;
  closingDate?: string | null;
};

export async function listCommitments(db: SQLiteDatabase, end: string) {
  const rows = await db.getAllAsync<
    Commitment & Pick<Card, "closing_day" | "due_day">
  >(
    `SELECT 'fixed' AS kind, id, due, description, cents, NULL AS closing_day, NULL AS due_day
       FROM fixed_occurrences o WHERE confirmed = 0 AND due <= ?
         AND EXISTS (SELECT 1 FROM fixed_plans p WHERE p.id = o.plan_id)
     UNION ALL
     SELECT 'installment', i.id, i.due, p.description || ' · ' || c.name || ' · ' || i.number || '/' || p.installments,
       -i.remaining, c.closing_day, c.due_day
       FROM card_installments i JOIN card_purchases p ON p.id = i.purchase_id
       JOIN credit_cards c ON c.id = p.card_id
       WHERE i.remaining > 0 AND i.due <= ?
     ORDER BY due, kind, id`,
    end,
    end,
  );
  return rows.map(({ closing_day, due_day, ...item }): Commitment => ({
    ...item,
    closingDate:
      item.kind === "installment"
        ? invoiceClosingDate(item.due, { closing_day, due_day })
        : null,
  }));
}

export async function listPendingCommitments(
  db: SQLiteDatabase,
  today = transactionDay(new Date()),
) {
  // Valores fixos aparecem só até o fim do mês atual (os atrasados continuam);
  // parcelas aparecem quando a fatura fecha, mesmo que vençam no mês seguinte.
  const monthEnd = monthDate(today, 31);
  const [rows, upcoming] = await Promise.all([
    listCommitments(db, monthDate(today, 31, 1)),
    upcomingFixedPlans(db, monthEnd),
  ]);
  return [
    ...rows.filter((item) =>
      item.kind === "fixed"
        ? item.due <= monthEnd
        : (item.closingDate ?? item.due) <= today,
    ),
    ...upcoming,
  ].sort(
    (a, b) =>
      a.due.localeCompare(b.due) || a.kind.localeCompare(b.kind) || a.id - b.id,
  );
}

export async function confirmCommitment(
  db: SQLiteDatabase,
  item: Commitment,
  amount: number,
  day: string,
) {
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    day > transactionDay(new Date()) ||
    parseDay(day.split("-").reverse().join("/")) !== day
  ) {
    throw Error("Confira o valor e a data da confirmação.");
  }
  await db.withExclusiveTransactionAsync(async (tx) => {
    if (item.kind === "fixed") {
      let occurrenceId = item.id;
      if (item.id < 0) {
        const plan = await tx.getFirstAsync<FixedPlan>(
          "SELECT * FROM fixed_plans WHERE id = ? AND active = 1 AND next_date = ?",
          -item.id,
          item.due,
        );
        if (!plan)
          throw Error(
            "Esse valor fixo mudou. Atualize as pendências antes de confirmar.",
          );
        await createFixedOccurrence(tx, plan, item.due, 0);
        const occurrence = await tx.getFirstAsync<{ id: number }>(
          "SELECT id FROM fixed_occurrences WHERE plan_id = ? AND due = ?",
          plan.id,
          item.due,
        );
        if (!occurrence)
          throw Error("Não foi possível localizar a ocorrência.");
        occurrenceId = occurrence.id;
      }
      const fixed = await tx.getFirstAsync<
        Commitment & { category_id: number | null }
      >(
        "SELECT cents, description, category_id FROM fixed_occurrences WHERE id = ? AND confirmed = 0",
        occurrenceId,
      );
      if (!fixed) throw Error("Este compromisso já foi confirmado.");
      await book(
        tx,
        Math.sign(fixed.cents) * amount,
        day,
        fixed.category_id,
        fixed.description,
        { kind: "fixed", id: occurrenceId },
      );
      await tx.runAsync(
        "UPDATE fixed_occurrences SET confirmed = 1 WHERE id = ?",
        occurrenceId,
      );
    } else {
      const part = await tx.getFirstAsync<Payable>(
        `${payableQuery} AND i.id = ?`,
        item.id,
      );
      if (!part || part.remaining < amount)
        throw Error("O valor excede o saldo pendente.");
      await book(
        tx,
        -amount,
        day,
        part.category_id,
        installmentDescription(
          part,
          day < part.due ? "Antecipação cartão" : "Pagamento cartão",
        ),
        item,
      );
      await tx.runAsync(
        "UPDATE card_installments SET remaining = remaining - ? WHERE id = ?",
        amount,
        item.id,
      );
    }
  });
}

export async function getForecast(
  db: SQLiteDatabase,
  today = transactionDay(new Date()),
) {
  const end = monthDate(today, 31);
  const [pending, future] = await Promise.all([
    listCommitments(db, end),
    upcomingFixedPlans(db, end),
  ]);
  const projection = [...pending, ...future].sort(
    (a, b) => a.due.localeCompare(b.due) || a.cents - b.cents,
  );
  const totals = {
    income: 0,
    expenses: 0,
    cards: 0,
    minimum: 0,
    minimumDay: today,
    upcoming: projection,
  };
  let running = 0;
  for (const item of projection) {
    if (item.kind === "installment") totals.cards -= item.cents;
    else if (item.cents > 0) totals.income += item.cents;
    else totals.expenses -= item.cents;
    running += item.cents;
    if (running < totals.minimum) {
      totals.minimum = running;
      totals.minimumDay = item.due < today ? today : item.due;
    }
  }
  return totals;
}

export type InvoiceItem = Installment & {
  description: string;
  installments: number;
  category_name: string | null;
};

export async function getCardInvoice(
  db: SQLiteDatabase,
  cardId: number,
  month: string,
) {
  const card = await db.getFirstAsync<Card>(
    "SELECT * FROM credit_cards WHERE id = ?",
    cardId,
  );
  if (!card) throw Error("Cartão não encontrado.");
  const items = await db.getAllAsync<InvoiceItem>(
    `SELECT i.*, p.description, p.installments, cat.name AS category_name
     FROM card_installments i
     JOIN card_purchases p ON p.id = i.purchase_id
     LEFT JOIN categories cat ON cat.id = p.category_id
     WHERE p.card_id = ? AND i.due BETWEEN ? AND ?
     ORDER BY i.due, i.id`,
    cardId,
    monthDate(month, 1),
    monthDate(month, 31),
  );
  const total = items.reduce((sum, item) => sum + item.cents, 0);
  const remaining = items.reduce((sum, item) => sum + item.remaining, 0);
  return { card, items, total, remaining, paid: total - remaining };
}

export async function payCardInvoice(
  db: SQLiteDatabase,
  cardId: number,
  month: string,
  amount: number,
  day: string,
) {
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    day > transactionDay(new Date()) ||
    parseDay(day.split("-").reverse().join("/")) !== day
  ) {
    throw Error("Confira o valor e a data do pagamento.");
  }
  await db.withExclusiveTransactionAsync(async (tx) => {
    const parts = await tx.getAllAsync<Payable>(
      `${payableQuery} AND c.id = ? AND i.due BETWEEN ? AND ? ORDER BY i.due, i.id`,
      cardId,
      monthDate(month, 1),
      monthDate(month, 31),
    );
    if (amount > parts.reduce((sum, part) => sum + part.remaining, 0)) {
      throw Error("O valor excede o saldo em aberto desta fatura.");
    }
    let available = amount;
    for (const part of parts) {
      const paid = Math.min(part.remaining, available);
      if (!paid) break;
      await book(
        tx,
        -paid,
        day,
        part.category_id,
        installmentDescription(
          part,
          day < part.due ? "Antecipação cartão" : "Pagamento cartão",
        ),
        { kind: "installment", id: part.id },
      );
      await tx.runAsync(
        "UPDATE card_installments SET remaining = remaining - ? WHERE id = ?",
        paid,
        part.id,
      );
      available -= paid;
    }
  });
}
