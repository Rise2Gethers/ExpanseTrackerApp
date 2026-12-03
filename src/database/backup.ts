import type { SQLiteDatabase } from "expo-sqlite";
import { listTransactions } from "./transactions";
import { displayDay, transactionDay } from "../utils/transactionDates";

const tables = [
  "categories", "wallets", "entries", "fixed_plans", "credit_cards",
  "card_purchases", "card_installments", "fixed_occurrences", "entry_origins",
  "notification_preferences",
] as const;
const format = "expanse-tracker-backup";
type Row = Record<string, string | number | null>;
type Backup = {
  format: typeof format;
  version: 1;
  createdAt: string;
  tables: Record<(typeof tables)[number], Row[]>;
};
type Column = { name: string; type: string; pk: number; notnull: number };

export async function createBackup(database: SQLiteDatabase) {
  const backup: Backup = {
    format, version: 1, createdAt: new Date().toISOString(),
    tables: {} as Backup["tables"],
  };
  await database.withExclusiveTransactionAsync(async (transaction) => {
    for (const table of tables) {
      backup.tables[table] = await transaction.getAllAsync<Row>(`SELECT * FROM ${table}`);
    }
  });
  return backup;
}

function validValue(value: unknown, column: Column) {
  if (value === null) return !column.notnull && !column.pk;
  if (column.type === "TEXT") return typeof value === "string";
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  return column.type === "REAL" || Number.isSafeInteger(value);
}

export class BackupValidationError extends Error {}

export async function readBackup(database: SQLiteDatabase, text: string): Promise<Backup> {
  let backup;
  try {
    backup = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new BackupValidationError("O conteúdo do arquivo não é um JSON legível.");
  }
  if (backup?.format !== format || backup.version !== 1 ||
      typeof backup.createdAt !== "string" || !Number.isFinite(Date.parse(backup.createdAt))) {
    throw new BackupValidationError("Este arquivo usa um formato de backup incompatível.");
  }
  for (const table of tables) {
    const columns = await database.getAllAsync<Column>(`PRAGMA table_info(${table})`);
    const rows = backup.tables?.[table];
    if (!Array.isArray(rows) || rows.some((row) =>
      !row || Object.keys(row).length !== columns.length ||
      columns.some((column) => !validValue(row[column.name], column))
    )) {
      throw new BackupValidationError(`Os dados de ${table} são incompatíveis com esta versão do app.`);
    }
  }
  if (!backup.tables.wallets.some((row: Row) => row.id === 1)) {
    throw new BackupValidationError("O saldo está ausente no backup.");
  }
  return backup;
}

export async function restoreBackup(database: SQLiteDatabase, backup: Backup) {
  await database.withExclusiveTransactionAsync(async (transaction) => {
    for (const table of [...tables].reverse()) {
      await transaction.execAsync(`DELETE FROM ${table}`);
    }
    for (const table of tables) {
      const columns = await transaction.getAllAsync<Column>(`PRAGMA table_info(${table})`);
      const names = columns.map(({ name }) => name);
      const placeholders = names.map(() => "?").join(", ");
      const statement = await transaction.prepareAsync(
        `INSERT INTO ${table} (${names.join(", ")}) VALUES (${placeholders})`,
      );
      try {
        for (const row of backup.tables[table]) {
          await statement.executeAsync(names.map((name) => row[name]));
        }
      } finally {
        await statement.finalizeAsync();
      }
    }
    if ((await transaction.getAllAsync("PRAGMA foreign_key_check")).length > 0) {
      throw new Error("O backup contém referências inválidas");
    }
  });
}

function csvText(value: string) {
  // Planilhas podem interpretar texto iniciado por estes caracteres como fórmula.
  const safe = /^(?:\s*[=+@-]|[\t\r\n])/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export async function exportTransactionsCsv(database: SQLiteDatabase) {
  const rows = (await listTransactions(database)).map(({ entry, categoryName, origin }) => {
    const day = transactionDay(entry.date);
    const source = origin?.kind === "fixed" ? "Fixo" :
      origin?.kind === "installment" ? "Cartão" : "Manual";
    return [
      day ? displayDay(day) : "",
      csvText(categoryName ?? ""),
      csvText(entry.description),
      entry.value < 0 ? "Despesa" : "Entrada",
      entry.value.toFixed(2).replace(".", ","),
      source,
    ].join(";");
  });
  return "\uFEFF" + ["Data;Categoria;Descrição;Tipo;Valor (BRL);Origem", ...rows, ""].join("\r\n");
}
