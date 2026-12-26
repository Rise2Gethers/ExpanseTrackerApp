import { budgetGoalTablesSql } from "./budgetGoals";
import { accountTablesSql, transferTableSql } from "./accounts";
import type { SQLiteDatabase } from "expo-sqlite";
import { planningTableSql, processDue } from "./planning";
import { receiptTablesSql } from "./receipts";
import { statementTablesSql } from "./statements";

// Seed das categorias nativas.
// Cada categoria já inclui o ícone e o createdAt.
// O timestamp é fixo e ordenado para garantir a sequência de exibição na ManageScreen.
const NATIVE_CATEGORIES = [
  // ── Despesas ─────────────────────────────────────────────────────────
  {
    name: "Alimentação",
    color: "#FF6B6B",
    isIncome: false,
    icon: "silverware-fork-knife",
    createdAt: "2025-01-01T00:00:00.000Z",
  },
  {
    name: "Transporte",
    color: "#4ECDC4",
    isIncome: false,
    icon: "bus",
    createdAt: "2025-01-01T00:00:01.000Z",
  },
  {
    name: "Entretenimento",
    color: "#45B7D1",
    isIncome: false,
    icon: "party-popper",
    createdAt: "2025-01-01T00:00:02.000Z",
  },
  {
    name: "Compras",
    color: "#96CEB4",
    isIncome: false,
    icon: "shopping",
    createdAt: "2025-01-01T00:00:03.000Z",
  },
  {
    name: "Contas",
    color: "#FFEAA7",
    isIncome: false,
    icon: "file-document-outline",
    createdAt: "2025-01-01T00:00:04.000Z",
  },
  {
    name: "Saúde",
    color: "#FF8A80",
    isIncome: false,
    icon: "hospital-box-outline",
    createdAt: "2025-01-01T00:00:05.000Z",
  },
  // ── Receitas ─────────────────────────────────────────────────────────
  {
    name: "Salário",
    color: "#2ECC71",
    isIncome: true,
    icon: "cash",
    createdAt: "2025-01-01T00:00:06.000Z",
  },
  {
    name: "Freelance",
    color: "#27AE60",
    isIncome: true,
    icon: "laptop",
    createdAt: "2025-01-01T00:00:07.000Z",
  },
];

// Insere as categorias nativas ausentes. Também é usada depois de apagar todos
// os dados, para que o app não fique sem nenhuma categoria.
export async function seedNativeCategories(db: SQLiteDatabase) {
  for (const category of NATIVE_CATEGORIES) {
    const isIncome = Number(category.isIncome);
    await db.runAsync(
      `INSERT INTO categories (name, color, is_income, icon, created_at)
       SELECT ?, ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM categories WHERE name = ? AND is_income = ?
       )`,
      category.name,
      category.color,
      isIncome,
      category.icon,
      category.createdAt,
      category.name,
      isIncome,
    );
    await db.runAsync(
      `UPDATE categories SET icon = ?
       WHERE name = ? AND is_income = ? AND created_at = ''
         AND icon = 'dots-horizontal'`,
      category.icon,
      category.name,
      isIncome,
    );
  }
}

export async function initializeDatabase(db: SQLiteDatabase) {
  try {
    await db.withExclusiveTransactionAsync(async (db) => {
      // CREATE TABLE IF NOT EXISTS = idempotente: não quebra se as tabelas já existirem.
      await db.execAsync(`
      CREATE TABLE IF NOT EXISTS categories (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT    NOT NULL,
        color      TEXT    NOT NULL,
        is_income  INTEGER NOT NULL DEFAULT 0,
        icon       TEXT    NOT NULL DEFAULT 'dots-horizontal',
        created_at TEXT    NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS entries (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        description TEXT    NOT NULL,
        category_id INTEGER,
        date        TEXT    NOT NULL,
        value       REAL    NOT NULL,
        FOREIGN KEY (category_id) REFERENCES categories(id)
      );

      CREATE TABLE IF NOT EXISTS wallets (
        id    INTEGER PRIMARY KEY AUTOINCREMENT,
        value REAL    NOT NULL
      );
    `);

      await db.execAsync(accountTablesSql);
      const entryColumns = await db.getAllAsync<{ name: string }>(
        "PRAGMA table_info(entries)",
      );
      if (!entryColumns.some(({ name }) => name === "account_id")) {
        await db.execAsync(
          "ALTER TABLE entries ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1",
        );
      }
      await db.execAsync(transferTableSql);
      await db.execAsync(planningTableSql);
      await db.execAsync(receiptTablesSql);
      await db.execAsync(statementTablesSql);
      await db.execAsync(budgetGoalTablesSql);
      const fixedColumns = await db.getAllAsync<{ name: string }>(
        "PRAGMA table_info(fixed_plans)",
      );
      if (!fixedColumns.some(({ name }) => name === "auto_confirm")) {
        await db.execAsync(
          "ALTER TABLE fixed_plans ADD COLUMN auto_confirm INTEGER NOT NULL DEFAULT 0",
        );
      }
      if (!fixedColumns.some(({ name }) => name === "last_posted_date")) {
        await db.execAsync(
          "ALTER TABLE fixed_plans ADD COLUMN last_posted_date TEXT",
        );
      }
      // Valores fixos e cartões anteriores à escolha de conta usam a principal.
      if (!fixedColumns.some(({ name }) => name === "account_id")) {
        await db.execAsync(
          "ALTER TABLE fixed_plans ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1",
        );
      }
      const installmentColumns = await db.getAllAsync<{ name: string }>(
        "PRAGMA table_info(card_installments)",
      );
      if (!installmentColumns.some(({ name }) => name === "posted_at_due")) {
        await db.execAsync(
          "ALTER TABLE card_installments ADD COLUMN posted_at_due INTEGER NOT NULL DEFAULT 0",
        );
      }
      const purchaseColumns = await db.getAllAsync<{ name: string }>(
        "PRAGMA table_info(card_purchases)",
      );
      if (!purchaseColumns.some(({ name }) => name === "subscription_id")) {
        await db.execAsync(
          "ALTER TABLE card_purchases ADD COLUMN subscription_id INTEGER",
        );
      }
      const cardColumns = await db.getAllAsync<{ name: string }>(
        "PRAGMA table_info(credit_cards)",
      );
      if (!cardColumns.some(({ name }) => name === "closing_day")) {
        await db.execAsync(
          "ALTER TABLE credit_cards ADD COLUMN closing_day INTEGER",
        );
      }
      if (!cardColumns.some(({ name }) => name === "account_id")) {
        await db.execAsync(
          "ALTER TABLE credit_cards ADD COLUMN account_id INTEGER NOT NULL DEFAULT 1",
        );
      }
      if (cardColumns.some(({ name }) => name === "expiry")) {
        await db.execAsync("ALTER TABLE credit_cards DROP COLUMN expiry");
      }

      const columns = await db.getAllAsync<{ name: string }>(
        "PRAGMA table_info(categories)",
      );
      const names = new Set(columns.map(({ name }) => name));
      if (!names.has("is_income")) {
        await db.execAsync(`
        ALTER TABLE categories ADD COLUMN is_income INTEGER NOT NULL DEFAULT 0;
        UPDATE entries SET value = -ABS(value);
      `);
      }
      if (!names.has("icon")) {
        await db.execAsync(
          "ALTER TABLE categories ADD COLUMN icon TEXT NOT NULL DEFAULT 'dots-horizontal'",
        );
      }
      if (!names.has("created_at")) {
        await db.execAsync(
          "ALTER TABLE categories ADD COLUMN created_at TEXT NOT NULL DEFAULT ''",
        );
      }

      const version = await db.getFirstAsync<{ user_version: number }>(
        "PRAGMA user_version",
      );
      // Recupera as categorias padrão uma vez, inclusive em bancos já inicializados.
      if ((version?.user_version ?? 0) < 2) {
        await seedNativeCategories(db);
        await db.execAsync("PRAGMA user_version = 2");
      }

      await db.execAsync(
        "INSERT OR IGNORE INTO wallets (id, value) VALUES (1, 0)",
      );
    });
    await processDue(db);
  } catch (error) {
    console.error("Erro ao inicializar o banco:", error);
    throw error;
  }
}
