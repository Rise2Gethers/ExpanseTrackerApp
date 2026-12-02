import { useCallback, useState } from "react";
import { Alert, ScrollView } from "react-native";
import { Button, Text, TextInput } from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParams } from "../../App";
import {
  FormActions,
  PlanningCard,
  usePlanningScreen,
} from "../components/PlanningForm";
import { processDue, type Card } from "../database/planning";
import { formatCurrency } from "../utils/transactionDates";

type CardSummary = Card & { outstanding: number };
type Draft = { id?: number; name: string; expiry: string; due: string };

export function CreditCardsScreen({
  navigation,
}: NativeStackScreenProps<RootStackParams, "CreditCards">) {
  const db = useSQLiteContext();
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
    const expiry = /^(0[1-9]|1[0-2])\/(\d{4})$/.exec(draft.expiry.trim());
    const due = Number(draft.due);
    if (
      !name ||
      !expiry ||
      Number(expiry[2]) < 1900 ||
      !Number.isInteger(due) ||
      due < 1 ||
      due > 31
    ) {
      Alert.alert(
        "Confira o cartão",
        "Informe o nome, a validade em MM/AAAA e o dia de vencimento de 1 a 31.",
      );
      return;
    }
    const date = `${expiry[2]}-${expiry[1]}`;
    void submit(async () => {
      if (draft.id === undefined) {
        await db.runAsync(
          "INSERT INTO credit_cards (name, expiry, due_day) VALUES (?, ?, ?)",
          name,
          date,
          due,
        );
      } else {
        await db.runAsync(
          "UPDATE credit_cards SET name = ?, expiry = ?, due_day = ? WHERE id = ?",
          name,
          date,
          due,
          draft.id,
        );
      }
      setDraft(null);
    });
  }

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, gap: 12 }}
    >
      <Text>
        Use um apelido para identificar cada cartão. Os pagamentos são
        registrados no app nas datas programadas.
      </Text>
      {!draft ? (
        <Button
          mode="contained"
          icon="plus"
          disabled={busy}
          onPress={() => setDraft({ name: "", expiry: "", due: "10" })}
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
            label="Validade (MM/AAAA)"
            placeholder="12/2028"
            value={draft.expiry}
            maxLength={7}
            onChangeText={(expiry) => setDraft({ ...draft, expiry })}
          />
          <TextInput
            mode="outlined"
            label="Dia de vencimento da fatura"
            value={draft.due}
            onChangeText={(due) => setDraft({ ...draft, due })}
            keyboardType="number-pad"
            maxLength={2}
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
          <Text>
            Vencimento dia {card.due_day} · Validade{" "}
            {card.expiry.split("-").reverse().join("/")}
          </Text>
          <Text>Total a pagar · {formatCurrency(card.outstanding / 100)}</Text>
          <Button
            disabled={busy || !!draft}
            icon="credit-card-outline"
            mode="outlined"
            onPress={() =>
              navigation.navigate("CardPurchases", { id: card.id })
            }
          >
            Ver compras e parcelas
          </Button>
          <Button
            disabled={busy || !!draft}
            onPress={() =>
              setDraft({
                id: card.id,
                name: card.name,
                expiry: card.expiry.split("-").reverse().join("/"),
                due: String(card.due_day),
              })
            }
          >
            Editar cartão
          </Button>
        </PlanningCard>
      ))}
    </ScrollView>
  );
}
