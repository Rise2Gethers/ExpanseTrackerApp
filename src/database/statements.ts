import type { SQLiteDatabase } from "expo-sqlite";
import { plainText, type StatementEntry } from "../utils/ofx";
import { transactionDay } from "../utils/transactionDates";
import { listPendingCommitments } from "./planning";

// statement_entries liga cada lançamento importado ao código do banco, para o
// mesmo extrato não entrar duas vezes. statement_rules guarda o que o usuário
// escolheu para cada nome do extrato: a categoria ou "esta conta é minha".
export const statementTablesSql = `
  CREATE TABLE IF NOT EXISTS statement_entries (
    import_key TEXT PRIMARY KEY NOT NULL, entry_id INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS statement_entries_entry ON statement_entries (entry_id);
  CREATE TABLE IF NOT EXISTS statement_rules (
    rule_key TEXT PRIMARY KEY NOT NULL, category_id INTEGER,
    own INTEGER NOT NULL DEFAULT 0
  );
`;

export const resetStatementsSql = `
  DELETE FROM statement_entries;
  DELETE FROM statement_rules;
`;

export type StatementRow = StatementEntry & {
  description: string;
  categoryId: number | null;
  // Motivo para conferir antes de lançar; null quando não há suspeita.
  warning: string | null;
  own: boolean;
  selected: boolean;
};

const ownKey = (name: string) => `own:${plainText(name)}`;

// Mesmo nome pode ter uma categoria ao pagar e outra ao receber.
export function categoryKey({ name, cents }: { name: string; cents: number }) {
  return `${cents > 0 ? "in" : "out"}:${plainText(name)}`;
}

const day = 86400000;
function daysBetween(a: string, b: string) {
  return Math.abs(Date.parse(a) - Date.parse(b)) / day;
}

function shift(value: string, days: number) {
  return new Date(Date.parse(value) + days * day).toISOString().slice(0, 10);
}

// Palpites para a primeira importação; as escolhas do usuário têm prioridade.
const guesses: [RegExp, string][] = [
  [/FARMA|DROGA|CLINIC|HOSPITAL|LABORATORIO/, "Saúde"],
  [
    /\bPOSTO\b|PARKING|ESTACIONA|DIGIPARE|\bUBER\b|\b99\b|PEDAGIO|COMBUSTIV/,
    "Transporte",
  ],
  [
    /\bPAO\b|PADARIA|RESTAURANTE|LANCH|PIZZA|SHAKE|\bDOCE|SUPERMERCADO|IFOOD|HORTIFRUTI|CAFETERIA/,
    "Alimentação",
  ],
  [/\bENEL\b|\bLIGHT\b|\bCLARO\b|\bVIVO\b|\bTIM\b|TELECOM|\bAGUAS\b/, "Contas"],
  [/CINEMA|NETFLIX|SPOTIFY|INGRESSO/, "Entretenimento"],
  [/\bLOJAS?\b|MAGAZINE|SHOPPING/, "Compras"],
];

function guessCategory(entry: StatementEntry) {
  if (entry.cents > 0) return null;
  const name = plainText(entry.name);
  return (
    guesses.find(([pattern]) => pattern.test(name))?.[1] ??
    (entry.kind === "boleto" ? "Contas" : null)
  );
}

const bankName = /\b(BANCO|BCO|BANK|NU PAGAMENTOS|FINANCEIRA|CARTOES)\b/;

export async function planStatement(
  db: SQLiteDatabase,
  accountId: number,
  entries: StatementEntry[],
  today = transactionDay(new Date()),
) {
  if (!entries.length) return { rows: [] as StatementRow[], imported: 0 };
  const days = entries.map((entry) => entry.day).sort();
  // Margem extra de um dia por causa do fuso; daysBetween refina depois.
  const from = shift(days[0], -4);
  const to = shift(days[days.length - 1], 5);
  const importedKeys = new Set(
    (
      await db.getAllAsync<{ import_key: string }>(
        "SELECT import_key FROM statement_entries",
      )
    ).map((row) => row.import_key),
  );
  const rules = new Map(
    (
      await db.getAllAsync<{
        rule_key: string;
        category_id: number | null;
        own: number;
      }>("SELECT * FROM statement_rules")
    ).map((row) => [row.rule_key, row]),
  );
  const stores = new Map(
    (
      await db.getAllAsync<{ cnpj: string; category_id: number }>(
        "SELECT cnpj, category_id FROM store_categories",
      )
    ).map((row) => [row.cnpj, row.category_id]),
  );
  const categories = await db.getAllAsync<{
    id: number;
    name: string;
    is_income: number;
  }>("SELECT id, name, is_income FROM categories ORDER BY id");
  const hasCards = !!(await db.getFirstAsync(
    "SELECT id FROM credit_cards LIMIT 1",
  ));
  // Lançamentos feitos à mão, por nota ou fixos, em qualquer conta: a compra
  // pode ter sido registrada em outra. Transferências contam só nesta conta.
  const existing = (
    await db.getAllAsync<{
      date: string;
      description: string;
      cents: number;
    }>(
      `SELECT e.date, e.description, CAST(ROUND(e.value * 100) AS INTEGER) AS cents
       FROM entries e
       WHERE e.value <> 0 AND e.date >= ? AND e.date < ?
         AND NOT EXISTS (SELECT 1 FROM statement_entries s WHERE s.entry_id = e.id)
       UNION ALL
       SELECT e.date, e.description,
         CASE WHEN t.from_account_id = ? THEN -t.cents ELSE t.cents END
       FROM transfers t JOIN entries e ON e.id = t.entry_id
       WHERE e.date >= ? AND e.date < ?
         AND (t.from_account_id = ? OR t.to_account_id = ?)`,
      from,
      to,
      accountId,
      from,
      to,
      accountId,
      accountId,
    )
  ).map((row) => ({ ...row, day: transactionDay(row.date), used: false }));
  const fixed = (await listPendingCommitments(db, today))
    .filter((item) => item.kind === "fixed")
    .map((item) => ({ ...item, used: false }));

  // Cada lançamento do app casa com um só do extrato, o de data mais próxima.
  function takeNearest<T extends { cents: number; used: boolean }>(
    items: T[],
    entry: StatementEntry,
    dayOf: (item: T) => string,
    limit: number,
  ) {
    const [match] = items
      .filter(
        (item) =>
          !item.used &&
          item.cents === entry.cents &&
          daysBetween(dayOf(item), entry.day) <= limit,
      )
      .sort(
        (a, b) =>
          daysBetween(dayOf(a), entry.day) - daysBetween(dayOf(b), entry.day),
      );
    if (match) match.used = true;
    return match;
  }

  function suggestCategory(entry: StatementEntry) {
    const isIncome = Number(entry.cents > 0);
    const valid = categories.filter((item) => item.is_income === isIncome);
    const learned =
      rules.get(categoryKey(entry))?.category_id ??
      (entry.cnpj ? stores.get(entry.cnpj) : undefined);
    const guess = guessCategory(entry);
    return (
      valid.find(({ id }) => id === learned)?.id ??
      valid.find(({ name }) => name === guess)?.id ??
      null
    );
  }

  let imported = 0;
  const rows: StatementRow[] = [];
  for (const entry of entries) {
    if (importedKeys.has(entry.importKey)) {
      imported++;
      continue;
    }
    const own = !!rules.get(ownKey(entry.name))?.own;
    const repeated = takeNearest(existing, entry, (item) => item.day, 3);
    const commitment = repeated
      ? undefined
      : takeNearest(fixed, entry, (item) => item.due, 10);
    let warning: string | null = null;
    if (repeated) {
      warning = `Parecido com "${repeated.description.trim() || "Sem descrição"}", já lançado no app.`;
    } else if (commitment) {
      warning = `Pode ser o valor fixo "${commitment.description}". Confirme pelas pendências.`;
    } else if (entry.kind === "investment") {
      warning = "Aplicação ou resgate: o dinheiro continua sendo seu.";
    } else if (hasCards && entry.cents < 0 && entry.kind === "invoice") {
      warning = "Pagamento de fatura: registre pela tela do cartão.";
    } else if (
      hasCards &&
      entry.cents < 0 &&
      entry.kind === "boleto" &&
      bankName.test(plainText(entry.name))
    ) {
      warning = "Boleto de banco: pode ser a fatura de um cartão.";
    }
    rows.push({
      ...entry,
      description: entry.name,
      categoryId: suggestCategory(entry),
      warning,
      own,
      selected: !own && !warning,
    });
  }
  return { rows, imported };
}

export async function setOwnAccount(
  db: SQLiteDatabase,
  name: string,
  own: boolean,
) {
  if (own) {
    await db.runAsync(
      "INSERT OR REPLACE INTO statement_rules (rule_key, category_id, own) VALUES (?, NULL, 1)",
      ownKey(name),
    );
  } else {
    await db.runAsync(
      "DELETE FROM statement_rules WHERE rule_key = ?",
      ownKey(name),
    );
  }
}

export async function importStatement(
  db: SQLiteDatabase,
  accountId: number,
  rows: Pick<
    StatementRow,
    "importKey" | "day" | "cents" | "name" | "description" | "categoryId"
  >[],
) {
  let imported = 0;
  await db.withExclusiveTransactionAsync(async (tx) => {
    if (
      !(await tx.getFirstAsync(
        "SELECT id FROM accounts WHERE id = ?",
        accountId,
      ))
    )
      throw new Error("A conta de destino não está disponível.");
    let netCents = 0;
    let count = 0;
    for (const row of rows) {
      if (
        await tx.getFirstAsync(
          "SELECT 1 FROM statement_entries WHERE import_key = ?",
          row.importKey,
        )
      )
        continue;
      const category =
        row.categoryId === null
          ? null
          : await tx.getFirstAsync<{ id: number }>(
              "SELECT id FROM categories WHERE id = ? AND is_income = ?",
              row.categoryId,
              Number(row.cents > 0),
            );
      const saved = await tx.runAsync(
        "INSERT INTO entries (description, category_id, date, value, account_id) VALUES (?, ?, ?, ?, ?)",
        row.description.trim(),
        category?.id ?? null,
        `${row.day}T15:00:00.000Z`,
        row.cents / 100,
        accountId,
      );
      await tx.runAsync(
        "INSERT INTO statement_entries (import_key, entry_id) VALUES (?, ?)",
        row.importKey,
        saved.lastInsertRowId,
      );
      if (category) {
        await tx.runAsync(
          "INSERT OR REPLACE INTO statement_rules (rule_key, category_id, own) VALUES (?, ?, 0)",
          categoryKey(row),
          category.id,
        );
      }
      netCents += row.cents;
      count++;
    }
    if (!Number.isSafeInteger(netCents))
      throw new Error("O saldo do arquivo excede o limite aceito.");
    await tx.runAsync(
      "UPDATE wallets SET value = ROUND(value + ?, 2) WHERE id = 1",
      netCents / 100,
    );
    imported = count;
  });
  return imported;
}
