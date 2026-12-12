import type { SQLiteDatabase } from "expo-sqlite";

export const primaryAccountId = 1;
export const defaultAccountName = "Conta principal";

export const accountTablesSql = `
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE
  );
  INSERT OR IGNORE INTO accounts (id, name) VALUES (1, 'Conta principal');
`;

export const transferTableSql = `
  CREATE TABLE IF NOT EXISTS transfers (
    entry_id INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
    from_account_id INTEGER NOT NULL REFERENCES accounts(id),
    to_account_id INTEGER NOT NULL REFERENCES accounts(id),
    cents INTEGER NOT NULL CHECK(cents > 0),
    CHECK(from_account_id <> to_account_id)
  );
  CREATE INDEX IF NOT EXISTS entries_account_id ON entries(account_id);
  CREATE INDEX IF NOT EXISTS entries_date ON entries(date);
`;

export type Account = { id: number; name: string; balance: number };

export async function listAccounts(database: SQLiteDatabase) {
  return database.getAllAsync<Account>(`
    WITH movement(account_id, cents) AS (
      SELECT account_id, CAST(ROUND(value * 100) AS INTEGER) FROM entries
      UNION ALL SELECT from_account_id, -cents FROM transfers
      UNION ALL SELECT to_account_id, cents FROM transfers
    ),
    other_balances AS (
      SELECT account_id, SUM(cents) AS cents FROM movement
      WHERE account_id <> 1 GROUP BY account_id
    )
    SELECT a.id, a.name,
      CASE WHEN a.id = 1 THEN
        ROUND(COALESCE((SELECT value FROM wallets WHERE id = 1), 0)
          - COALESCE((SELECT SUM(cents) FROM other_balances), 0) / 100.0, 2)
      ELSE COALESCE(b.cents, 0) / 100.0 END AS balance
    FROM accounts a LEFT JOIN other_balances b ON b.account_id = a.id
    ORDER BY a.id
  `);
}

export async function accountChoices(database: SQLiteDatabase) {
  return database.getAllAsync<Pick<Account, "id" | "name">>(
    "SELECT id, name FROM accounts ORDER BY id",
  );
}

export async function saveAccount(
  database: SQLiteDatabase,
  name: string,
  id?: number,
) {
  const label = name.trim();
  if (!label || label.length > 50)
    throw new Error("Informe um nome com até 50 caracteres.");
  await database.withExclusiveTransactionAsync(async (tx) => {
    if (
      await tx.getFirstAsync(
        "SELECT id FROM accounts WHERE name = ? COLLATE NOCASE AND id <> ?",
        label,
        id ?? 0,
      )
    )
      throw new Error("Já existe uma conta com esse nome.");

    if (id === undefined) {
      await tx.runAsync("INSERT INTO accounts (name) VALUES (?)", label);
    } else {
      const updated = await tx.runAsync(
        "UPDATE accounts SET name = ? WHERE id = ?",
        label,
        id,
      );
      if (!updated.changes) throw new Error("Conta não encontrada.");
    }
  });
}

export async function transferBetweenAccounts(
  database: SQLiteDatabase,
  fromId: number,
  toId: number,
  cents: number,
  date: string,
) {
  if (fromId === toId) throw new Error("Escolha duas contas diferentes.");
  if (!Number.isSafeInteger(cents) || cents <= 0)
    throw new Error("Informe um valor válido.");
  if (!Number.isFinite(Date.parse(date)))
    throw new Error("Informe uma data válida.");
  await database.withExclusiveTransactionAsync(async (tx) => {
    const accounts = await accountChoices(tx);
    const from = accounts.find(({ id }) => id === fromId);
    const to = accounts.find(({ id }) => id === toId);
    if (!from || !to) throw new Error("Uma das contas não está disponível.");
    const record = await tx.runAsync(
      "INSERT INTO entries (description, date, value, account_id) VALUES (?, ?, 0, ?)",
      `${from.name} → ${to.name}`,
      date,
      fromId,
    );
    await tx.runAsync(
      "INSERT INTO transfers (entry_id, from_account_id, to_account_id, cents) VALUES (?, ?, ?, ?)",
      record.lastInsertRowId,
      fromId,
      toId,
      cents,
    );
  });
}

// Só exclui contas vazias: sem lançamentos (inclusive saldo inicial) e sem
// transferências, e sem cartões ou valores fixos ligados a ela. A conta
// principal nunca é excluída.
export async function deleteAccount(database: SQLiteDatabase, id: number) {
  if (id === primaryAccountId)
    throw new Error("A conta principal não pode ser excluída.");
  await database.withExclusiveTransactionAsync(async (tx) => {
    const used = await tx.getFirstAsync(
      `SELECT 1 FROM entries WHERE account_id = ?
       UNION ALL SELECT 1 FROM transfers WHERE from_account_id = ? OR to_account_id = ?
       UNION ALL SELECT 1 FROM credit_cards WHERE account_id = ?
       UNION ALL SELECT 1 FROM fixed_plans WHERE account_id = ?
       LIMIT 1`,
      id,
      id,
      id,
      id,
      id,
    );
    if (used) {
      throw new Error(
        "Esta conta tem lançamentos, transferências, cartões ou valores fixos vinculados. Remova-os ou troque a conta deles antes.",
      );
    }
    await tx.runAsync("DELETE FROM accounts WHERE id = ?", id);
  });
}
