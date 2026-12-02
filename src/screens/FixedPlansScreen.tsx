import { useCallback, useState } from "react";
import { Alert, ScrollView } from "react-native";
import {
  Button,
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
import { monthDate, processDue, type FixedPlan } from "../database/planning";
import {
  displayDay,
  formatCurrency,
  transactionDay,
} from "../utils/transactionDates";

type Draft = {
  name: string;
  value: string;
  day: string;
  income: string;
  automatic: boolean;
  category: number | null;
};
const emptyDraft: Draft = {
  name: "",
  value: "",
  day: "1",
  income: "expense",
  automatic: false,
  category: null,
};

export function FixedPlansScreen() {
  const db = useSQLiteContext();
  const [plans, setPlans] = useState<FixedPlan[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const refresh = useCallback(async () => {
    await processDue(db);
    const [rows, options] = await Promise.all([
      db.getAllAsync<FixedPlan>(
        "SELECT * FROM fixed_plans ORDER BY active DESC, next_date, id",
      ),
      db.getAllAsync<CategoryOption>(
        "SELECT id, name, is_income FROM categories ORDER BY name",
      ),
    ]);
    setPlans(rows);
    setCategories(options);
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
    if (!category || !cents || !Number.isInteger(day) || day < 1 || day > 31) {
      Alert.alert(
        "Confira o lançamento",
        "Informe um valor positivo, um dia de 1 a 31 e selecione a categoria.",
      );
      return;
    }
    void submit(async () => {
      await processDue(db);
      const today = transactionDay(new Date());
      const candidate = monthDate(today, day);
      const current =
        editing === null
          ? null
          : await db.getFirstAsync<FixedPlan>(
              "SELECT * FROM fixed_plans WHERE id = ?",
              editing,
            );
      const nextDate =
        candidate < today ||
        (current && candidate.slice(0, 7) < current.next_date.slice(0, 7))
          ? monthDate(today, day, 1)
          : candidate;
      const args = [
        draft.name.trim(),
        category.id,
        category.name,
        cents * (category.is_income ? 1 : -1),
        day,
        nextDate,
        Number(draft.automatic),
      ] as const;
      if (editing === null) {
        await db.runAsync(
          "INSERT INTO fixed_plans (description, category_id, category_name, cents, day, next_date, auto_confirm) VALUES (?, ?, ?, ?, ?, ?, ?)",
          ...args,
        );
      } else {
        await db.runAsync(
          "UPDATE fixed_plans SET description = ?, category_id = ?, category_name = ?, cents = ?, day = ?, next_date = ?, auto_confirm = ? WHERE id = ?",
          ...args,
          editing,
        );
      }
      setDraft(null);
    });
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
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, gap: 12 }}
    >
      <Text>
        Programe receitas e despesas mensais. Em meses mais curtos, o lançamento
        ocorre no último dia do mês.
      </Text>
      {!draft ? (
        <Button
          mode="contained"
          icon="plus"
          disabled={busy}
          onPress={() => {
            setEditing(null);
            setDraft(emptyDraft);
          }}
        >
          Novo valor fixo
        </Button>
      ) : (
        <PlanningCard
          title={editing === null ? "Novo valor fixo" : "Editar valor fixo"}
        >
          <SegmentedButtons
            value={draft.income}
            onValueChange={(income) =>
              setDraft({ ...draft, income, category: null })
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
          <CategoryChoices
            categories={categories.filter(
              (item) => item.is_income === Number(draft.income === "income"),
            )}
            selected={draft.category}
            onChange={(category) => setDraft({ ...draft, category })}
          />
          <Text variant="labelLarge">Confirmar automaticamente na data</Text>
          <Switch
            accessibilityLabel="Confirmar automaticamente na data"
            value={draft.automatic}
            onValueChange={(automatic) => setDraft({ ...draft, automatic })}
          />
          <FormActions
            busy={busy}
            onCancel={() => setDraft(null)}
            onSave={save}
          />
        </PlanningCard>
      )}
      {!plans.length && !draft && <Text>Nenhum valor fixo cadastrado.</Text>}
      {plans.map((plan) => (
        <PlanningCard
          key={plan.id}
          title={plan.description || plan.category_name}
        >
          <Text>
            {plan.category_name} · {formatCurrency(plan.cents / 100)}
          </Text>
          <Text>
            Dia {plan.day} ·{" "}
            {plan.active ? `Próximo: ${displayDay(plan.next_date)}` : "Pausado"}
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
              });
            }}
          >
            Editar
          </Button>
          <Button disabled={busy || !!draft} onPress={() => toggle(plan)}>
            {plan.active ? "Pausar" : "Retomar"}
          </Button>
        </PlanningCard>
      ))}
    </ScrollView>
  );
}
