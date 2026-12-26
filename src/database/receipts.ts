import type { SQLiteDatabase } from "expo-sqlite";
import type { NfceItem, NfceReceipt } from "../utils/nfce";

// Notas fiscais lançadas pelo QR code. Cada nota fica ligada ao lançamento
// (entries) ou à compra no cartão (card_purchases) que gerou, e a categoria
// escolhida fica lembrada por loja (CNPJ) para sugerir na próxima compra.
export const receiptTablesSql = `
  CREATE TABLE IF NOT EXISTS receipts (
    access_key TEXT PRIMARY KEY NOT NULL,
    entry_id INTEGER, purchase_id INTEGER,
    cnpj TEXT NOT NULL, store TEXT NOT NULL, cents INTEGER NOT NULL,
    issued_at TEXT, payment TEXT NOT NULL, items TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS receipts_entry ON receipts (entry_id);
  CREATE INDEX IF NOT EXISTS receipts_purchase ON receipts (purchase_id);
  CREATE TABLE IF NOT EXISTS store_categories (
    cnpj TEXT PRIMARY KEY NOT NULL, category_id INTEGER NOT NULL
  );
`;

export const resetReceiptsSql = `
  DELETE FROM receipts;
  DELETE FROM store_categories;
`;

export type ReceiptDraft = NfceReceipt & { accessKey: string };

type ReceiptRow = {
  access_key: string;
  entry_id: number | null;
  purchase_id: number | null;
  store: string;
  cents: number;
  issued_at: string | null;
  payment: string;
  items: string;
};

export type SavedReceipt = {
  accessKey: string;
  store: string;
  cents: number;
  issuedAt: string | null;
  payment: string;
  items: NfceItem[];
  entryId: number | null;
  purchaseId: number | null;
};

function toReceipt(row: ReceiptRow): SavedReceipt {
  let items: NfceItem[] = [];
  try {
    const parsed = JSON.parse(row.items);
    if (Array.isArray(parsed)) items = parsed;
  } catch {
    items = [];
  }
  return {
    accessKey: row.access_key,
    store: row.store,
    cents: row.cents,
    issuedAt: row.issued_at,
    payment: row.payment,
    items,
    entryId: row.entry_id,
    purchaseId: row.purchase_id,
  };
}

// Nota já lançada e ainda ligada a um lançamento ou compra existente.
export async function findReceipt(db: SQLiteDatabase, accessKey: string) {
  const row = await db.getFirstAsync<ReceiptRow>(
    `SELECT r.* FROM receipts r
     WHERE r.access_key = ?
       AND (EXISTS (SELECT 1 FROM entries e WHERE e.id = r.entry_id)
         OR EXISTS (SELECT 1 FROM card_purchases p WHERE p.id = r.purchase_id))`,
    accessKey,
  );
  return row ? toReceipt(row) : null;
}

export async function receiptForEntry(db: SQLiteDatabase, entryId: number) {
  const row = await db.getFirstAsync<ReceiptRow>(
    `SELECT * FROM receipts WHERE entry_id = ?
     OR purchase_id = (
       SELECT i.purchase_id FROM entry_origins o
       JOIN card_installments i ON i.id = o.source_id
       WHERE o.kind = 'installment' AND o.entry_id = ?
     )
     LIMIT 1`,
    entryId,
    entryId,
  );
  return row ? toReceipt(row) : null;
}

export async function receiptForPurchase(
  db: SQLiteDatabase,
  purchaseId: number,
) {
  const row = await db.getFirstAsync<ReceiptRow>(
    "SELECT * FROM receipts WHERE purchase_id = ?",
    purchaseId,
  );
  return row ? toReceipt(row) : null;
}

// Categoria usada na última nota desta loja, se ainda existir.
export async function storeCategory(
  db: SQLiteDatabase,
  cnpj: string,
  isIncome = false,
) {
  const row = await db.getFirstAsync<{ id: number }>(
    `SELECT c.id FROM store_categories s
     JOIN categories c ON c.id = s.category_id
     WHERE s.cnpj = ? AND c.is_income = ?`,
    cnpj,
    isIncome ? 1 : 0,
  );
  return row?.id ?? null;
}

// Grava a nota junto com o lançamento ou a compra, dentro da mesma transação.
export async function linkReceipt(
  tx: SQLiteDatabase,
  receipt: ReceiptDraft,
  link: { entryId: number } | { purchaseId: number },
  categoryId: number | null,
) {
  await tx.runAsync(
    `INSERT OR REPLACE INTO receipts
     (access_key, entry_id, purchase_id, cnpj, store, cents, issued_at, payment, items, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    receipt.accessKey,
    "entryId" in link ? link.entryId : null,
    "purchaseId" in link ? link.purchaseId : null,
    receipt.cnpj,
    receipt.store,
    receipt.cents,
    receipt.issuedAt,
    receipt.paymentLabel || receipt.payment,
    JSON.stringify(receipt.items),
    new Date().toISOString(),
  );
  if (categoryId !== null) {
    await tx.runAsync(
      "INSERT OR REPLACE INTO store_categories (cnpj, category_id) VALUES (?, ?)",
      receipt.cnpj,
      categoryId,
    );
  }
}
