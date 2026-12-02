import type { SQLiteDatabase } from "expo-sqlite";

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
        for (const category of NATIVE_CATEGORIES) {
          await db.runAsync(
            "UPDATE categories SET icon = ? WHERE name = ?",
            category.icon,
            category.name,
          );
        }
      }
      if (!names.has("created_at")) {
        await db.execAsync(
          "ALTER TABLE categories ADD COLUMN created_at TEXT NOT NULL DEFAULT ''",
        );
      }

      const version = await db.getFirstAsync<{ user_version: number }>(
        "PRAGMA user_version",
      );
      if (version?.user_version === 0) {
        for (const category of NATIVE_CATEGORIES) {
          const existing = await db.getFirstAsync(
            "SELECT id FROM categories WHERE name = ?",
            category.name,
          );
          if (!existing) {
            await db.runAsync(
              "INSERT INTO categories (name, color, is_income, icon, created_at) VALUES (?, ?, ?, ?, ?)",
              category.name,
              category.color,
              Number(category.isIncome),
              category.icon,
              category.createdAt,
            );
          }
        }
        await db.execAsync("PRAGMA user_version = 1");
      }

      await db.execAsync(
        "INSERT OR IGNORE INTO wallets (id, value) VALUES (1, 0)",
      );
    });
  } catch (error) {
    console.error("Erro ao inicializar o banco:", error);
    throw error;
  }
}
