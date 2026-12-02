const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
const ts = require("typescript");

// Use the Expo Drizzle adapter with SQLite in memory. The native Expo
// entrypoint is replaced because Node cannot load React Native modules.
const nativeLoader = Module._load;
const originalTsLoader = require.extensions[".ts"];
let initializeDatabase,
  getForecast,
  processDue,
  confirmCommitment,
  savePurchase;
let getCardInvoice, payCardInvoice, invoiceClosingDate, suggestFirstDue;
let listTransactions,
  removeTransaction,
  setOpeningBalance,
  editManualTransaction;
let summarizeCashFlow;

try {
  Module._load = function (name, ...args) {
    return name === "expo-sqlite" ? {} : nativeLoader.call(this, name, ...args);
  };
  require.extensions[".ts"] = (module, filename) => {
    const { outputText } = ts.transpileModule(
      fs.readFileSync(filename, "utf8"),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    );
    module._compile(outputText, filename);
  };
  ({ initializeDatabase } = require("../src/database/initializeDatabase.ts"));
  ({
    getCardInvoice,
    payCardInvoice,
    invoiceClosingDate,
    suggestFirstDue,
  } = require("../src/database/planning.ts"));
  ({
    getForecast,
    processDue,
    confirmCommitment,
    savePurchase,
  } = require("../src/database/planning.ts"));
  ({
    listTransactions,
    removeTransaction,
    setOpeningBalance,
    editManualTransaction,
  } = require("../src/database/transactions.ts"));
  ({ summarizeCashFlow } = require("../src/utils/cashFlow.ts"));
} finally {
  Module._load = nativeLoader;
  if (originalTsLoader) require.extensions[".ts"] = originalTsLoader;
  else delete require.extensions[".ts"];
}

async function ledger(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const db = {
    execAsync: async (sql) => sqlite.exec(sql),
    getFirstAsync: async (sql, ...args) => sqlite.prepare(sql).get(...args),
    getAllAsync: async (sql, ...args) => sqlite.prepare(sql).all(...args),
    runAsync: async (sql, ...args) => {
      const { changes, lastInsertRowid } = sqlite.prepare(sql).run(...args);
      return { changes, lastInsertRowId: Number(lastInsertRowid) };
    },
    prepareSync(sql) {
      const statement = sqlite.prepare(sql);
      return {
        executeSync: (args) => statement.run(...args),
        executeForRawResultSync: (args) => ({
          getAllSync() {
            statement.setReturnArrays(true);
            return statement.all(...args);
          },
        }),
      };
    },
    async withExclusiveTransactionAsync(callback) {
      sqlite.exec("BEGIN");
      try {
        await callback(db);
        sqlite.exec("COMMIT");
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  await initializeDatabase(db);
  const balance = () =>
    sqlite.prepare("SELECT value FROM wallets WHERE id = 1").get().value;
  return { db, sqlite, balance };
}

test("vencimento de cartão fica pendente e desfazer reabre somente o valor confirmado", async (t) => {
  const { db, sqlite, balance } = await ledger(t);
  sqlite.exec("INSERT INTO credit_cards (name, due_day) VALUES ('Cartão', 10)");
  await savePurchase(db, {
    card_id: 1,
    purchase_date: "2024-01-01",
    firstDue: "2024-01-10",
    description: "Mercado",
    categoryId: null,
    cents: 6000,
    installments: 1,
  });
  await processDue(db, "2024-01-10");
  assert.equal(balance(), 0);
  const { upcoming } = await getForecast(db, "2024-01-11");
  assert.equal(upcoming.length, 1);
  assert.equal(upcoming[0].cents, -6000);
  await confirmCommitment(db, upcoming[0], 2500, "2024-01-11");
  assert.equal(balance(), -25);
  assert.equal((await getForecast(db, "2024-01-11")).cards, 3500);
  const [entry] = await listTransactions(db);
  assert.equal(entry.origin.kind, "installment");
  await removeTransaction(db, entry.entry.id);
  await removeTransaction(db, entry.entry.id);
  assert.equal(balance(), 0);
  assert.equal((await getForecast(db, "2024-01-11")).cards, 6000);
});

test("fixo atrasado permanece previsto e fixo automático desfeito não relança", async (t) => {
  const { db, sqlite, balance } = await ledger(t);
  sqlite.exec(`
    INSERT INTO fixed_plans(description, category_name, cents, day, next_date, auto_confirm)
    VALUES ('Salário', 'Receita', 50000, 29, '2024-02-29', 0),
           ('Aluguel', 'Moradia', -30000, 29, '2024-02-29', 1)
  `);
  await processDue(db, "2024-02-29");
  await processDue(db, "2024-02-29");
  assert.equal(balance(), -300);
  const [entry] = await listTransactions(db);
  await removeTransaction(db, entry.entry.id);
  await processDue(db, "2024-03-01");
  assert.equal(balance(), 0);
  const forecast = await getForecast(db, "2024-03-01");
  assert.equal(forecast.income, 100000);
  assert.equal(forecast.expenses, 60000);
  assert.equal(forecast.minimum, -30000);
  await confirmCommitment(
    db,
    forecast.upcoming.find((item) => item.cents > 0),
    48000,
    "2024-03-01",
  );
  assert.equal(balance(), 480);
});

test("saldo de abertura é ajustável e fica fora do fluxo de receitas e despesas", async (t) => {
  const { db, sqlite, balance } = await ledger(t);
  await setOpeningBalance(db, 30000, "2024-01-01T15:00:00Z");
  await setOpeningBalance(db, 20000, "2024-01-02T15:00:00Z");
  sqlite.exec(
    "INSERT INTO entries(description, date, value) VALUES ('Compra','2024-01-03T15:00:00Z', -25); UPDATE wallets SET value = value - 25",
  );
  const [purchase] = await listTransactions(db);
  await editManualTransaction(
    db,
    purchase.entry.id,
    "Compra ajustada",
    3500,
    purchase.entry.date,
  );
  assert.equal(balance(), 165);
  const rows = await listTransactions(db);
  assert.equal(rows.length, 2);
  const flow = summarizeCashFlow(rows, {
    start: "2024-01-01",
    end: "2024-01-31",
  });
  assert.equal(flow.income, 0);
  assert.equal(flow.expenses, 3500);
});

test("migração mantém pagamentos legados e não altera o saldo registrado", async (t) => {
  const { db, sqlite, balance } = await ledger(t);
  sqlite.exec(`
    DROP TABLE entry_origins;
    DROP TABLE fixed_occurrences;
    ALTER TABLE fixed_plans DROP COLUMN auto_confirm;
    INSERT INTO credit_cards (name, due_day) VALUES ('Cartão antigo', 10);
    INSERT INTO card_purchases (card_id, description, purchase_date, cents, installments)
      VALUES (1, 'Compra antiga', '2024-01-02', 6000, 1);
    INSERT INTO card_installments (purchase_id, number, due, cents, remaining, posted_at_due)
      VALUES (1, 1, '2024-01-10', 6000, 0, 1);
    INSERT INTO entries(description, date, value)
      VALUES ('[Pagamento cartão] Compra antiga','2024-01-10T15:00:00Z',-60);
    UPDATE wallets SET value = -60;
  `);
  await initializeDatabase(db);
  await initializeDatabase(db);
  assert.equal(balance(), -60);
  const entries = await listTransactions(db);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].origin, null);
  assert.equal((await getForecast(db, "2024-01-11")).cards, 0);
});

test("pagamento mensal abate apenas parcelas do cartão e mês escolhidos", async (t) => {
  const { db, sqlite, balance } = await ledger(t);
  sqlite.exec(
    "INSERT INTO credit_cards (name, due_day) VALUES ('Principal', 10), ('Outro', 10)",
  );
  const purchase = {
    card_id: 1,
    purchase_date: "2024-01-01",
    firstDue: "2024-01-10",
    description: "Compra",
    categoryId: null,
    cents: 6000,
    installments: 2,
  };
  await savePurchase(db, purchase);
  await savePurchase(db, { ...purchase, cents: 5000, installments: 1 });
  await savePurchase(db, { ...purchase, card_id: 2 });
  await assert.rejects(payCardInvoice(db, 1, "2024-01", 8001, "2024-01-10"));
  assert.equal(balance(), 0);
  await payCardInvoice(db, 1, "2024-01", 4000, "2024-01-10");
  const january = await getCardInvoice(db, 1, "2024-01");
  assert.equal(january.total, 8000);
  assert.equal(january.paid, 4000);
  assert.deepEqual(
    january.items.map((part) => part.remaining),
    [0, 4000],
  );
  assert.equal((await getCardInvoice(db, 1, "2024-02")).remaining, 3000);
  assert.equal((await getCardInvoice(db, 2, "2024-01")).remaining, 3000);
  const payment = (await listTransactions(db)).find(
    ({ entry }) => entry.value === -10,
  );
  await removeTransaction(db, payment.entry.id);
  assert.equal((await getCardInvoice(db, 1, "2024-01")).remaining, 5000);
  assert.equal(balance(), -30);
});

test("primeira fatura respeita o fechamento mesmo quando cai no mês anterior", () => {
  const card = { id: 1, name: "Cartão", due_day: 5, closing_day: 25 };
  assert.equal(invoiceClosingDate("2024-03", card), "2024-02-25");
  assert.equal(suggestFirstDue("2024-02-24", card), "2024-03-05");
  assert.equal(suggestFirstDue("2024-02-25", card), "2024-03-05");
  assert.equal(suggestFirstDue("2024-02-26", card), "2024-04-05");
  assert.equal(
    suggestFirstDue("2024-02-03", { ...card, closing_day: null }),
    "2024-02-05",
  );
  assert.equal(
    suggestFirstDue("2024-02-28", { ...card, due_day: 31, closing_day: 20 }),
    "2024-03-31",
  );
});

test("migração acrescenta fechamento opcional sem alterar o vencimento antigo", async (t) => {
  const { db, sqlite } = await ledger(t);
  sqlite.exec(
    "ALTER TABLE credit_cards DROP COLUMN closing_day; INSERT INTO credit_cards (name, due_day) VALUES ('Legado', 10)",
  );
  await initializeDatabase(db);
  const { card } = await getCardInvoice(db, 1, "2024-01");
  assert.equal(card.due_day, 10);
  assert.equal(card.closing_day, null);
});

test("compra sem ajuste manual é gravada na fatura calculada pelo fechamento", async (t) => {
  const { db, sqlite } = await ledger(t);
  sqlite.exec(
    "INSERT INTO credit_cards (name, due_day, closing_day) VALUES ('Cartão', 10, 3)",
  );
  const purchase = {
    card_id: 1,
    description: "Compra",
    categoryId: null,
    cents: 6000,
    installments: 1,
  };
  await savePurchase(db, { ...purchase, purchase_date: "2024-03-03" });
  await savePurchase(db, { ...purchase, purchase_date: "2024-03-04" });
  assert.equal((await getCardInvoice(db, 1, "2024-03")).total, 6000);
  assert.equal((await getCardInvoice(db, 1, "2024-04")).total, 6000);
});
