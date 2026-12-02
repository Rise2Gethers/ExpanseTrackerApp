import { useCallback, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { Button, Text, TextInput } from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParams } from "../../App";
import {
  CategoryChoices,
  FormActions,
  MoneyField,
  parseCents,
  PlanningCard,
  usePlanningScreen,
  type CategoryOption,
} from "../components/PlanningForm";
import {
  advancePurchase,
  monthDate,
  parseDay,
  processDue,
  savePurchase,
  type Card,
  type Installment,
  type Purchase,
} from "../database/planning";
import {
  displayDay,
  formatCurrency,
  transactionDay,
} from "../utils/transactionDates";

type Draft = {
  description: string;
  amount: string;
  purchaseDate: string;
  firstDue: string;
  count: string;
  category: number | null;
};
type Settlement = {
  purchaseId: number;
  installmentId?: number;
  max: number;
  amount: string;
};

export function CardPurchasesScreen({
  route,
}: NativeStackScreenProps<RootStackParams, "CardPurchases">) {
  const db = useSQLiteContext();
  const cardId = route.params.id;
  const [card, setCard] = useState<Card | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [installments, setInstallments] = useState<Installment[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const refresh = useCallback(async () => {
    await processDue(db);
    const [item, rows, parts, options] = await Promise.all([
      db.getFirstAsync<Card>("SELECT * FROM credit_cards WHERE id = ?", cardId),
      db.getAllAsync<Purchase>(
        "SELECT * FROM card_purchases WHERE card_id = ? ORDER BY purchase_date DESC, id DESC",
        cardId,
      ),
      db.getAllAsync<Installment>(
        "SELECT i.* FROM card_installments i JOIN card_purchases p ON p.id = i.purchase_id WHERE p.card_id = ? ORDER BY i.number",
        cardId,
      ),
      db.getAllAsync<CategoryOption>(
        "SELECT id, name, is_income FROM categories WHERE is_income = 0 ORDER BY name",
      ),
    ]);
    setCard(item);
    setPurchases(rows);
    setInstallments(parts);
    setCategories(options);
  }, [cardId, db]);
  const { busy, submit } = usePlanningScreen(refresh);

  function openPurchase() {
    if (!card) return;
    const today = transactionDay(new Date());
    const thisMonth = monthDate(today, card.due_day);
    setDraft({
      description: "",
      amount: "",
      count: "1",
      category: null,
      purchaseDate: displayDay(today),
      firstDue: displayDay(
        thisMonth > today ? thisMonth : monthDate(today, card.due_day, 1),
      ),
    });
  }

  function save() {
    if (!draft) return;
    const purchaseDate = parseDay(draft.purchaseDate);
    const firstDue = parseDay(draft.firstDue);
    const count = Number(draft.count);
    const cents = parseCents(draft.amount);
    if (
      !draft.description.trim() ||
      !purchaseDate ||
      purchaseDate > transactionDay(new Date()) ||
      !firstDue ||
      firstDue < purchaseDate ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > 120 ||
      cents < count
    ) {
      Alert.alert(
        "Confira a compra",
        "Informe a descrição, o valor total, de 1 a 120 parcelas e as datas em DD/MM/AAAA.",
      );
      return;
    }
    void submit(async () => {
      await savePurchase(db, {
        card_id: cardId,
        description: draft.description.trim(),
        cents,
        installments: count,
        purchase_date: purchaseDate,
        categoryId: draft.category,
        firstDue,
      });
      setDraft(null);
    });
  }

  function openSettlement(
    purchaseId: number,
    max: number,
    installmentId?: number,
  ) {
    setExpanded(purchaseId);
    setSettlement({
      purchaseId,
      max,
      installmentId,
      amount: (max / 100).toFixed(2).replace(".", ","),
    });
  }

  function confirmPayment() {
    if (!settlement) return;
    const cents = parseCents(settlement.amount);
    if (!cents || cents > settlement.max) {
      Alert.alert(
        "Confira o valor",
        `Informe um valor entre R$ 0,01 e ${formatCurrency(settlement.max / 100)}.`,
      );
      return;
    }
    Alert.alert(
      "Confirmar antecipação?",
      `${formatCurrency(cents / 100)} serão descontados do saldo hoje e registrados no Histórico.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Confirmar",
          onPress: () => {
            void submit(async () => {
              await advancePurchase(
                db,
                settlement.purchaseId,
                cents,
                settlement.installmentId,
              );
              setSettlement(null);
            });
          },
        },
      ],
    );
  }

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, gap: 12 }}
    >
      {card && <Text variant="titleLarge">{card.name}</Text>}
      {!draft ? (
        <Button
          mode="contained"
          icon="plus"
          disabled={busy || !card || !!settlement}
          onPress={openPurchase}
        >
          Nova compra
        </Button>
      ) : (
        <PlanningCard title="Nova compra">
          <TextInput
            mode="outlined"
            label="Descrição da compra"
            value={draft.description}
            onChangeText={(description) => setDraft({ ...draft, description })}
          />
          <MoneyField
            label="Valor total (R$)"
            value={draft.amount}
            onChangeText={(amount) => setDraft({ ...draft, amount })}
          />
          <TextInput
            mode="outlined"
            label="Número de parcelas"
            keyboardType="number-pad"
            maxLength={3}
            value={draft.count}
            onChangeText={(count) => setDraft({ ...draft, count })}
          />
          <TextInput
            mode="outlined"
            label="Data da compra (DD/MM/AAAA)"
            maxLength={10}
            value={draft.purchaseDate}
            onChangeText={(purchaseDate) =>
              setDraft({ ...draft, purchaseDate })
            }
          />
          <TextInput
            mode="outlined"
            label="Primeiro vencimento (DD/MM/AAAA)"
            maxLength={10}
            value={draft.firstDue}
            onChangeText={(firstDue) => setDraft({ ...draft, firstDue })}
          />
          <Text variant="bodySmall">
            As demais parcelas seguem o dia de vencimento do cartão. Confira a
            primeira data com seu banco.
          </Text>
          <CategoryChoices
            categories={categories}
            selected={draft.category}
            onChange={(category) => setDraft({ ...draft, category })}
            allowEmpty
          />
          <FormActions
            busy={busy}
            onCancel={() => setDraft(null)}
            onSave={save}
          />
        </PlanningCard>
      )}
      {!purchases.length && !draft && (
        <Text>Nenhuma compra registrada neste cartão.</Text>
      )}
      {purchases.map((purchase) => {
        const parts = installments.filter(
          (item) => item.purchase_id === purchase.id,
        );
        const remaining = parts.reduce((sum, item) => sum + item.remaining, 0);
        const isExpanded = expanded === purchase.id;
        return (
          <PlanningCard key={purchase.id} title={purchase.description}>
            <Text>
              {displayDay(purchase.purchase_date)} · {purchase.installments}x ·
              Total {formatCurrency(purchase.cents / 100)}
            </Text>
            <Text>
              {remaining
                ? `Pendente · ${formatCurrency(remaining / 100)}`
                : "Quitada"}
            </Text>
            <Button
              disabled={!!settlement || busy}
              onPress={() => setExpanded(isExpanded ? null : purchase.id)}
            >
              {isExpanded ? "Ocultar parcelas" : "Ver parcelas"}
            </Button>
            {isExpanded &&
              parts.map((item) => (
                <View key={item.id} style={{ paddingVertical: 5 }}>
                  <Text>
                    {item.number}/{purchase.installments} ·{" "}
                    {displayDay(item.due)} · {formatCurrency(item.cents / 100)}
                  </Text>
                  <Text variant="bodySmall">
                    {item.remaining
                      ? `Em aberto: ${formatCurrency(item.remaining / 100)}`
                      : "Paga"}
                  </Text>
                  {!!item.remaining && !draft && !settlement && (
                    <Button
                      compact
                      disabled={busy}
                      onPress={() =>
                        openSettlement(purchase.id, item.remaining, item.id)
                      }
                    >
                      Antecipar parcela
                    </Button>
                  )}
                </View>
              ))}
            {!!remaining && !draft && !settlement && (
              <Button
                mode="outlined"
                disabled={busy}
                onPress={() => openSettlement(purchase.id, remaining)}
              >
                Antecipar ou quitar compra
              </Button>
            )}
            {settlement?.purchaseId === purchase.id && (
              <View style={{ gap: 8 }}>
                <MoneyField
                  label="Valor a antecipar (R$)"
                  value={settlement.amount}
                  onChangeText={(amount) =>
                    setSettlement({ ...settlement, amount })
                  }
                />
                <Text variant="bodySmall">
                  {settlement.installmentId
                    ? "O valor será abatido da parcela selecionada."
                    : "O valor será abatido das parcelas mais próximas primeiro. Para quitar, mantenha o valor total pendente."}
                </Text>
                <FormActions
                  label="Registrar antecipação"
                  busy={busy}
                  onCancel={() => setSettlement(null)}
                  onSave={confirmPayment}
                />
              </View>
            )}
          </PlanningCard>
        );
      })}
    </ScrollView>
  );
}
