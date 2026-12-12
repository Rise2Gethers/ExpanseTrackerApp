import { KeyboardFormScroll } from "../components/KeyboardForm";
import { useCallback, useState } from "react";
import { Alert } from "react-native";
import { Button, Text, TextInput, useTheme } from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import {
  FormActions,
  PlanningCard,
  usePlanningScreen,
} from "../components/PlanningForm";
import { deleteCard, processDue, type Card } from "../database/planning";
import { formatCurrency } from "../utils/transactionDates";

type CardSummary = Card & { outstanding: number };
type Draft = { id?: number; name: string; due: string; closing: string };

export function CreditCardsScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const [cards, setCards] = useState<CardSummary[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const refresh = useCallback(async () => {
    await processDue(db);
    setCards(
      await db.getAllAsync<CardSummary>(`
      SELECT c.*, COALESCE(SUM(i.remaining), 0) AS outstanding
      FROM credit_cards c
      LEFT JOIN card_purchases p ON p.card_id = c.id
      LEFT JOIN card_installments i ON i.purchase_id = p.id
      GROUP BY c.id ORDER BY c.name, c.id
    `),
    );
  }, [db]);
  const { busy, submit } = usePlanningScreen(refresh);

  function save() {
    if (!draft) return;
    const name = draft.name.trim();
    const due = Number(draft.due);
    const closing = draft.closing.trim() ? Number(draft.closing) : null;
    if (
      !name ||
      !Number.isInteger(due) ||
      due < 1 ||
      due > 31 ||
      (closing !== null &&
        (!Number.isInteger(closing) ||
          closing < 1 ||
          closing > 31 ||
          closing === due))
    ) {
      Alert.alert(
        "Confira o cartão",
        "Informe o nome e o vencimento. Se informar o fechamento, use um dia de 1 a 31 diferente do vencimento.",
      );
      return;
    }
    void submit(async () => {
      if (draft.id === undefined) {
        await db.runAsync(
          "INSERT INTO credit_cards (name, due_day, closing_day) VALUES (?, ?, ?)",
          name,
          due,
          closing,
        );
      } else {
        await db.runAsync(
          "UPDATE credit_cards SET name = ?, due_day = ?, closing_day = ? WHERE id = ?",
          name,
          due,
          closing,
          draft.id,
        );
      }
      setDraft(null);
    });
  }

  return (
    <KeyboardFormScroll
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, gap: 12 }}
    >
      <Text>
        Confira as faturas por mês e registre os pagamentos quando forem
        efetuados.
      </Text>
      {!draft ? (
        <Button
          mode="contained"
          icon="plus"
          disabled={busy}
          onPress={() => setDraft({ name: "", due: "10", closing: "" })}
        >
          Novo cartão
        </Button>
      ) : (
        <PlanningCard
          title={draft.id === undefined ? "Novo cartão" : "Editar cartão"}
        >
          <TextInput
            mode="outlined"
            label="Nome ou apelido"
            value={draft.name}
            onChangeText={(name) => setDraft({ ...draft, name })}
          />
          <TextInput
            mode="outlined"
            label="Dia de vencimento da fatura"
            value={draft.due}
            onChangeText={(due) => setDraft({ ...draft, due })}
            keyboardType="number-pad"
            maxLength={2}
          />
          <TextInput
            mode="outlined"
            label="Dia de fechamento (opcional)"
            keyboardType="number-pad"
            maxLength={2}
            value={draft.closing}
            onChangeText={(closing) => setDraft({ ...draft, closing })}
          />
          {draft.id !== undefined && (
            <Text variant="bodySmall">
              Alterar o vencimento vale para novas compras. As parcelas já
              cadastradas mantêm as datas originais.
            </Text>
          )}
          <FormActions
            busy={busy}
            onCancel={() => setDraft(null)}
            onSave={save}
          />
        </PlanningCard>
      )}
      {!cards.length && !draft && <Text>Nenhum cartão cadastrado.</Text>}
      {cards.map((card) => (
        <PlanningCard key={card.id} title={card.name}>
          <Text>Fatura vence no dia {card.due_day}</Text>
          <Text>Total a pagar · {formatCurrency(card.outstanding / 100)}</Text>
          <Button
            disabled={busy || !!draft}
            onPress={() =>
              setDraft({
                id: card.id,
                name: card.name,
                due: String(card.due_day),
                closing: card.closing_day?.toString() ?? "",
              })
            }
          >
            Editar cartão
          </Button>
          <Button
            icon="delete-outline"
            textColor={theme.colors.error}
            disabled={busy || !!draft}
            onPress={() =>
              Alert.alert(
                "Excluir cartão?",
                `"${card.name}" será removido. Só é possível excluir cartões sem compras ou assinaturas ativas.`,
                [
                  { text: "Cancelar", style: "cancel" },
                  {
                    text: "Excluir",
                    style: "destructive",
                    onPress: () => void submit(() => deleteCard(db, card.id)),
                  },
                ],
              )
            }
          >
            Excluir cartão
          </Button>
        </PlanningCard>
      ))}
    </KeyboardFormScroll>
  );
}
