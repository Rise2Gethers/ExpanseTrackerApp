import { KeyboardFormScroll } from "../components/KeyboardForm";
import { useCallback, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import {
  Button,
  Chip,
  Icon,
  Surface,
  useTheme,
  Switch,
  SegmentedButtons,
  Text,
  TextInput,
} from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import {
  CategoryChoices,
  FormActions,
  MoneyField,
  parseCents,
  PlanningCard,
  usePlanningScreen,
  type CategoryOption,
} from "../components/PlanningForm";
import { AccountField } from "../components/AccountField";
import { accountChoices, primaryAccountId } from "../database/accounts";
import {
  deleteFixedPlan,
  monthDate,
  processDue,
  type FixedPlan,
} from "../database/planning";
import {
  displayDay,
  formatCurrency,
  transactionDay,
} from "../utils/transactionDates";

const presets = [
  { name: "Salário", income: "income", icon: "cash-multiple" },
  { name: "Aluguel", income: "expense", icon: "home-outline" },
  { name: "Financiamento", income: "expense", icon: "bank-outline" },
  { name: "Condomínio", income: "expense", icon: "office-building-outline" },
  { name: "Energia", income: "expense", icon: "lightning-bolt-outline" },
  { name: "Internet", income: "expense", icon: "wifi" },
  { name: "Assinatura", income: "expense", icon: "repeat" },
  { name: "Mensalidade", income: "expense", icon: "school-outline" },
] as const;

type Preset = (typeof presets)[number];

type Draft = {
  name: string;
  value: string;
  day: string;
  income: string;
  automatic: boolean;
  account: number;
  category: number | null;
  preset?: Preset;
};
const emptyDraft: Draft = {
  name: "",
  value: "",
  day: "1",
  income: "expense",
  automatic: false,
  account: primaryAccountId,
  category: null,
};

export function FixedPlansScreen() {
  const db = useSQLiteContext();
  const { colors } = useTheme();
  const [plans, setPlans] = useState<FixedPlan[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [accounts, setAccounts] = useState<
    Awaited<ReturnType<typeof accountChoices>>
  >([]);
  const refresh = useCallback(async () => {
    await processDue(db);
    const [rows, options, choices] = await Promise.all([
      db.getAllAsync<FixedPlan>(
        "SELECT * FROM fixed_plans ORDER BY active DESC, next_date, id",
      ),
      db.getAllAsync<CategoryOption>(
        "SELECT id, name, is_income FROM categories ORDER BY name",
      ),
      accountChoices(db),
    ]);
    setPlans(rows);
    setCategories(options);
    setAccounts(choices);
  }, [db]);
  const { busy, submit } = usePlanningScreen(refresh);

  function save() {
    if (!draft) return;
    const category = categories.find(
      (item) =>
        item.id === draft.category &&
        item.is_income === Number(draft.income === "income"),
    );
    const cents = parseCents(draft.value);
    const day = Number(draft.day);
    if (
      (!category && !draft.preset) ||
      !cents ||
      !Number.isInteger(day) ||
      day < 1 ||
      day > 31
    ) {
      Alert.alert(
        "Confira o lançamento",
        "Informe um valor positivo, um dia de 1 a 31 e selecione a categoria.",
      );
      return;
    }
    void submit(async () => {
      await processDue(db);
      const today = transactionDay(new Date());
      await db.withExclusiveTransactionAsync(async (tx) => {
        const preset = draft.preset;
        const isIncome = Number(draft.income === "income");
        const categoryName = category?.name ?? preset?.name;
        if (!categoryName) throw Error("Selecione uma categoria.");
        let categoryId = category?.id;
        if (categoryId === undefined) {
          const existing = await tx.getFirstAsync<{ id: number }>(
            "SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND is_income = ?",
            categoryName,
            isIncome,
          );
          categoryId =
            existing?.id ??
            (
              await tx.runAsync(
                "INSERT INTO categories (name, color, is_income, icon, created_at) VALUES (?, ?, ?, ?, ?)",
                categoryName,
                isIncome ? "#17663D" : "#B3261E",
                isIncome,
                preset?.icon ?? "calendar-outline",
                new Date().toISOString(),
              )
            ).lastInsertRowId;
        }
        const candidate = monthDate(today, day);
        const current =
          editing === null
            ? null
            : await tx.getFirstAsync<FixedPlan>(
                "SELECT * FROM fixed_plans WHERE id = ?",
                editing,
              );
        if (editing !== null && !current)
          throw Error("Esse valor fixo não existe mais.");
        const occurrence = current
          ? await tx.getFirstAsync(
              "SELECT id FROM fixed_occurrences WHERE plan_id = ? AND due = ?",
              current.id,
              current.next_date,
            )
          : null;
        const nextDate =
          current && occurrence
            ? current.next_date
            : candidate < today ||
                (current &&
                  candidate.slice(0, 7) < current.next_date.slice(0, 7))
              ? monthDate(today, day, 1)
              : candidate;
        const args = [
          draft.name.trim(),
          categoryId,
          categoryName,
          cents * (isIncome ? 1 : -1),
          day,
          nextDate,
          Number(draft.automatic),
          draft.account,
        ] as const;
        // Conta inexistente cai na conta principal.
        const account = `COALESCE((SELECT id FROM accounts WHERE id = ?), ${primaryAccountId})`;
        if (editing === null) {
          await tx.runAsync(
            `INSERT INTO fixed_plans (description, category_id, category_name, cents, day, next_date, auto_confirm, account_id) VALUES (?, ?, ?, ?, ?, ?, ?, ${account})`,
            ...args,
          );
        } else {
          await tx.runAsync(
            `UPDATE fixed_plans SET description = ?, category_id = ?, category_name = ?, cents = ?, day = ?, next_date = ?, auto_confirm = ?, account_id = ${account} WHERE id = ?`,
            ...args,
            editing,
          );
        }
      });
      setDraft(null);
    });
  }

  function openPreset(preset?: Preset) {
    setEditing(null);
    const category =
      preset &&
      categories.find(
        (item) =>
          item.name.toLocaleLowerCase("pt-BR") ===
            preset.name.toLocaleLowerCase("pt-BR") &&
          item.is_income === Number(preset.income === "income"),
      );
    setDraft(
      preset
        ? {
            ...emptyDraft,
            name: preset.name,
            income: preset.income,
            category: category?.id ?? null,
            preset,
          }
        : emptyDraft,
    );
  }

  function toggle(plan: FixedPlan) {
    void submit(async () => {
      if (plan.active) {
        await db.runAsync(
          "UPDATE fixed_plans SET active = 0 WHERE id = ?",
          plan.id,
        );
      } else {
        const today = transactionDay(new Date());
        const candidate = monthDate(today, plan.day);
        const next =
          candidate >= today ? candidate : monthDate(today, plan.day, 1);
        await db.runAsync(
          "UPDATE fixed_plans SET active = 1, next_date = ? WHERE id = ?",
          next > plan.next_date ? next : plan.next_date,
          plan.id,
        );
      }
    });
  }

  return (
    <KeyboardFormScroll
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, gap: 12 }}
    >
      {!draft ? (
        <Surface style={styles.registration}>
          <Text variant="titleLarge">Cadastrar valor fixo</Text>
          <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
            Escolha um modelo ou cadastre uma receita ou despesa mensal.
          </Text>
          <View style={styles.presets}>
            {presets.map((preset) => (
              <Chip
                key={preset.name}
                icon={preset.icon}
                disabled={busy}
                onPress={() => openPreset(preset)}
              >
                {preset.name}
              </Chip>
            ))}
          </View>
          <Button
            mode="contained"
            icon="plus"
            disabled={busy}
            onPress={() => openPreset()}
          >
            Novo personalizado
          </Button>
        </Surface>
      ) : (
        <PlanningCard
          title={editing === null ? "Novo valor fixo" : "Editar valor fixo"}
        >
          <SegmentedButtons
            value={draft.income}
            onValueChange={(income) =>
              setDraft({ ...draft, income, category: null, preset: undefined })
            }
            buttons={[
              { value: "income", label: "Receita" },
              { value: "expense", label: "Despesa" },
            ]}
          />
          <MoneyField
            value={draft.value}
            onChangeText={(value) => setDraft({ ...draft, value })}
          />
          <TextInput
            mode="outlined"
            label="Dia do mês"
            keyboardType="number-pad"
            maxLength={2}
            value={draft.day}
            onChangeText={(day) => setDraft({ ...draft, day })}
          />
          <TextInput
            mode="outlined"
            label="Descrição (opcional)"
            value={draft.name}
            onChangeText={(name) => setDraft({ ...draft, name })}
          />
          {draft.preset && draft.category === null && (
            <Text variant="bodySmall">
              Categoria sugerida: {draft.preset.name}. Ela será criada ao salvar
              se ainda não existir.
            </Text>
          )}
          <CategoryChoices
            categories={categories.filter(
              (item) => item.is_income === Number(draft.income === "income"),
            )}
            selected={draft.category}
            onChange={(category) =>
              setDraft({ ...draft, category, preset: undefined })
            }
          />
          <View style={styles.switchRow}>
            <Text variant="labelLarge" style={{ flex: 1 }}>
              Confirmar automaticamente na data
            </Text>
            <Switch
              accessibilityLabel="Confirmar automaticamente na data"
              value={draft.automatic}
              onValueChange={(automatic) => setDraft({ ...draft, automatic })}
            />
          </View>
          {accounts.length > 1 && (
            <AccountField
              label={
                draft.income === "income"
                  ? "Conta que recebe o valor"
                  : "Conta que paga o valor"
              }
              accounts={accounts}
              value={draft.account}
              disabled={busy}
              onChange={(account) => setDraft({ ...draft, account })}
            />
          )}
          <FormActions
            busy={busy}
            onCancel={() => setDraft(null)}
            onSave={save}
          />
        </PlanningCard>
      )}
      {!draft && <Text variant="titleMedium">Valores cadastrados</Text>}
      {!plans.length && !draft && <Text>Nenhum valor fixo cadastrado.</Text>}
      {plans.map((plan) => (
        <PlanningCard
          key={plan.id}
          title={plan.description || plan.category_name}
        >
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text
                variant="bodySmall"
                style={{ color: colors.onSurfaceVariant }}
              >
                {plan.category_name} · Dia {plan.day}
                {accounts.length > 1 &&
                  ` · ${accounts.find(({ id }) => id === plan.account_id)?.name ?? "Conta principal"}`}
              </Text>
              <Text variant="titleMedium">
                {formatCurrency(plan.cents / 100)}
              </Text>
            </View>
            <Icon
              source={plan.cents > 0 ? "arrow-down-left" : "arrow-up-right"}
              color={colors.primary}
              size={22}
            />
          </View>
          <Text variant="bodySmall">
            {plan.active
              ? "Próximo ciclo · " + displayDay(plan.next_date)
              : "Pausado"}
          </Text>
          <Button
            disabled={busy || !!draft}
            onPress={() => {
              setEditing(plan.id);
              setDraft({
                name: plan.description,
                value: (Math.abs(plan.cents) / 100)
                  .toFixed(2)
                  .replace(".", ","),
                day: String(plan.day),
                income: plan.cents > 0 ? "income" : "expense",
                category: plan.category_id,
                automatic: !!plan.auto_confirm,
                account: plan.account_id,
              });
            }}
          >
            Editar
          </Button>
          <Button disabled={busy || !!draft} onPress={() => toggle(plan)}>
            {plan.active ? "Pausar" : "Retomar"}
          </Button>
          <Button
            icon="delete-outline"
            textColor={colors.error}
            disabled={busy || !!draft}
            onPress={() =>
              Alert.alert(
                "Excluir valor fixo?",
                `"${plan.description || plan.category_name}" deixará de aparecer nas pendências e na previsão. Os lançamentos já confirmados continuam no Histórico.`,
                [
                  { text: "Cancelar", style: "cancel" },
                  {
                    text: "Excluir",
                    style: "destructive",
                    onPress: () =>
                      void submit(() => deleteFixedPlan(db, plan.id)),
                  },
                ],
              )
            }
          >
            Excluir
          </Button>
        </PlanningCard>
      ))}
    </KeyboardFormScroll>
  );
}

const styles = StyleSheet.create({
  registration: { padding: 18, borderRadius: 18, gap: 12 },
  presets: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
});
