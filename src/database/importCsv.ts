import type { SQLiteDatabase } from "expo-sqlite";
import { parseDay } from "./planning";
import { transactionDay } from "../utils/transactionDates";

type CsvEntry = {
  day: string;
  description: string;
  category: string;
  cents: number;
};

function normalize(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function readCsv(text: string, separator: string) {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closedQuote = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
        closedQuote = true;
      }
    } else if (char === separator || char === "\r" || char === "\n") {
      row.push(cell);
      cell = "";
      closedQuote = false;
      if (char !== separator) {
        records.push(row);
        row = [];
        if (char === "\r" && text[i + 1] === "\n") i++;
      }
    } else if (char === '"' && !cell && !closedQuote) {
      quoted = true;
    } else {
      if (closedQuote || char === '"')
        throw new Error(`Aspas inválidas no registro ${records.length + 1}.`);
      cell += char;
    }
  }
  if (quoted) throw new Error("Há um campo entre aspas que ficou aberto.");
  if (row.length || cell || closedQuote) records.push([...row, cell]);
  return records;
}

// Aceita "R$ 1.234,56", "-R$ 10,00", "R$ -10,00", "1.234" (milhar sem
// centavos) e o formato americano "1,234.56". Valor inválido vira 0.
function readAmount(value: string) {
  const parts = /^([+-]?)\s*(?:R\$)?\s*([+-]?)\s*(\S+)$/i.exec(value.trim());
  if (!parts || (parts[1] && parts[2])) return 0;
  const [, before, after, body] = parts;
  const decimal = /^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(body)
    ? body.replaceAll(".", "").replace(",", ".")
    : /^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(body)
      ? body.replaceAll(",", "")
      : body.replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(decimal)) return 0;
  const cents = Math.round(Number(decimal) * 100);
  if (!Number.isSafeInteger(cents)) return 0;
  return (before || after) === "-" ? -cents : cents;
}

function unprotect(value: string) {
  return /^'(?:\s*[=+@-]|[\t\r\n])/.test(value) ? value.slice(1) : value;
}

export function parseTransactionsCsv(input: string) {
  const text = input.trimStart();
  const separator = text.split(/\r?\n/, 1)[0].includes(";") ? ";" : ",";
  const [header = [], ...records] = readCsv(text, separator);
  const columns = header.map(normalize);
  const dateIndex = columns.indexOf("data");
  const descriptionIndex = columns.indexOf("descricao");
  const valueIndex = columns.findIndex(
    (column) => column === "valor" || column === "valor (brl)",
  );
  const categoryIndex = columns.indexOf("categoria");
  const typeIndex = columns.indexOf("tipo");
  const originIndex = columns.indexOf("origem");
  if ([dateIndex, descriptionIndex, valueIndex].includes(-1)) {
    throw new Error("O CSV precisa ter as colunas Data, Descrição e Valor.");
  }
  const entries: CsvEntry[] = [];
  const errors: string[] = [];
  let skipped = 0;
  for (const [index, row] of records.entries()) {
    if (!row.some((value) => value.trim())) continue;
    const type = normalize(row[typeIndex] ?? "");
    const origin = normalize(row[originIndex] ?? "");
    const description = unprotect(row[descriptionIndex] ?? "").trim();
    if (
      type === "transferencia" ||
      (origin && origin !== "manual") ||
      (origin === "manual" &&
        description === "Saldo inicial" &&
        !row[categoryIndex])
    ) {
      skipped++;
      continue;
    }
    const rawDay = row[dateIndex]?.trim() ?? "";
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawDay);
    const day = parseDay(iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : rawDay);
    const cents = readAmount(row[valueIndex] ?? "");
    if (
      row.length !== columns.length ||
      !day ||
      !cents ||
      (type && !["entrada", "receita", "despesa", "saida"].includes(type))
    ) {
      errors.push(
        `Registro ${index + 2}: confira a data, o valor, o tipo e as colunas.`,
      );
      continue;
    }
    const signed =
      type === "despesa" || type === "saida"
        ? -Math.abs(cents)
        : type
          ? Math.abs(cents)
          : cents;
    entries.push({
      day,
      description,
      category: unprotect(row[categoryIndex] ?? "").trim(),
      cents: signed,
    });
  }
  return { entries, errors, skipped };
}

export async function planCsvImport(
  database: SQLiteDatabase,
  accountId: number,
  entries: CsvEntry[],
) {
  if (
    !(await database.getFirstAsync(
      "SELECT id FROM accounts WHERE id = ?",
      accountId,
    ))
  ) {
    throw new Error("A conta de destino não está disponível.");
  }
  const categories = await database.getAllAsync<{
    id: number;
    name: string;
    is_income: number;
  }>("SELECT id, name, is_income FROM categories ORDER BY id");
  const existing = await database.getAllAsync<{
    date: string;
    description: string;
    value: number;
  }>(
    "SELECT date, description, value FROM entries WHERE account_id = ? AND value <> 0",
    accountId,
  );
  const count = new Map<string, number>();
  const keyFor = (day: string, description: string, cents: number) =>
    JSON.stringify([day, normalize(description), cents]);
  for (const record of existing) {
    const key = keyFor(
      transactionDay(record.date),
      record.description,
      Math.round(record.value * 100),
    );
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  const toImport = [];
  let duplicates = 0;
  let uncategorized = 0;
  for (const entry of entries) {
    const key = keyFor(entry.day, entry.description, entry.cents);
    const matches = count.get(key) ?? 0;
    if (matches > 0) {
      count.set(key, matches - 1);
      duplicates++;
      continue;
    }
    const categoryId =
      categories.find(
        (category) =>
          Boolean(category.is_income) === entry.cents > 0 &&
          normalize(category.name) === normalize(entry.category),
      )?.id ?? null;
    if (categoryId === null) uncategorized++;
    toImport.push({ ...entry, categoryId });
  }
  return { toImport, duplicates, uncategorized };
}

export async function importCsvTransactions(
  database: SQLiteDatabase,
  accountId: number,
  entries: CsvEntry[],
) {
  let imported = 0;
  await database.withExclusiveTransactionAsync(async (tx) => {
    const { toImport } = await planCsvImport(tx, accountId, entries);
    const statement = await tx.prepareAsync(
      "INSERT INTO entries (description, category_id, date, value, account_id) VALUES (?, ?, ?, ?, ?)",
    );
    let netCents = 0;
    try {
      for (const row of toImport) {
        netCents += row.cents;
        if (!Number.isSafeInteger(netCents))
          throw new Error("O saldo do arquivo excede o limite aceito.");
        await statement.executeAsync([
          row.description,
          row.categoryId,
          `${row.day}T15:00:00.000Z`,
          row.cents / 100,
          accountId,
        ]);
      }
    } finally {
      await statement.finalizeAsync();
    }
    await tx.runAsync(
      "UPDATE wallets SET value = ROUND(value + ?, 2) WHERE id = 1",
      netCents / 100,
    );
    imported = toImport.length;
  });
  return imported;
}
