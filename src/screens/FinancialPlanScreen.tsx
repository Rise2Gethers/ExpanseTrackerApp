import { useCallback, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  IconButton,
  ProgressBar,
  SegmentedButtons,
  Text,
  TextInput,
  useTheme,
} from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import {
  FormDialog,
  FormDialogActions,
  KeyboardFormScroll,
} from "../components/KeyboardForm";
import {
  CategoryChoices,
  MoneyField,
  parseCents,
  PlanningCard,
  usePlanningScreen,
  type CategoryOption,
} from "../components/PlanningForm";
import {
  listCategoryBudgets,
  listSavingsGoals,
  removeCategoryBudget,
  removeSavingsGoal,
  saveCategoryBudget,
  saveSavingsGoal,
  type CategoryBudget,
  type SavingsGoal,
} from "../database/budgetGoals";
import { monthDate } from "../database/planning";
import {
  formatCurrency,
  sentenceCase,
  transactionDay,
} from "../utils/transactionDates";

function moneyInput(cents: number) {
  return (cents / 100).toFixed(2).replace(".", ",");
}

export function FinancialPlanScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const [tab, setTab] = useState("budgets");
  const currentMonth = transactionDay(new Date()).slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<{
    month: string;
    categories: CategoryOption[];
    budgets: CategoryBudget[];
    goals: SavingsGoal[];
  }>();
  const [budget, setBudget] = useState<{
    id: number | null;
    name?: string;
    limit: string;
  }>();
  const [goal, setGoal] = useState<{
    id?: number;
    name: string;
    target: string;
    saved: string;
  }>();
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current;
    const [categories, budgets, goals] = await Promise.all([
      db.getAllAsync<CategoryOption>(
        "SELECT id, name, is_income FROM categories WHERE is_income = 0 ORDER BY name COLLATE NOCASE",
      ),
      listCategoryBudgets(db, month),
      listSavingsGoals(db),
    ]);
    if (request.current === id) setData({ categories, budgets, goals, month });
  }, [db, month]);
  const { busy, submit } = usePlanningScreen(load);

  function confirmRemoval(title: string, action: () => Promise<void>) {
    Alert.alert(title, undefined, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Remover",
        style: "destructive",
        onPress: () =>
          void submit(async () => {
            await action();
            setBudget(undefined);
            setGoal(undefined);
          }),
      },
    ]);
  }

  const monthLabel = new Date(`${month}-15T12:00:00Z`).toLocaleDateString(
    "pt-BR",
    { month: "long", year: "numeric" },
  );
  const availableCategories =
    data?.categories.filter(
      (category) =>
        !data.budgets.some((item) => item.categoryId === category.id),
    ) ?? [];
  const target = parseCents(goal?.target ?? "");
  const savedText = goal?.saved.trim() ?? "";
  const saved = parseCents(savedText);
  const validSaved =
    !savedText || saved > 0 || /^0+(?:[,.]0{1,2})?$/.test(savedText);

  return (
    <>
      <KeyboardFormScroll contentContainerStyle={styles.content}>
        <SegmentedButtons
          value={tab}
          onValueChange={setTab}
          buttons={[
            { value: "budgets", label: "Limites", icon: "gauge" },
            { value: "goals", label: "Metas", icon: "target" },
          ]}
        />
        {tab === "budgets" ? (
          <>
            <View style={styles.month}>
              <IconButton
                icon="chevron-left"
                accessibilityLabel="Mês anterior"
                disabled={busy}
                onPress={() =>
                  setMonth((value) => monthDate(value, 1, -1).slice(0, 7))
                }
              />
              <Text variant="titleMedium" style={styles.monthLabel}>
                {sentenceCase(monthLabel)}
              </Text>
              <IconButton
                icon="chevron-right"
                accessibilityLabel="Mês seguinte"
                disabled={busy || month >= currentMonth}
                onPress={() =>
                  setMonth((value) => monthDate(value, 1, 1).slice(0, 7))
                }
              />
            </View>
            <Text variant="bodySmall">
              Os limites se repetem todo mês. O uso soma as despesas registradas
              em todas as contas.
            </Text>
            {!data || data.month !== month ? (
              <ActivityIndicator />
            ) : (
              <>
                {data.budgets.length === 0 && (
                  <Text>Nenhum limite definido.</Text>
                )}
                {data.budgets.map((item) => {
                  const left = item.limitCents - item.spentCents;
                  return (
                    <PlanningCard key={item.categoryId} title={item.name}>
                      <Text>
                        {formatCurrency(item.spentCents / 100)} usados de{" "}
                        {formatCurrency(item.limitCents / 100)}
                      </Text>
                      <ProgressBar
                        progress={Math.min(
                          1,
                          item.spentCents / item.limitCents,
                        )}
                        color={
                          left < 0 ? theme.colors.error : theme.colors.primary
                        }
                        accessibilityLabel={`Uso do limite de ${item.name}`}
                      />
                      <Text
                        style={{
                          color:
                            left < 0
                              ? theme.colors.error
                              : theme.colors.onSurface,
                        }}
                      >
                        {left < 0 ? "Acima do limite" : "Disponível"} ·{" "}
                        {formatCurrency(Math.abs(left) / 100)}
                      </Text>
                      <Button
                        mode="text"
                        icon="pencil-outline"
                        disabled={busy}
                        onPress={() =>
                          setBudget({
                            id: item.categoryId,
                            name: item.name,
                            limit: moneyInput(item.limitCents),
                          })
                        }
                      >
                        Editar limite
                      </Button>
                    </PlanningCard>
                  );
                })}
                <Button
                  mode="contained"
                  icon="plus"
                  disabled={busy || !availableCategories.length}
                  onPress={() =>
                    setBudget({
                      id: availableCategories[0]?.id ?? null,
                      limit: "",
                    })
                  }
                >
                  Adicionar limite
                </Button>
                {!availableCategories.length && (
                  <Text variant="bodySmall">
                    Cadastre outra categoria de despesa em Gerenciar categorias
                    para adicionar um limite.
                  </Text>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <Text variant="bodySmall">
              Atualize o valor guardado conforme avançar. Esse acompanhamento
              não altera o saldo das contas.
            </Text>
            {!data ? (
              <ActivityIndicator />
            ) : (
              data.goals.length === 0 && <Text>Nenhuma meta cadastrada.</Text>
            )}
            {data?.goals.map((item) => (
              <PlanningCard key={item.id} title={item.name}>
                <Text>
                  {formatCurrency(item.savedCents / 100)} de{" "}
                  {formatCurrency(item.targetCents / 100)}
                </Text>
                <ProgressBar
                  progress={Math.min(1, item.savedCents / item.targetCents)}
                  accessibilityLabel={`Progresso de ${item.name}`}
                />
                <Text>
                  {item.savedCents >= item.targetCents
                    ? "Meta alcançada"
                    : `Faltam ${formatCurrency((item.targetCents - item.savedCents) / 100)}`}
                </Text>
                <Button
                  mode="text"
                  icon="pencil-outline"
                  disabled={busy}
                  onPress={() =>
                    setGoal({
                      id: item.id,
                      name: item.name,
                      target: moneyInput(item.targetCents),
                      saved: moneyInput(item.savedCents),
                    })
                  }
                >
                  Atualizar meta
                </Button>
              </PlanningCard>
            ))}
            <Button
              mode="contained"
              icon="plus"
              disabled={busy}
              onPress={() => setGoal({ name: "", target: "", saved: "" })}
            >
              Criar meta
            </Button>
          </>
        )}
      </KeyboardFormScroll>

      <FormDialog
        title={budget?.name ? "Editar limite" : "Novo limite"}
        visible={!!budget}
        dismissable={!busy}
        onDismiss={() => setBudget(undefined)}
      >
        {budget && (
          <>
            {budget.name ? (
              <Text>{budget.name}</Text>
            ) : (
              <CategoryChoices
                categories={availableCategories}
                selected={budget.id}
                onChange={(id) => setBudget({ ...budget, id })}
              />
            )}
            <MoneyField
              label="Limite mensal (R$)"
              value={budget.limit}
              onChangeText={(limit) => setBudget({ ...budget, limit })}
            />
            <FormDialogActions>
              {budget.name && budget.id !== null && (
                <Button
                  disabled={busy}
                  textColor={theme.colors.error}
                  onPress={() => {
                    const id = budget.id;
                    if (id !== null)
                      confirmRemoval("Remover limite?", () =>
                        removeCategoryBudget(db, id),
                      );
                  }}
                >
                  Remover
                </Button>
              )}
              <Button disabled={busy} onPress={() => setBudget(undefined)}>
                Cancelar
              </Button>
              <Button
                disabled={
                  busy || budget.id === null || !parseCents(budget.limit)
                }
                loading={busy}
                onPress={() => {
                  const id = budget.id;
                  if (id !== null)
                    void submit(async () => {
                      await saveCategoryBudget(
                        db,
                        id,
                        parseCents(budget.limit),
                      );
                      setBudget(undefined);
                    });
                }}
              >
                Salvar
              </Button>
            </FormDialogActions>
          </>
        )}
      </FormDialog>

      <FormDialog
        title={goal?.id ? "Atualizar meta" : "Nova meta"}
        visible={!!goal}
        dismissable={!busy}
        onDismiss={() => setGoal(undefined)}
      >
        {goal && (
          <>
            <TextInput
              label="Nome da meta"
              mode="outlined"
              maxLength={60}
              value={goal.name}
              onChangeText={(name) => setGoal({ ...goal, name })}
            />
            <MoneyField
              label="Valor-alvo (R$)"
              value={goal.target}
              onChangeText={(value) => setGoal({ ...goal, target: value })}
            />
            <MoneyField
              label="Valor já guardado (R$)"
              value={goal.saved}
              onChangeText={(value) => setGoal({ ...goal, saved: value })}
            />
            <FormDialogActions>
              {goal.id !== undefined && (
                <Button
                  disabled={busy}
                  textColor={theme.colors.error}
                  onPress={() => {
                    const id = goal.id;
                    if (id !== undefined)
                      confirmRemoval("Remover meta?", () =>
                        removeSavingsGoal(db, id),
                      );
                  }}
                >
                  Remover
                </Button>
              )}
              <Button disabled={busy} onPress={() => setGoal(undefined)}>
                Cancelar
              </Button>
              <Button
                disabled={busy || !goal.name.trim() || !target || !validSaved}
                loading={busy}
                onPress={() => {
                  void submit(async () => {
                    await saveSavingsGoal(db, {
                      id: goal.id,
                      name: goal.name,
                      targetCents: target,
                      savedCents: saved,
                    });
                    setGoal(undefined);
                  });
                }}
              >
                Salvar
              </Button>
            </FormDialogActions>
          </>
        )}
      </FormDialog>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  month: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  monthLabel: { flexShrink: 1, textAlign: "center" },
});
