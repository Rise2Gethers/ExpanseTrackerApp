import { KeyboardFormScroll } from "../components/KeyboardForm";
import { useCallback, useState } from "react";
import { Alert, View } from "react-native";
import { Button, Chip, Text, TextInput } from "react-native-paper";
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
import { CalendarDateField } from "../components/CalendarDateField";
import {
  monthDate,
  savePurchase,
  saveSubscription,
  suggestFirstDue,
  type Card,
} from "../database/planning";
import { displayDay, transactionDay } from "../utils/transactionDates";
import { ReceiptBanner } from "../components/ReceiptBanner";
import { storeCategory } from "../database/receipts";
import { storeName } from "../utils/nfce";

export function NewCardPurchaseScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootStackParams, "NewCardPurchase">) {
  const db = useSQLiteContext();
  const receipt = route.params?.receipt;
  const [cards, setCards] = useState<Card[]>();
  const [cardId, setCardId] = useState(route.params?.id);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [description, setDescription] = useState(
    receipt?.store ? storeName(receipt.store, receipt.cnpj) : "",
  );
  const [amount, setAmount] = useState(
    receipt?.cents ? (receipt.cents / 100).toFixed(2).replace(".", ",") : "",
  );
  const [count, setCount] = useState("1");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [purchaseDate, setPurchaseDate] = useState(() => {
    const today = transactionDay(new Date());
    return receipt?.issuedAt && receipt.issuedAt <= today
      ? receipt.issuedAt
      : today;
  });
  const [monthOffset, setMonthOffset] = useState(0);
  const [recurring, setRecurring] = useState(false);
  const refresh = useCallback(async () => {
    const [items, options] = await Promise.all([
      db.getAllAsync<Card>("SELECT * FROM credit_cards ORDER BY id"),
      db.getAllAsync<CategoryOption>(
        "SELECT id, name, is_income FROM categories WHERE is_income = 0 ORDER BY name",
      ),
    ]);
    setCards(items);
    setCategories(options);
    if (receipt) {
      const remembered = await storeCategory(db, receipt.cnpj);
      if (remembered !== null) {
        setCategoryId((current) => current ?? remembered);
      }
    }
    setCardId((current) =>
      items.some(({ id }) => id === current)
        ? current
        : items.length === 1
          ? items[0].id
          : undefined,
    );
  }, [db, receipt]);
  const { busy, submit } = usePlanningScreen(refresh);
  const card = cards?.find(({ id }) => id === cardId);
  const suggested = card ? suggestFirstDue(purchaseDate, card) : "";
  const firstDue =
    card && monthOffset
      ? monthDate(suggested, card.due_day, monthOffset)
      : suggested;
  const canGoEarlier =
    card && monthDate(firstDue, card.due_day, -1) >= purchaseDate;

  function save() {
    if (!card) return;
    const cents = parseCents(amount);
    if (recurring) {
      if (!description.trim() || !cents) {
        Alert.alert(
          "Confira a assinatura",
          "Preencha a descrição e o valor mensal.",
        );
        return;
      }
      void submit(async () => {
        await saveSubscription(db, {
          cardId: card.id,
          description: description.trim(),
          categoryId,
          cents,
          firstDate: purchaseDate,
        });
        navigation.goBack();
      });
      return;
    }
    const installments = Number(count);
    if (
      !description.trim() ||
      !Number.isInteger(installments) ||
      installments < 1 ||
      installments > 120 ||
      cents < installments
    ) {
      Alert.alert(
        "Confira a compra",
        "Preencha a descrição, o valor total e a quantidade de parcelas, de 1 a 120.",
      );
      return;
    }
    void submit(async () => {
      await savePurchase(
        db,
        {
          card_id: card.id,
          description: description.trim(),
          purchase_date: purchaseDate,
          cents,
          installments,
          firstDue: monthOffset ? firstDue : undefined,
          categoryId,
        },
        receipt && { ...receipt, cents },
      );
      navigation.goBack();
    });
  }

  return (
    <KeyboardFormScroll
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 18, gap: 14 }}
    >
      {receipt && (
        <ReceiptBanner
          store={receipt.store}
          paymentLabel={receipt.paymentLabel}
          items={receipt.items}
          switchLabel="Lançar como despesa na conta"
          onSwitch={() =>
            navigation.replace("NewEntryScreen", { type: "expense", receipt })
          }
        />
      )}
      <PlanningCard title="Qual cartão você usou?">
        {cards?.length === 0 ? (
          <Button
            mode="contained-tonal"
            onPress={() => navigation.navigate("ManageCards")}
          >
            Cadastrar cartão
          </Button>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {cards?.map((item) => (
              <Chip
                key={item.id}
                selected={item.id === cardId}
                disabled={busy}
                onPress={() => {
                  setCardId(item.id);
                  setMonthOffset(0);
                }}
              >
                {item.name}
              </Chip>
            ))}
          </View>
        )}
      </PlanningCard>
      {card && (
        <PlanningCard
          title={recurring ? "Dados da assinatura" : "Dados da compra"}
        >
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Chip
              icon="shopping-outline"
              selected={!recurring}
              disabled={busy}
              onPress={() => setRecurring(false)}
            >
              Compra
            </Chip>
            {!receipt && (
              <Chip
                icon="autorenew"
                selected={recurring}
                disabled={busy}
                onPress={() => {
                  setRecurring(true);
                  setMonthOffset(0);
                }}
              >
                Assinatura mensal
              </Chip>
            )}
          </View>
          <TextInput
            mode="outlined"
            label="Descrição"
            value={description}
            onChangeText={setDescription}
          />
          <MoneyField
            label={recurring ? "Valor mensal (R$)" : "Valor total (R$)"}
            value={amount}
            onChangeText={setAmount}
          />
          {!recurring && (
            <TextInput
              mode="outlined"
              label="Quantidade de parcelas"
              value={count}
              keyboardType="number-pad"
              maxLength={3}
              onChangeText={setCount}
            />
          )}
          <CalendarDateField
            label={recurring ? "Data da primeira cobrança" : "Data da compra"}
            value={purchaseDate}
            disabled={busy}
            onChange={(date) => {
              setPurchaseDate(date);
              setMonthOffset(0);
            }}
          />
          {recurring ? (
            <Text variant="bodyMedium">
              A cobrança será lançada automaticamente todo dia{" "}
              {Number(purchaseDate.slice(8, 10))} na fatura deste cartão, até
              você cancelar a assinatura na tela do cartão.
            </Text>
          ) : (
            <>
              <Text variant="labelLarge">
                {monthOffset
                  ? "Primeira fatura ajustada"
                  : "Primeira fatura automática"}{" "}
                · {displayDay(firstDue)}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                <Button
                  compact
                  icon="chevron-left"
                  disabled={busy || !canGoEarlier}
                  onPress={() => setMonthOffset((value) => value - 1)}
                >
                  Mês anterior
                </Button>
                <Button
                  compact
                  icon="chevron-right"
                  disabled={busy}
                  onPress={() => setMonthOffset((value) => value + 1)}
                >
                  Próximo mês
                </Button>
              </View>
            </>
          )}
          <CategoryChoices
            categories={categories}
            selected={categoryId}
            onChange={setCategoryId}
            allowEmpty
          />
          <FormActions
            busy={busy}
            onSave={save}
            onCancel={() => navigation.goBack()}
          />
        </PlanningCard>
      )}
    </KeyboardFormScroll>
  );
}
