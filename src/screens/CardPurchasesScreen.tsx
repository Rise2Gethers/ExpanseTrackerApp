import { KeyboardFormScroll } from "../components/KeyboardForm";
import { useCallback, useState } from "react";
import { Alert, View } from "react-native";
import { Button, Text, useTheme } from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParams } from "../../App";
import {
  FormActions,
  MoneyField,
  parseCents,
  PlanningCard,
  usePlanningScreen,
} from "../components/PlanningForm";
import {
  advancePurchase,
  deletePurchase,
  processDue,
  type Card,
  type Installment,
  type Purchase,
} from "../database/planning";
import { displayDay, formatCurrency } from "../utils/transactionDates";

type Settlement = {
  purchaseId: number;
  installmentId?: number;
  max: number;
  amount: string;
};

export function CardPurchasesScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootStackParams, "CardPurchases">) {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { id: cardId, purchaseId } = route.params;
  const [card, setCard] = useState<Card | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [installments, setInstallments] = useState<Installment[]>([]);
  const [expanded, setExpanded] = useState<number | null>(purchaseId);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const refresh = useCallback(async () => {
    await processDue(db);
    const [item, rows, parts] = await Promise.all([
      db.getFirstAsync<Card>("SELECT * FROM credit_cards WHERE id = ?", cardId),
      db.getAllAsync<Purchase>(
        "SELECT * FROM card_purchases WHERE card_id = ? AND id = ?",
        cardId,
        purchaseId,
      ),
      db.getAllAsync<Installment>(
        "SELECT i.* FROM card_installments i JOIN card_purchases p ON p.id = i.purchase_id WHERE p.card_id = ? AND p.id = ? ORDER BY i.number",
        cardId,
        purchaseId,
      ),
    ]);
    setCard(item);
    setPurchases(rows);
    setInstallments(parts);
  }, [cardId, db, purchaseId]);
  const { busy, submit } = usePlanningScreen(refresh);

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

  function confirmDelete(purchase: Purchase) {
    Alert.alert(
      "Excluir compra?",
      `"${purchase.description}" e todas as parcelas serão removidas das faturas.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: () => {
            void submit(async () => {
              await deletePurchase(db, purchase.id);
              navigation.goBack();
            });
          },
        },
      ],
    );
  }

  return (
    <KeyboardFormScroll
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, gap: 12 }}
    >
      {card && <Text variant="titleLarge">{card.name}</Text>}
      {purchases.length === 0 && <Text>Compra não encontrada.</Text>}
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
                  {!!item.remaining && !settlement && (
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
            {!!remaining && !settlement && (
              <Button
                mode="outlined"
                disabled={busy}
                onPress={() => openSettlement(purchase.id, remaining)}
              >
                Antecipar ou quitar compra
              </Button>
            )}
            {remaining === purchase.cents && !settlement && (
              <Button
                icon="delete-outline"
                textColor={theme.colors.error}
                disabled={busy}
                onPress={() => confirmDelete(purchase)}
              >
                Excluir compra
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
    </KeyboardFormScroll>
  );
}
