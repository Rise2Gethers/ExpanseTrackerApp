import { useCallback, useState } from "react";
import { Alert, ScrollView, StyleSheet } from "react-native";
import { Button, Chip, Text, TextInput } from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import {
  FormActions,
  MoneyField,
  parseCents,
  PlanningCard,
  usePlanningScreen,
} from "../components/PlanningForm";
import {
  confirmCommitment,
  getForecast,
  parseDay,
  processDue,
  type Commitment,
} from "../database/planning";
import {
  displayDay,
  formatCurrency,
  transactionDay,
} from "../utils/transactionDates";

export function CommitmentsScreen() {
  const db = useSQLiteContext();
  const [items, setItems] = useState<Commitment[]>([]);
  const [draft, setDraft] = useState<{
    item: Commitment;
    amount: string;
    date: string;
  } | null>(null);
  const today = transactionDay(new Date());
  const refresh = useCallback(async () => {
    const now = transactionDay(new Date());
    await processDue(db, now);
    setItems((await getForecast(db, now)).upcoming);
  }, [db]);
  const { busy, submit } = usePlanningScreen(refresh);

  function confirm() {
    if (!draft) return;
    const date = parseDay(draft.date);
    const amount = parseCents(draft.amount);
    if (!date || date > transactionDay(new Date()) || !amount) {
      Alert.alert(
        "Confira a confirmação",
        "Informe um valor positivo e a data em DD/MM/AAAA, até hoje.",
      );
      return;
    }
    void submit(async () => {
      await confirmCommitment(db, draft.item, amount, date);
      setDraft(null);
    });
  }

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
    >
      <Text variant="headlineSmall">A pagar e a receber</Text>
      <Text>
        Veja os compromissos vencidos e os previstos até o fim do mês. Os
        valores confirmados entram no Histórico.
      </Text>
      {draft ? (
        <PlanningCard
          title={
            draft.item.cents > 0
              ? "Confirmar recebimento"
              : "Confirmar pagamento"
          }
        >
          <Text>{draft.item.description}</Text>
          <MoneyField
            label="Valor efetivo (R$)"
            value={draft.amount}
            onChangeText={(amount) => setDraft({ ...draft, amount })}
          />
          <TextInput
            mode="outlined"
            label="Data efetiva (DD/MM/AAAA)"
            value={draft.date}
            onChangeText={(date) => setDraft({ ...draft, date })}
          />
          <FormActions
            busy={busy}
            label="Confirmar"
            onSave={confirm}
            onCancel={() => setDraft(null)}
          />
        </PlanningCard>
      ) : items.length ? (
        items.map((item) => (
          <PlanningCard
            key={`${item.kind}:${item.id}`}
            title={item.description.replace(/^\[Fixo\] /, "")}
          >
            <Chip
              icon={
                item.due < today ? "clock-alert-outline" : "calendar-outline"
              }
              style={styles.chip}
            >
              {item.due < today
                ? "Vencido"
                : item.due === today
                  ? "Vence hoje"
                  : "Previsto"}{" "}
              · {displayDay(item.due)}
            </Chip>
            <Text variant="titleLarge">{formatCurrency(item.cents / 100)}</Text>
            <Button
              mode="contained-tonal"
              disabled={busy || item.id < 0}
              onPress={() =>
                setDraft({
                  item,
                  amount: (Math.abs(item.cents) / 100)
                    .toFixed(2)
                    .replace(".", ","),
                  date: displayDay(today),
                })
              }
            >
              {item.id < 0
                ? "Disponível na data prevista"
                : item.cents > 0
                  ? "Marcar como recebido"
                  : "Marcar como pago"}
            </Button>
          </PlanningCard>
        ))
      ) : (
        <PlanningCard title="Nenhum compromisso para confirmar">
          <Text>
            Os valores fixos ficam disponíveis para confirmação na data
            programada.
          </Text>
        </PlanningCard>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 18, gap: 14, paddingBottom: 32 },
  chip: { alignSelf: "flex-start", maxWidth: "100%" },
});
