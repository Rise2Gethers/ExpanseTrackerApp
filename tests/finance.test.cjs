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
let getCardInvoice,
  payCardInvoice,
  invoiceClosingDate,
  suggestFirstDue,
  listPendingCommitments,
  saveSubscription,
  cancelSubscription,
  deletePurchase,
  deleteFixedPlan;
let listTransactions,
  removeTransaction,
  setOpeningBalance,
  editManualTransaction;
let matchesRange;
let summarizeInsights, previousRange, periodRange, loadRange;
let parseOfx, decodeText, planStatement, importStatement, setOwnAccount;
let parseNfceQr, parseNfcePage, validAccessKey, storeName, findReceipt, storeCategory, receiptForEntry;
let listAccounts, saveAccount, transferBetweenAccounts, deleteAccount;
let listCategoryBudgets, saveCategoryBudget, listSavingsGoals, saveSavingsGoal;
let seedNativeCategories;
let parseTransactionsCsv, planCsvImport, importCsvTransactions;
let createBackup, readBackup, restoreBackup, exportTransactionsCsv;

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
  ({ initializeDatabase, seedNativeCategories } = require("../src/database/initializeDatabase.ts"));
  ({
    getCardInvoice,
    payCardInvoice,
    invoiceClosingDate,
    suggestFirstDue,
    listPendingCommitments,
    saveSubscription,
    cancelSubscription,
    deletePurchase,
    deleteFixedPlan,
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
  ({ createBackup, readBackup, restoreBackup, exportTransactionsCsv } = require("../src/database/backup.ts"));
  ({ listAccounts, saveAccount, transferBetweenAccounts, deleteAccount } = require("../src/database/accounts.ts"));
  ({ parseTransactionsCsv, planCsvImport, importCsvTransactions } = require("../src/database/importCsv.ts"));
  ({ listCategoryBudgets, saveCategoryBudget, listSavingsGoals, saveSavingsGoal } = require("../src/database/budgetGoals.ts"));
  ({ matchesRange } = require("../src/utils/transactionDates.ts"));
  ({ summarizeInsights, previousRange, periodRange, loadRange } = require("../src/utils/insights.ts"));
  ({ parseNfceQr, parseNfcePage, validAccessKey, storeName } = require("../src/utils/nfce.ts"));
  ({ findReceipt, storeCategory, receiptForEntry } = require("../src/database/receipts.ts"));
  ({ parseOfx } = require("../src/utils/ofx.ts"));
  ({ decodeText } = require("../src/utils/decodeText.ts"));
  ({ planStatement, importStatement, setOwnAccount } = require("../src/database/statements.ts"));
} finally {
  Module._load = nativeLoader;
  if (originalTsLoader) require.extensions[".ts"] = originalTsLoader;
  else delete require.extensions[".ts"];
}

async function ledger(t) {
  const sqlite = new DatabaseSync(":memory:");
  const db = {
    execAsync: async (sql) => sqlite.exec(sql),
    getFirstAsync: async (sql, ...args) => sqlite.prepare(sql).get(...args),
    getAllAsync: async (sql, ...args) => sqlite.prepare(sql).all(...args),
    runAsync: async (sql, ...args) => {
      const { changes, lastInsertRowid } = sqlite.prepare(sql).run(...args);
      return { changes, lastInsertRowId: Number(lastInsertRowid) };
    },
    async prepareAsync(sql) {
      const statement = sqlite.prepare(sql);
      return {
        executeAsync: async (args) => statement.run(...args),
        finalizeAsync: async () => {},
      };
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
  // O saldo fica guardado à parte em wallets (instalações antigas podem ter
  // saldo sem lançamentos correspondentes, por isso ele não é recalculado).
  // Toda operação do app precisa mantê-lo igual à soma dos lançamentos: ao fim
  // de cada teste conferimos isso, salvo nos que alteram wallets diretamente.
  const ledger = { db, sqlite, balance, legacyBalance: false };
  t.after(() => {
    try {
      if (ledger.legacyBalance) return;
      const sum = sqlite
        .prepare("SELECT COALESCE(SUM(CAST(ROUND(value * 100) AS INTEGER)), 0) AS cents FROM entries")
        .get().cents;
      assert.equal(Math.round(balance() * 100), sum, "saldo divergiu da soma dos lançamentos");
    } finally {
      sqlite.close();
    }
  });
  return ledger;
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
  const flow = summarizeInsights(rows, {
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
  assert.equal(suggestFirstDue("2024-02-25", card), "2024-04-05");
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
  await savePurchase(db, { ...purchase, purchase_date: "2024-03-02" });
  await savePurchase(db, { ...purchase, purchase_date: "2024-03-03" });
  assert.equal((await getCardInvoice(db, 1, "2024-03")).total, 6000);
  assert.equal((await getCardInvoice(db, 1, "2024-04")).total, 6000);
});

test("fixo automático antecipado não duplica na data e pode ser reaberto", async (t) => {
  const { db, sqlite, balance } = await ledger(t);
  sqlite.exec(
    "INSERT INTO fixed_plans (description, category_name, cents, day, next_date, auto_confirm) VALUES ('Aluguel','Moradia',-90000,10,'2024-03-10',1)",
  );
  const [upcoming] = await listPendingCommitments(db, "2024-03-03");
  assert.ok(upcoming.id < 0);
  await confirmCommitment(db, upcoming, 90000, "2024-03-03");
  await assert.rejects(confirmCommitment(db, upcoming, 90000, "2024-03-03"));
  assert.equal((await getForecast(db, "2024-03-03")).expenses, 0);
  await processDue(db, "2024-03-10");
  assert.equal(balance(), -900);
  assert.equal((await listTransactions(db)).length, 1);
  const [record] = await listTransactions(db);
  await removeTransaction(db, record.entry.id);
  assert.equal(balance(), 0);
  const reopened = await listPendingCommitments(db, "2024-03-10");
  assert.equal(reopened.filter((item) => item.due === "2024-03-10").length, 1);
  assert.equal((await getForecast(db, "2024-03-10")).expenses, 90000);
});

test("parcelas entram no dia do fechamento, inclusive quando vencem no mês seguinte", async (t) => {
  const { db, sqlite } = await ledger(t);
  sqlite.exec(
    "INSERT INTO credit_cards (name, due_day, closing_day) VALUES ('Com corte',5,25), ('Sem corte',5,NULL)",
  );
  const purchase = {
    description: "Compra",
    categoryId: null,
    cents: 1000,
    installments: 1,
    purchase_date: "2024-02-21",
    firstDue: "2024-03-05",
  };
  await savePurchase(db, { ...purchase, card_id: 1 });
  await savePurchase(db, { ...purchase, card_id: 2 });
  assert.equal((await listPendingCommitments(db, "2024-02-24")).length, 0);
  const closed = await listPendingCommitments(db, "2024-02-25");
  assert.equal(closed.length, 1);
  assert.equal(closed[0].closingDate, "2024-02-25");
  assert.equal(closed[0].due, "2024-03-05");
  assert.equal((await listPendingCommitments(db, "2024-03-06")).length, 2);
});

test("backup restaura o saldo, lançamentos e cartões e reverte uma restauração inválida", async (t) => {
  const fixture = await ledger(t);
  fixture.legacyBalance = true; // grava direto no banco, fora das operações do app
  const { db, sqlite, balance } = fixture;
  sqlite.exec(`
    UPDATE wallets SET value = 42.5 WHERE id = 1;
    INSERT INTO entries (description, date, value)
      VALUES ('Mercado', '2026-12-03T12:00:00Z', -7.5);
    INSERT INTO credit_cards (name, due_day, closing_day) VALUES ('Cartão', 10, 3);
  `);
  const backup = await readBackup(db, JSON.stringify(await createBackup(db)));
  sqlite.exec("DELETE FROM entries; DELETE FROM credit_cards; UPDATE wallets SET value = 0;");
  await restoreBackup(db, backup);
  assert.equal(balance(), 42.5);
  assert.equal((await listTransactions(db))[0].entry.description, "Mercado");
  assert.equal(sqlite.prepare("SELECT closing_day FROM credit_cards").get().closing_day, 3);

  const invalid = structuredClone(backup);
  invalid.tables.entries.push(invalid.tables.entries[0]);
  invalid.tables.wallets[0].value = 999;
  await assert.rejects(restoreBackup(db, invalid));
  assert.equal(balance(), 42.5);
  assert.equal((await listTransactions(db)).length, 1);
  await assert.rejects(readBackup(db, JSON.stringify({ ...backup, version: 8 })));
});

test("CSV preserva acentos, valores e aspas e protege descrições tratadas como fórmulas", async (t) => {
  const fixture = await ledger(t);
  fixture.legacyBalance = true; // grava direto no banco, fora das operações do app
  const { db, sqlite } = fixture;
  sqlite.prepare("INSERT INTO entries (description, date, value) VALUES (?, ?, ?)").run(
    '=1+1;"café"', "2026-12-03T12:00:00Z", -12.34
  );
  assert.equal(
    await exportTransactionsCsv(db),
    "\uFEFFData;Categoria;Descrição;Tipo;Valor (BRL);Origem\r\n" +
      "03/12/2026;\"\";\"'=1+1;\"\"café\"\"\";Despesa;-12,34;Manual\r\n"
  );
});

test("transferência move saldo entre contas, aparece uma vez e não entra no fluxo de caixa", async (t) => {
  const { db, balance } = await ledger(t);
  const date = "2026-12-03T12:00:00Z";
  await saveAccount(db, "Segundo banco");
  await setOpeningBalance(db, 185000, date);
  await setOpeningBalance(db, 15000, date, 2);
  await assert.rejects(transferBetweenAccounts(db, 1, 1, 35000, date));
  await assert.rejects(transferBetweenAccounts(db, 1, 999, 35000, date));

  await transferBetweenAccounts(db, 1, 2, 35000, date);
  assert.deepEqual((await listAccounts(db)).map(({ balance }) => balance), [1500, 500]);
  assert.equal(balance(), 2000);
  const rows = await listTransactions(db);
  const transfers = rows.filter((row) => row.transfer);
  assert.equal(transfers.length, 1);
  assert.equal(transfers[0].transfer.cents, 35000);
  const flow = summarizeInsights(rows, { start: "2026-12-01", end: "2026-12-31" });
  assert.equal(flow.income + flow.expenses, 0);
  await assert.rejects(editManualTransaction(db, transfers[0].entry.id, "", 1, date));

  const backup = await readBackup(db, JSON.stringify(await createBackup(db)));
  await removeTransaction(db, transfers[0].entry.id);
  assert.deepEqual((await listAccounts(db)).map(({ balance }) => balance), [1850, 150]);
  await restoreBackup(db, backup);
  assert.deepEqual((await listAccounts(db)).map(({ balance }) => balance), [1500, 500]);
  assert.equal(balance(), 2000);
});

test("backup da versão anterior restaura lançamentos na conta padrão", async (t) => {
  const { db, balance } = await ledger(t);
  await setOpeningBalance(db, 4250, "2026-12-03T12:00:00Z");
  const legacy = await createBackup(db);
  legacy.version = 1;
  delete legacy.tables.transfers;
  delete legacy.tables.accounts;
  for (const row of legacy.tables.entries) delete row.account_id;
  await saveAccount(db, "Outra conta");
  await restoreBackup(db, await readBackup(db, JSON.stringify(legacy)));
  assert.deepEqual((await listAccounts(db)).map(({ balance }) => balance), [42.5]);
  assert.equal(balance(), 42.5);
  assert.equal((await listTransactions(db))[0].entry.accountId, 1);
});

test("CSV importa na conta selecionada e evita duplicação ao repetir o arquivo", async (t) => {
  const { db, balance } = await ledger(t);
  await saveAccount(db, "Banco");
  const file = "\uFEFFData;Categoria;Descrição;Tipo;Valor (BRL);Origem\r\n" +
    '03/12/2026;Alimentação;"Café; pão";Despesa;12,50;Manual\r\n' +
    '03/12/2026;Alimentação;"Café; pão";Despesa;12,50;Manual\r\n' +
    '2026-12-03;;"Um\ncrédito";Entrada;1.500,00;Manual\r\n' +
    "03/12/2026;;Entre contas;Transferência;10,00;Entre contas\r\n" +
    "03/12/2026;;Saldo inicial;Entrada;10,00;Manual\r\n";
  const parsed = parseTransactionsCsv(file);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.skipped, 2);
  const preview = await planCsvImport(db, 2, parsed.entries);
  assert.equal(preview.toImport.length, 3);
  assert.equal(preview.uncategorized, 1);
  assert.equal(await importCsvTransactions(db, 2, parsed.entries), 3);
  assert.equal(await importCsvTransactions(db, 2, parsed.entries), 0);
  assert.equal(balance(), 1475);
  assert.deepEqual((await listAccounts(db)).map((account) => account.balance), [0, 1475]);
  assert.equal((await listTransactions(db)).filter((row) => row.entry.accountId === 2).length, 3);
  assert.equal((await planCsvImport(db, 1, parsed.entries)).duplicates, 0);
});

test("CSV aceita vírgula como delimitador e sinal no valor e identifica datas e formatos inválidos", () => {
  const parsed = parseTransactionsCsv('Data,Descrição,Valor\n2026-12-05,"Mercado, feira",-29.90\n31/02/2026,Ruim,4.20\n');
  assert.deepEqual(parsed.entries, [{ day: "2026-12-05", description: "Mercado, feira", category: "", cents: -2990 }]);
  assert.match(parsed.errors[0], /Registro 3/);
  assert.throws(() => parseTransactionsCsv('Data;Descrição;Valor\n2026-12-05;"Faltou fechar;12'), /aspas/);
});

test("CSV exportado sinaliza saldo inicial para evitar reimportá-lo", async (t) => {
  const { db } = await ledger(t);
  await setOpeningBalance(db, 10000, "2026-12-03T12:00:00Z");
  const parsed = parseTransactionsCsv(await exportTransactionsCsv(db));
  assert.equal(parsed.skipped, 1);
  assert.equal(parsed.entries.length, 0);
});

test("limite recorrente soma despesas no mês de Brasília e ignora entradas e transferências", async (t) => {
  const fixture = await ledger(t);
  fixture.legacyBalance = true; // grava direto no banco, fora das operações do app
  const { db, sqlite } = fixture;
  const category = sqlite.prepare("SELECT id FROM categories WHERE name = 'Alimentação'").get().id;
  const insert = sqlite.prepare("INSERT INTO entries (description, category_id, date, value, account_id) VALUES ('Teste', ?, ?, ?, ?)");
  await saveAccount(db, "Outra conta");
  insert.run(category, "2026-12-01T02:59:00Z", -10, 1);
  insert.run(category, "2026-12-01T03:00:00Z", -12.25, 1);
  insert.run(category, "2027-01-01T02:59:00Z", -9.50, 2);
  insert.run(category, "2027-01-01T03:00:00Z", -8, 2);
  insert.run(category, "2026-12-15T14:00:00Z", 20, 1);
  await transferBetweenAccounts(db, 1, 2, 5000, "2026-12-03T12:00:00Z");
  await saveCategoryBudget(db, category, 2000);
  assert.equal((await listCategoryBudgets(db, "2026-11"))[0].spentCents, 1000);
  assert.deepEqual((await listCategoryBudgets(db, "2026-12"))[0], {
    categoryId: category, name: "Alimentação", limitCents: 2000, spentCents: 2175,
  });
  assert.equal((await listCategoryBudgets(db, "2027-01"))[0].spentCents, 800);
});

test("meta preserva saldo e progresso no backup; backups antigos seguem utilizáveis", async (t) => {
  const { db, sqlite, balance } = await ledger(t);
  await setOpeningBalance(db, 10000, "2026-12-03T12:00:00Z");
  await saveSavingsGoal(db, { name: "Reserva", targetCents: 50000, savedCents: 20000 });
  const [goal] = await listSavingsGoals(db);
  assert.equal(balance(), 100);
  await saveSavingsGoal(db, { ...goal, savedCents: 55000 });
  const backup = await readBackup(db, JSON.stringify(await createBackup(db)));
  sqlite.exec("DELETE FROM savings_goals");
  await restoreBackup(db, backup);
  assert.equal((await listSavingsGoals(db))[0].savedCents, 55000);
  assert.equal(balance(), 100);
  const legacy = structuredClone(backup);
  legacy.version = 2;
  delete legacy.tables.category_budgets;
  delete legacy.tables.savings_goals;
  await restoreBackup(db, await readBackup(db, JSON.stringify(legacy)));
  assert.equal((await listSavingsGoals(db)).length, 0);
  assert.equal(balance(), 100);
});

test("assinatura lança uma cobrança por mês na fatura e para ao cancelar", async (t) => {
  const { db, sqlite } = await ledger(t);
  sqlite.exec("INSERT INTO credit_cards (name, due_day, closing_day) VALUES ('Cartão', 10, 3)");
  await saveSubscription(db, {
    cardId: 1, description: "Streaming", categoryId: null, cents: 3990, firstDate: "2024-01-15",
  }, "2024-01-20");
  await processDue(db, "2024-03-20");
  await processDue(db, "2024-03-20");
  const charges = sqlite.prepare(
    "SELECT purchase_date, installments FROM card_purchases WHERE subscription_id = 1 ORDER BY purchase_date",
  ).all();
  assert.deepEqual(charges.map((row) => row.purchase_date), ["2024-01-15", "2024-02-15", "2024-03-15"]);
  assert.ok(charges.every((row) => row.installments === 1));
  // Cobrança de 15/03 cai na fatura de abril (fechamento dia 3).
  assert.equal((await getCardInvoice(db, 1, "2024-04")).total, 3990);
  await cancelSubscription(db, 1);
  await processDue(db, "2024-06-20");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM card_purchases").get().n, 3);
});

test("pendências mostram fixos só até o fim do mês, sem esconder os atrasados", async (t) => {
  const { db, sqlite } = await ledger(t);
  sqlite.exec(`
    INSERT INTO fixed_plans(description, category_name, cents, day, next_date, auto_confirm)
    VALUES ('Salário', 'Receita', 500000, 5, '2024-04-05', 0),
           ('Luz', 'Contas', -20000, 20, '2024-03-20', 0),
           ('Aluguel', 'Moradia', -150000, 1, '2024-03-01', 0)
  `);
  await processDue(db, "2024-03-25");
  const pending = await listPendingCommitments(db, "2024-03-25");
  assert.deepEqual(pending.map((item) => item.description).sort(), ["[Fixo] Contas · Luz", "[Fixo] Moradia · Aluguel"]);
  const april = await listPendingCommitments(db, "2024-04-01");
  assert.ok(april.some((item) => item.description === "Salário"));
});

test("compra sem pagamento e valor fixo podem ser excluídos sem reabrir pendências", async (t) => {
  const { db, sqlite } = await ledger(t);
  sqlite.exec("INSERT INTO credit_cards (name, due_day) VALUES ('Cartão', 10)");
  const purchase = { card_id: 1, purchase_date: "2024-01-01", firstDue: "2024-01-10", description: "Erro", categoryId: null, cents: 3000, installments: 3 };
  await savePurchase(db, purchase);
  await savePurchase(db, { ...purchase, description: "Paga" });
  await processDue(db, "2024-01-10");
  const [paid] = (await listPendingCommitments(db, "2024-01-10")).filter((item) => item.description.startsWith("Paga"));
  await confirmCommitment(db, paid, 1000, "2024-01-10");
  await assert.rejects(deletePurchase(db, 2), /pagamentos registrados/);
  await deletePurchase(db, 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM card_installments WHERE purchase_id = 1").get().n, 0);

  sqlite.exec("INSERT INTO fixed_plans(description, category_name, cents, day, next_date) VALUES ('Academia', 'Saúde', -10000, 5, '2024-01-05')");
  await processDue(db, "2024-01-10");
  const [fixed] = (await listPendingCommitments(db, "2024-01-10")).filter((item) => item.kind === "fixed");
  await confirmCommitment(db, fixed, 10000, "2024-01-10");
  await deleteFixedPlan(db, 1);
  const entry = (await listTransactions(db)).find((row) => row.origin?.kind === "fixed");
  await removeTransaction(db, entry.entry.id);
  assert.equal((await listPendingCommitments(db, "2024-01-10")).filter((item) => item.kind === "fixed").length, 0);
});

test("apagar dados recria as categorias padrão", async (t) => {
  const { db, sqlite } = await ledger(t);
  sqlite.exec("DELETE FROM categories");
  await seedNativeCategories(db);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM categories").get().n, 8);
});

test("CSV aceita milhar sem centavos, sinal antes do R$ e formato americano", () => {
  const csv = [
    "Data;Descrição;Valor",
    "01/03/2024;Milhar;1.234",
    "01/03/2024;Sinal antes;-R$ 10,00",
    "01/03/2024;Sinal depois;R$ -2,50",
    "01/03/2024;Americano;\"1,234.56\"",
    "01/03/2024;Brasileiro;R$ 1.234,56",
    "01/03/2024;Dois sinais;-R$ -1,00",
  ].join("\n");
  const { entries, errors } = parseTransactionsCsv(csv);
  assert.deepEqual(entries.map((entry) => entry.cents), [123400, -1000, -250, 123456, 123456]);
  assert.equal(errors.length, 1);
});

test("filtro por período no banco respeita o dia de Brasília", async (t) => {
  const { db } = await ledger(t);
  for (const [description, date] of [
    ["Antes", "2024-02-28T02:59:00.000Z"], // 27/02 23:59 em Brasília
    ["Início", "2024-02-28T03:00:00.000Z"], // 28/02 00:00
    ["Fim", "2024-03-01T02:59:00.000Z"], // 29/02 23:59
    ["Depois", "2024-03-01T03:00:00.000Z"], // 01/03 00:00
  ]) {
    await db.runAsync("INSERT INTO entries (description, date, value) VALUES (?, ?, 1)", description, date);
    await db.runAsync("UPDATE wallets SET value = value + 1 WHERE id = 1");
  }
  const range = { start: "2024-02-28", end: "2024-02-29" };
  const rows = (await listTransactions(db, undefined, range))
    .filter(({ entry }) => matchesRange(entry.date, range))
    .map(({ entry }) => entry.description);
  assert.deepEqual(rows, ["Fim", "Início"]);
});

test("fixos e cartões lançam na conta escolhida e o saldo de cada conta acompanha", async (t) => {
  const { db, sqlite } = await ledger(t);
  await saveAccount(db, "Banco B");
  sqlite.exec(`
    INSERT INTO fixed_plans (description, category_name, cents, day, next_date, auto_confirm, account_id)
    VALUES ('Aluguel', 'Moradia', -90000, 5, '2024-03-05', 1, 2);
    INSERT INTO credit_cards (name, due_day, account_id) VALUES ('Cartão B', 10, 2);
  `);
  await savePurchase(db, {
    card_id: 1, purchase_date: "2024-03-01", firstDue: "2024-03-10",
    description: "Mercado", categoryId: null, cents: 5000, installments: 1,
  });
  await processDue(db, "2024-03-05");
  await payCardInvoice(db, 1, "2024-03", 5000, "2024-03-05");
  const rows = await listTransactions(db);
  assert.ok(rows.every(({ entry }) => entry.accountId === 2));
  const balances = Object.fromEntries((await listAccounts(db)).map((a) => [a.id, a.balance]));
  assert.deepEqual(balances, { 1: 0, 2: -950 });
  await assert.rejects(deleteAccount(db, 2), /cartões ou valores fixos/);
});

test("fixos e cartões já existentes passam a usar a conta principal", async (t) => {
  const { db, sqlite } = await ledger(t);
  sqlite.exec(`
    ALTER TABLE fixed_plans DROP COLUMN account_id;
    ALTER TABLE credit_cards DROP COLUMN account_id;
    INSERT INTO fixed_plans (description, category_name, cents, day, next_date) VALUES ('Luz', 'Contas', -20000, 5, '2024-03-05');
    INSERT INTO credit_cards (name, due_day) VALUES ('Cartão antigo', 10);
  `);
  await initializeDatabase(db);
  assert.equal(sqlite.prepare("SELECT account_id FROM fixed_plans").get().account_id, 1);
  assert.equal(sqlite.prepare("SELECT account_id FROM credit_cards").get().account_id, 1);

  // Backup da versão 4 (sem conta em fixos e cartões) também vai para a principal.
  const backup = await createBackup(db);
  for (const table of ["fixed_plans", "credit_cards"]) {
    backup.tables[table] = backup.tables[table].map(({ account_id, ...row }) => row);
  }
  const restored = await readBackup(db, JSON.stringify({ ...backup, version: 4 }));
  assert.equal(restored.tables.credit_cards[0].account_id, 1);
  assert.equal(restored.tables.fixed_plans[0].account_id, 1);
});

test("visão geral separa fixo, avulso e cartão pela data de pagamento", async (t) => {
  const { db, sqlite } = await ledger(t);
  await saveAccount(db, "Banco B");
  sqlite.exec(`
    INSERT INTO categories (name, color, is_income) VALUES ('Moradia', '#000', 0);
    INSERT INTO fixed_plans (description, category_id, category_name, cents, day, next_date, auto_confirm)
    VALUES ('Aluguel', 9, 'Moradia', -100000, 5, '2024-02-05', 1),
           ('Salário', 7, 'Salário', 500000, 5, '2024-02-05', 1);
    INSERT INTO credit_cards (name, due_day) VALUES ('Cartão', 10);
  `);
  // Compra em janeiro, paga em março: conta em março (regime de caixa).
  await savePurchase(db, {
    card_id: 1, purchase_date: "2024-01-20", firstDue: "2024-03-10",
    description: "Notebook", categoryId: 4, cents: 300000, installments: 1,
  });
  await processDue(db, "2024-03-10");
  await payCardInvoice(db, 1, "2024-03", 300000, "2024-03-10");
  for (const [description, category, date, value, account] of [
    ["Mercado", 1, "2024-03-12T15:00:00.000Z", -200, 1],
    ["Uber", 2, "2024-03-13T15:00:00.000Z", -50, 2],
    ["Mercado", 1, "2024-02-12T15:00:00.000Z", -100, 1],
  ]) {
    await db.runAsync(
      "INSERT INTO entries (description, category_id, date, value, account_id) VALUES (?, ?, ?, ?, ?)",
      description, category, date, value, account,
    );
    await db.runAsync("UPDATE wallets SET value = ROUND(value + ?, 2) WHERE id = 1", value);
  }
  await transferBetweenAccounts(db, 1, 2, 10000, "2024-03-14T15:00:00.000Z");

  const range = periodRange("month", "2024-03-31");
  const rows = await listTransactions(db, undefined, loadRange(range));
  const march = summarizeInsights(rows, range);
  assert.equal(march.income, 500000);
  assert.equal(march.expenses, 100000 + 300000 + 20000 + 5000);
  assert.deepEqual(march.composition, { fixed: 100000, single: 25000, card: 300000 });
  assert.equal(march.committedShare, 0.2);
  assert.equal(march.previous.expenses, 100000 + 10000);
  assert.equal(march.expenseCategories[0].name, "Compras");
  const food = march.expenseCategories.find((item) => item.name === "Alimentação");
  assert.equal(food.cents, 20000);
  assert.equal(food.previousCents, 10000);
  assert.deepEqual(march.trend.slice(-2).map((p) => p.month), ["2024-02", "2024-03"]);
  assert.equal(march.trend[11].expenses, 425000);

  const onlySingle = summarizeInsights(rows, range, { categories: [], accounts: [2], kinds: ["single"] });
  assert.equal(onlySingle.expenses, 5000);
  assert.equal(onlySingle.income, 0);
  const onlyFood = summarizeInsights(rows, range, { categories: [1], accounts: [], kinds: [] });
  assert.equal(onlyFood.expenses, 20000);
});

test("período anterior compara meses com meses e dias com dias", () => {
  assert.deepEqual(previousRange({ start: "2024-03-01", end: "2024-03-12" }), { start: "2024-02-01", end: "2024-02-12" });
  assert.deepEqual(previousRange({ start: "2024-03-01", end: "2024-03-31" }), { start: "2024-02-01", end: "2024-02-29" });
  assert.deepEqual(previousRange({ start: "2024-01-01", end: "2024-03-31" }), { start: "2023-10-01", end: "2023-12-31" });
  assert.deepEqual(previousRange({ start: "2024-03-10", end: "2024-03-19" }), { start: "2024-02-29", end: "2024-03-09" });
  assert.deepEqual(periodRange("lastMonth", "2024-03-15"), { start: "2024-02-01", end: "2024-02-29" });
});

// Chave de acesso fictícia com dígito verificador válido.
function fakeAccessKey(uf = "33", model = "65") {
  const base = `${uf}2612123456780001${"95"}${model}001000000123112345678`;
  assert.equal(base.length, 43);
  let sum = 0;
  let weight = 2;
  for (let index = 42; index >= 0; index--) {
    sum += Number(base[index]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  return base + (rest < 2 ? 0 : 11 - rest);
}

const fakeNfcePage = `<html><body><div id="conteudo">
  <div class="txtCenter"><div id="u20" class="txtTopo">MERCADO EXEMPLO LTDA</div>
  <div class="text">CNPJ: 12.345.678/0001-95</div></div>
  <table id="tabResult">
    <tr id="Item + 1"><td><span class="txtTit">ARROZ TIPO 1 5KG</span><span class="RCod">(Código: 1 )</span><br>
      <span class="Rqtd"><strong>Qtde.:</strong>2</span><span class="RUN"><strong>UN: </strong>UN</span>
      <span class="RvlUnit"><strong>Vl. Unit.:</strong>&nbsp;8,50</span></td>
      <td class="txtTit noWrap">Vl. Total<br><span class="valor">17,00</span></td></tr>
    <tr id="Item + 2"><td><span class="txtTit">CAF&Eacute; 500G</span>
      <span class="Rqtd"><strong>Qtde.:</strong>1,5</span><span class="RUN"><strong>UN: </strong>KG</span></td>
      <td class="txtTit noWrap">Vl. Total<br><span class="valor">7,49</span></td></tr>
  </table>
  <div id="totalNota">
    <div id="linhaTotal"><label>Qtd. total de itens:</label><span class="totalNumb">2</span></div>
    <div id="linhaTotal"><label>Valor total R$:</label><span class="totalNumb">24,49</span></div>
    <div id="linhaTotal"><label>Descontos R$:</label><span class="totalNumb">1,00</span></div>
    <div id="linhaTotal" class="linhaShade"><label>Valor a pagar R$:</label><span class="totalNumb txtMax">23,49</span></div>
    <div id="linhaForma"><label>Forma de pagamento:</label><span class="totalNumb txtTitR">Valor pago R$:</span></div>
    <div id="linhaTotal"><label class="tx">Cartão de Crédito </label><span class="totalNumb">23,49</span></div>
  </div>
  <div id="infos"><ul><li><strong>Número: </strong>123<strong> Série: </strong>1<strong> Emissão: </strong>05/12/2026 18:30:00 - Via Consumidor</li></ul></div>
</div></body></html>`;

test("QR code da NFC-e do RJ é validado pela chave de acesso e pelo site da Sefaz", () => {
  const key = fakeAccessKey();
  assert.ok(validAccessKey(key));
  const qr = parseNfceQr(`https://consultadfe.fazenda.rj.gov.br/consultaNFCe/QRCode?p=${key}|2|1|1|abc123`);
  assert.equal(qr.accessKey, key);
  assert.equal(qr.cnpj, "12345678000195");
  assert.equal(qr.month, "2026-12");
  assert.equal(qr.number, 123);
  assert.ok(parseNfceQr(`http://www4.fazenda.rj.gov.br/consultaNFCe/QRCode?p=${key}|2|1|1|abc`));

  const wrongDigit = key.slice(0, 43) + ((Number(key[43]) + 1) % 10);
  assert.throws(() => parseNfceQr(`https://consultadfe.fazenda.rj.gov.br/x?p=${wrongDigit}|2|1|1|a`), /não é de uma nota fiscal/);
  assert.throws(() => parseNfceQr(`https://www.nfce.fazenda.sp.gov.br/qrcode?p=${fakeAccessKey("35")}|2|1|1|a`), /Rio de Janeiro/);
  assert.throws(() => parseNfceQr(`https://golpe.example.com/consultaNFCe?p=${key}|2|1|1|a`), /Sefaz do Rio de Janeiro/);
  assert.throws(() => parseNfceQr(`https://consultadfe.fazenda.rj.gov.br/x?p=${fakeAccessKey("33", "55")}|2|1|1|a`), /consumidor/);
  assert.throws(() => parseNfceQr("PIX 00020126"), /não é de uma nota fiscal/);
});

test("página da NFC-e é lida com valor a pagar, itens, pagamento e data", () => {
  const qr = parseNfceQr(`https://consultadfe.fazenda.rj.gov.br/consultaNFCe/QRCode?p=${fakeAccessKey()}|2|1|1|a`);
  const receipt = parseNfcePage(fakeNfcePage, qr);
  assert.equal(receipt.store, "MERCADO EXEMPLO LTDA");
  assert.equal(storeName(receipt.store, receipt.cnpj), "MERCADO EXEMPLO");
  assert.equal(receipt.cents, 2349);
  assert.equal(receipt.issuedAt, "2026-12-05");
  assert.equal(receipt.payment, "credit");
  assert.equal(receipt.paymentLabel, "Cartão de Crédito");
  assert.deepEqual(receipt.items, [
    { name: "ARROZ TIPO 1 5KG", quantity: 2, unit: "UN", cents: 1700 },
    { name: "CAFÉ 500G", quantity: 1.5, unit: "KG", cents: 749 },
  ]);

  // Layout diferente: usa o texto da página como reserva.
  const plain = parseNfcePage(
    "<p>Valor a pagar R$: 1.010,00</p><p>Forma de pagamento: Valor pago R$:</p><p>Dinheiro 1.010,00</p><p>Emissão: 01/12/2026</p>",
    qr,
  );
  assert.equal(plain.cents, 101000);
  assert.equal(plain.payment, "cash");
  assert.equal(plain.issuedAt, "2026-12-01");
  assert.equal(storeName(plain.store, plain.cnpj), "Loja 12.345.678/0001-95");

  // Página de bloqueio ou verificação: sem valor, não inventa dados.
  assert.equal(parseNfcePage("<p>Seu endereço IP foi bloqueado</p>", qr), null);
});

test("nota lida fica ligada à compra, lembra a categoria da loja e sai junto ao excluir", async (t) => {
  const { db, sqlite } = await ledger(t);
  sqlite.exec("INSERT INTO credit_cards (name, due_day) VALUES ('Cartão', 10)");
  const qr = parseNfceQr(`https://consultadfe.fazenda.rj.gov.br/consultaNFCe/QRCode?p=${fakeAccessKey()}|2|1|1|a`);
  const receipt = { ...parseNfcePage(fakeNfcePage, qr), accessKey: qr.accessKey };
  assert.equal(await findReceipt(db, qr.accessKey), null);
  assert.equal(await storeCategory(db, qr.cnpj), null);

  await savePurchase(
    db,
    { card_id: 1, purchase_date: "2024-12-05", firstDue: "2025-01-10", description: "Mercado", categoryId: 1, cents: 2000, installments: 1 },
    { ...receipt, cents: 2000 },
  );
  const saved = await findReceipt(db, qr.accessKey);
  assert.equal(saved.cents, 2000);
  assert.equal(saved.items.length, 2);
  assert.equal(saved.payment, "Cartão de Crédito");
  assert.equal(await storeCategory(db, qr.cnpj), 1);
  assert.equal(await storeCategory(db, qr.cnpj, true), null);

  // O pagamento da fatura mostra os itens da nota da compra.
  await processDue(db, "2025-01-10");
  const [installment] = await listPendingCommitments(db, "2025-01-10");
  await confirmCommitment(db, installment, 2000, "2025-01-10");
  const [payment] = await listTransactions(db);
  assert.equal((await receiptForEntry(db, payment.entry.id)).accessKey, qr.accessKey);
  await removeTransaction(db, payment.entry.id);

  await deletePurchase(db, saved.purchaseId);
  assert.equal(await findReceipt(db, qr.accessKey), null);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM receipts").get().n, 0);
  assert.equal(await storeCategory(db, qr.cnpj), 1);

  // Backup leva as notas e as categorias por loja; backups da versão 5 continuam válidos.
  const backup = await createBackup(db);
  assert.equal(backup.version, 7);
  assert.deepEqual(backup.tables.store_categories.map((row) => ({ ...row })), [{ cnpj: qr.cnpj, category_id: 1 }]);
  const old = structuredClone(backup);
  old.version = 5;
  delete old.tables.receipts;
  delete old.tables.store_categories;
  const migrated = await readBackup(db, JSON.stringify(old));
  assert.deepEqual(migrated.tables.receipts, []);
  assert.deepEqual(migrated.tables.store_categories, []);
});

function fakeOfx(items, { closed = true, account = "12345-6" } = {}) {
  const tag = (name, value) => `<${name}>${value}${closed ? `</${name}>` : ""}`;
  return [
    "OFXHEADER:100", "", "<OFX>", tag("ORG", "BANCO EXEMPLO"), "<STMTRS>", tag("CURDEF", "BRL"),
    tag("BANKID", "0999"), tag("ACCTID", account), "<BANKTRANLIST>",
    tag("DTSTART", "20240301000000[-3:BRT]"), tag("DTEND", "20240331000000[-3:BRT]"),
    ...items.flatMap(([id, date, amount, memo]) => [
      "<STMTTRN>", tag("TRNTYPE", "OTHER"), tag("DTPOSTED", `${date}000000[-3:BRT]`),
      tag("TRNAMT", amount), tag("FITID", id), tag("MEMO", memo), "</STMTTRN>",
    ]),
    "</BANKTRANLIST>", "<LEDGERBAL>", tag("BALAMT", "1200.00"), tag("DTASOF", "20240331"), "</LEDGERBAL>",
    "</STMTRS>", "</OFX>",
  ].join("\r\n");
}

test("OFX é lido com e sem tags fechadas, sem guardar CPF nem dados bancários", () => {
  const items = [
    ["a1", "20240305", "-50.10", "Compra no débito - PADARIA EXEMPLO"],
    ["a2", "20240306", "1400.00", "Transferência recebida pelo Pix - FULANO DE TAL - •••.111.222-•• - BANCO X (0001) Agência: 1 Conta: 999-9"],
    ["a3", "20240307", "-1.234,56", "Pagamento de boleto efetuado - LUZ &amp; FORCA SA"],
    ["a3", "20240307", "-10.00", "Transferência enviada pelo Pix - 11.222.333 FULANO DE TAL - 11.222.333/0001-81 - BANCO X"],
    ["a4", "20240230", "-10.00", "Data inexistente"],
  ];
  const statement = parseOfx(fakeOfx(items));
  assert.deepEqual(parseOfx(fakeOfx(items, { closed: false })), statement);
  assert.equal(statement.bank, "BANCO EXEMPLO");
  assert.equal(statement.invalid, 1);
  assert.deepEqual(statement.balance, { cents: 120000, day: "2024-03-31" });
  assert.deepEqual(
    statement.entries.map(({ day, cents, kind, name }) => [day, cents, kind, name]),
    [
      ["2024-03-05", -5010, "purchase", "PADARIA EXEMPLO"],
      ["2024-03-06", 140000, "pix", "FULANO DE TAL"],
      ["2024-03-07", -123456, "boleto", "LUZ & FORCA SA"],
      ["2024-03-07", -1000, "pix", "FULANO DE TAL"],
    ],
  );
  assert.equal(statement.entries[3].cnpj, "11222333000181");
  // Código repetido pelo banco no mesmo arquivo não faz um lançamento sumir.
  assert.equal(new Set(statement.entries.map((e) => e.importKey)).size, 4);
  assert.throws(() => parseOfx("Data;Valor"), /não é um extrato em OFX/);
  assert.throws(() => parseOfx("<OFX><CCSTMTRS></CCSTMTRS></OFX>"), /fatura de cartão/);
});

test("arquivo em UTF-8 ou Windows-1252 mantém os acentos", () => {
  const text = "Aplicação • café – R$ 1,00";
  assert.equal(decodeText(new Uint8Array(Buffer.from(text, "utf8"))), text);
  assert.equal(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x20, 0x96])), "café –");
});

test("extrato sinaliza o que já está no app e não entra duas vezes", async (t) => {
  const { db, sqlite, balance } = await ledger(t);
  await saveAccount(db, "Banco");
  sqlite.exec(`
    INSERT INTO credit_cards (name, due_day) VALUES ('Cartão', 10);
    INSERT INTO fixed_plans (description, category_name, cents, day, next_date) VALUES ('Escola', 'Salário', 150050, 8, '2024-03-08');
  `);
  // Compra já lançada à mão, com outra descrição, um dia antes.
  await importCsvTransactions(db, 1, parseTransactionsCsv("Data;Descrição;Valor\n04/03/2024;Pão;-6,20").entries);
  const items = [
    ["1", "20240305", "-6.20", "Compra no débito - PADARIA MODELO"],
    ["2", "20240306", "-6.20", "Compra no débito - PADARIA MODELO"],
    ["3", "20240308", "1500.50", "Transferência recebida pelo Pix - COLEGIO - 1 - BANCO"],
    ["4", "20240309", "-300.10", "Pagamento de fatura"],
    ["5", "20240310", "-1000.00", "Aplicação RDB"],
    ["6", "20240311", "-800.40", "Pagamento de boleto efetuado - BANCO EXEMPLO S.A."],
    ["7", "20240312", "-200.30", "Pagamento de boleto efetuado - ENEL"],
    ["8", "20240313", "-75.00", "Transferência enviada pelo Pix - Fulano de Tal - 1 - BANCO"],
    ["9", "20240314", "400.00", "Transferência recebida pelo Pix - FULANO DE TAL - 1 - BANCO"],
  ];
  const { entries } = parseOfx(fakeOfx(items));
  await setOwnAccount(db, "Fulano de Tal", true);
  const plan = await planStatement(db, 2, entries, "2024-03-15");
  assert.deepEqual(plan.rows.map((row) => row.selected), [false, true, false, false, false, false, true, false, false]);
  assert.match(plan.rows[0].warning, /Pão/);
  assert.match(plan.rows[2].warning, /Escola/);
  assert.deepEqual(plan.rows.map((row) => row.own), [false, false, false, false, false, false, false, true, true]);
  const nameOf = (id) => sqlite.prepare("SELECT name FROM categories WHERE id = ?").get(id)?.name;
  assert.equal(nameOf(plan.rows[1].categoryId), "Alimentação");
  assert.equal(nameOf(plan.rows[6].categoryId), "Contas");

  const chosen = plan.rows.filter((row) => row.selected).map((row) => ({ ...row, categoryId: 2 }));
  assert.equal(await importStatement(db, 2, chosen), 2);
  assert.equal(balance(), -212.7);
  assert.equal((await listAccounts(db))[1].balance, -206.5);
  assert.equal(await importStatement(db, 2, chosen), 0);

  // Reimportar pula o que entrou, mantém o resto e usa a categoria aprendida.
  const again = await planStatement(db, 2, parseOfx(fakeOfx([...items, ["10", "20240320", "-9.00", "Compra no débito - PADARIA MODELO"]])).entries, "2024-03-20");
  assert.equal(again.imported, 2);
  assert.equal(again.rows.length, 8);
  assert.equal(again.rows.at(-1).categoryId, 2);
  // Outra conta com o mesmo código do banco não é confundida.
  assert.equal((await planStatement(db, 2, parseOfx(fakeOfx(items, { account: "777-0" })).entries, "2024-03-15")).imported, 0);

  const backup = await createBackup(db);
  assert.equal(backup.tables.statement_entries.length, 2);
  const old = structuredClone(backup);
  old.version = 6;
  delete old.tables.statement_entries;
  delete old.tables.statement_rules;
  assert.deepEqual((await readBackup(db, JSON.stringify(old))).tables.statement_rules, []);

  // Excluir o lançamento libera a importação dele de novo.
  const removed = (await listTransactions(db)).find((row) => row.entry.description === "ENEL");
  await removeTransaction(db, removed.entry.id);
  assert.equal((await planStatement(db, 2, entries, "2024-03-15")).imported, 1);
});

test("dia do histórico aparece como hoje, ontem, dia e mês ou data completa", () => {
  const { relativeDay } = require("../src/utils/transactionDates.ts");
  const today = "2027-01-02";
  assert.equal(relativeDay("2027-01-02", today), "Hoje");
  assert.equal(relativeDay("2027-01-01", today), "Ontem");
  assert.equal(relativeDay("2026-12-31", today), "31 de dezembro");
  assert.equal(relativeDay("2025-12-31", today), "31/12/2025");
  assert.equal(relativeDay("", today), "Data indisponível");
});
