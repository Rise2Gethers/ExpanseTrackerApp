import { KeyboardFormScroll } from "../components/KeyboardForm";
import { useCallback, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import {
  Button,
  Chip,
  Divider,
  IconButton,
  List,
  Surface,
  Text,
} from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import { HeaderHeightContext } from "@react-navigation/elements";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import type { CompositeScreenProps } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { MainTabParams, RootStackParams } from "../../App";
import { Header } from "../components";
import { fonts, radius, useAppTheme } from "../theme";
import { CalendarDateField } from "../components/CalendarDateField";
import {
  FormActions,
  MoneyField,
  parseCents,
  PlanningCard,
  usePlanningScreen,
} from "../components/PlanningForm";
import {
  cancelSubscription,
  getCardInvoice,
  listSubscriptions,
  type Subscription,
  updateSubscriptionAmount,
  invoiceClosingDate,
  type Card,
  type Purchase,
  monthDate,
  payCardInvoice,
  processDue,
} from "../database/planning";
import {
  displayDay,
  formatCurrency,
  sentenceCase,
  transactionDay,
} from "../utils/transactionDates";

const monthLabel = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function CardInvoiceScreen({
  navigation,
}: CompositeScreenProps<
  BottomTabScreenProps<MainTabParams, "CreditCards">,
  NativeStackScreenProps<RootStackParams>
>) {
  const db = useSQLiteContext();
  const theme = useAppTheme();
  const { top } = useSafeAreaInsets();
  const [cards, setCards] = useState<Card[]>();
  const [selectedId, setSelectedId] = useState<number>();
  const cardId = selectedId ?? cards?.[0]?.id;
  const [month, setMonth] = useState(() =>
    transactionDay(new Date()).slice(0, 7),
  );
  const [loaded, setLoaded] = useState<{
    month: string;
    purchases: Purchase[];
    subscriptions: Subscription[];
    invoice: Awaited<ReturnType<typeof getCardInvoice>>;
  }>();
  const [draft, setDraft] = useState<{ amount: string; date: string } | null>(
    null,
  );
  const [priceDraft, setPriceDraft] = useState<{
    id: number;
    amount: string;
  } | null>(null);
  const invoice =
    loaded && loaded.month === month && loaded.invoice.card.id === cardId
      ? loaded.invoice
      : undefined;
  const loadId = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++loadId.current;
    await processDue(db);
    const options = await db.getAllAsync<Card>(
      "SELECT * FROM credit_cards ORDER BY id",
    );
    const selected = options.find((item) => item.id === cardId) ?? options[0];
    if (id !== loadId.current) return;
    setCards(options);
    const result = selected
      ? await Promise.all([
          getCardInvoice(db, selected.id, month),
          db.getAllAsync<Purchase>(
            "SELECT * FROM card_purchases WHERE card_id = ? ORDER BY purchase_date DESC, id DESC",
            selected.id,
          ),
          listSubscriptions(db, selected.id),
        ])
      : null;
    if (id === loadId.current) {
      setLoaded(
        result
          ? {
              month,
              invoice: result[0],
              purchases: result[1],
              subscriptions: result[2],
            }
          : undefined,
      );
    }
  }, [db, cardId, month]);
  const { busy, submit } = usePlanningScreen(refresh);
  const today = transactionDay(new Date());

  function changeMonth(offset: number) {
    setDraft(null);
    setMonth((current) => monthDate(current, 1, offset).slice(0, 7));
  }

  function save() {
    if (!draft || !invoice || cardId === undefined) return;
    const cents = parseCents(draft.amount);
    if (!cents || cents > invoice.remaining) {
      Alert.alert(
        "Confira o valor",
        "Informe um valor positivo até o total em aberto.",
      );
      return;
    }
    void submit(async () => {
      await payCardInvoice(db, cardId, month, cents, draft.date);
      setDraft(null);
    });
  }

  function savePrice() {
    if (!priceDraft) return;
    const cents = parseCents(priceDraft.amount);
    if (!cents) {
      Alert.alert("Confira o valor", "Informe um valor mensal positivo.");
      return;
    }
    void submit(async () => {
      await updateSubscriptionAmount(db, priceDraft.id, cents);
      setPriceDraft(null);
    });
  }

  function confirmCancel(subscription: Subscription) {
    Alert.alert(
      "Cancelar assinatura?",
      `"${subscription.description}" não será mais lançada nas próximas faturas. As cobranças já lançadas continuam.`,
      [
        { text: "Voltar", style: "cancel" },
        {
          text: "Cancelar assinatura",
          style: "destructive",
          onPress: () =>
            void submit(() => cancelSubscription(db, subscription.id)),
        },
      ],
    );
  }

  const due = invoice
    ? [...new Set(invoice.items.map((item) => item.due))]
    : [];
  const closing = invoice ? invoiceClosingDate(month, invoice.card) : null;
  const overdue = invoice?.items.some(
    (item) => item.remaining > 0 && item.due < today,
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Header
        title="Cartões"
        rightActionIcon="cog-outline"
        rightActionLabel="Gerenciar cartões"
        onRightActionPress={() => navigation.navigate("ManageCards")}
      />
      {/* Altura do cabeçalho acima, para o teclado não cobrir os campos. */}
      <HeaderHeightContext.Provider value={top + 64}>
        <KeyboardFormScroll
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          {cards?.length === 0 ? (
            <PlanningCard title="Cadastre seu primeiro cartão">
              <Button
                mode="contained"
                icon="plus"
                onPress={() => navigation.navigate("ManageCards")}
              >
                Cadastrar cartão
              </Button>
            </PlanningCard>
          ) : (
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chips}
              >
                {cards?.map((card) => (
                  <Chip
                    key={card.id}
                    icon="credit-card-outline"
                    selected={cardId === card.id}
                    disabled={busy}
                    onPress={() => {
                      setSelectedId(card.id);
                      setDraft(null);
                    }}
                  >
                    {card.name}
                  </Chip>
                ))}
              </ScrollView>
              <View style={styles.month}>
                <IconButton
                  icon="chevron-left"
                  accessibilityLabel="Mês anterior"
                  disabled={busy}
                  onPress={() => changeMonth(-1)}
                />
                <Text variant="titleLarge" style={styles.monthText}>
                  {sentenceCase(
                    monthLabel.format(new Date(`${month}-01T12:00:00Z`)),
                  )}
                </Text>
                <IconButton
                  icon="chevron-right"
                  accessibilityLabel="Próximo mês"
                  disabled={busy}
                  onPress={() => changeMonth(1)}
                />
              </View>
              {invoice ? (
                <>
                  <View
                    style={[
                      styles.summary,
                      { backgroundColor: theme.colors.cardFace },
                    ]}
                  >
                    <Text variant="titleMedium" style={styles.white}>
                      {invoice.card.name}
                    </Text>
                    <Text style={styles.white}>Em aberto</Text>
                    <Text variant="displaySmall" style={styles.amount}>
                      {formatCurrency(invoice.remaining / 100)}
                    </Text>
                    <View style={styles.totals}>
                      <Text style={styles.white}>
                        Total · {formatCurrency(invoice.total / 100)}
                      </Text>
                      <Text style={styles.white}>
                        Pago · {formatCurrency(invoice.paid / 100)}
                      </Text>
                    </View>
                  </View>
                  <Surface style={styles.cardInfo}>
                    <View style={styles.fact}>
                      <Text variant="labelMedium">Fechamento</Text>
                      <Text variant="titleSmall">
                        {closing ? displayDay(closing) : "Não configurado"}
                      </Text>
                    </View>
                    <View style={styles.fact}>
                      <Text variant="labelMedium">
                        {due.length > 1 ? "Vencimentos" : "Vencimento"}
                      </Text>
                      <Text variant="titleSmall">
                        {(due.length
                          ? due
                          : [monthDate(month, invoice.card.due_day)]
                        )
                          .map(displayDay)
                          .join(" · ")}
                      </Text>
                    </View>
                  </Surface>
                  {draft ? (
                    <PlanningCard title="Registrar pagamento">
                      <MoneyField
                        value={draft.amount}
                        onChangeText={(amount) =>
                          setDraft({ ...draft, amount })
                        }
                      />
                      <CalendarDateField
                        label="Data do pagamento"
                        value={draft.date}
                        onChange={(date) => setDraft({ ...draft, date })}
                        disabled={busy}
                      />
                      <Text variant="bodySmall">
                        Em um pagamento parcial, as parcelas com vencimento mais
                        próximo são abatidas primeiro.
                      </Text>
                      <FormActions
                        busy={busy}
                        onCancel={() => setDraft(null)}
                        onSave={save}
                      />
                    </PlanningCard>
                  ) : (
                    <>
                      {invoice.remaining > 0 && (
                        <Button
                          mode="contained"
                          icon="credit-card-check-outline"
                          disabled={busy}
                          onPress={() =>
                            setDraft({
                              amount: (invoice.remaining / 100)
                                .toFixed(2)
                                .replace(".", ","),
                              date: today,
                            })
                          }
                        >
                          Registrar pagamento
                        </Button>
                      )}
                      <Button
                        mode="outlined"
                        icon="plus"
                        onPress={() =>
                          navigation.navigate("NewCardPurchase", {
                            id: invoice.card.id,
                          })
                        }
                      >
                        Nova compra
                      </Button>
                    </>
                  )}
                  <View style={styles.section}>
                    <Text variant="titleLarge">Parcelas da fatura</Text>
                    {invoice.items.length > 0 && (
                      <Chip
                        icon={
                          overdue
                            ? "clock-alert-outline"
                            : invoice.remaining
                              ? "calendar-outline"
                              : "check"
                        }
                        style={styles.chip}
                      >
                        {overdue
                          ? "Com parcelas vencidas"
                          : invoice.remaining
                            ? "Em aberto"
                            : "Quitada"}
                      </Chip>
                    )}
                  </View>
                  {invoice.items.length === 0 && (
                    <Text>Nenhuma parcela neste mês.</Text>
                  )}
                  {invoice.items.length > 0 && (
                    <Surface style={styles.list}>
                      {invoice.items.map((item, index) => (
                        <View key={item.id}>
                          {index > 0 && <Divider />}
                          <List.Item
                            title={item.description}
                            description={`Parcela ${item.number}/${item.installments} · ${displayDay(item.due)} · ${item.remaining ? formatCurrency(item.remaining / 100) + " em aberto" : "Paga"}`}
                            right={() => (
                              <Text
                                variant="labelLarge"
                                style={styles.listValue}
                              >
                                {formatCurrency(item.cents / 100)}
                              </Text>
                            )}
                            onPress={() =>
                              navigation.navigate("CardPurchases", {
                                id: invoice.card.id,
                                purchaseId: item.purchase_id,
                              })
                            }
                          />
                        </View>
                      ))}
                    </Surface>
                  )}
                  <Text variant="titleLarge" style={styles.section}>
                    Assinaturas
                  </Text>
                  {!loaded?.subscriptions.length ? (
                    <Text>
                      Nenhuma assinatura ativa. Use “Nova compra” → “Assinatura
                      mensal” para cobranças que se repetem todo mês.
                    </Text>
                  ) : (
                    <Surface style={styles.list}>
                      {loaded.subscriptions.map((subscription, index) => (
                        <View key={subscription.id}>
                          {index > 0 && <Divider />}
                          <List.Item
                            title={subscription.description}
                            description={`Todo dia ${subscription.day} · próxima em ${displayDay(subscription.next_date)}`}
                            left={(props) => (
                              <List.Icon {...props} icon="autorenew" />
                            )}
                            right={() => (
                              <Text
                                variant="labelLarge"
                                style={styles.listValue}
                              >
                                {formatCurrency(subscription.cents / 100)}
                              </Text>
                            )}
                          />
                          {priceDraft?.id === subscription.id ? (
                            <View style={styles.inlineForm}>
                              <MoneyField
                                label="Novo valor mensal (R$)"
                                value={priceDraft.amount}
                                onChangeText={(amount) =>
                                  setPriceDraft({ ...priceDraft, amount })
                                }
                              />
                              <Text variant="bodySmall">
                                Vale a partir da próxima cobrança.
                              </Text>
                              <FormActions
                                busy={busy}
                                onCancel={() => setPriceDraft(null)}
                                onSave={savePrice}
                              />
                            </View>
                          ) : (
                            <View style={styles.rowActions}>
                              <Button
                                compact
                                icon="pencil-outline"
                                disabled={busy || !!priceDraft}
                                onPress={() =>
                                  setPriceDraft({
                                    id: subscription.id,
                                    amount: (subscription.cents / 100)
                                      .toFixed(2)
                                      .replace(".", ","),
                                  })
                                }
                              >
                                Alterar valor
                              </Button>
                              <Button
                                compact
                                icon="close"
                                textColor={theme.colors.error}
                                disabled={busy || !!priceDraft}
                                onPress={() => confirmCancel(subscription)}
                              >
                                Cancelar
                              </Button>
                            </View>
                          )}
                        </View>
                      ))}
                    </Surface>
                  )}
                  <Text variant="titleLarge" style={styles.section}>
                    Histórico de compras
                  </Text>
                  {!loaded?.purchases.length ? (
                    <Text>Nenhuma compra registrada neste cartão.</Text>
                  ) : (
                    <Surface style={styles.list}>
                      {loaded.purchases.map((purchase, index) => (
                        <View key={purchase.id}>
                          {index > 0 && <Divider />}
                          <List.Item
                            title={purchase.description}
                            description={`${displayDay(purchase.purchase_date)} · ${purchase.subscription_id ? "Assinatura" : `${purchase.installments}x`}`}
                            left={(props) => (
                              <List.Icon
                                {...props}
                                icon={
                                  purchase.subscription_id
                                    ? "autorenew"
                                    : "shopping-outline"
                                }
                              />
                            )}
                            right={() => (
                              <Text
                                variant="labelLarge"
                                style={styles.listValue}
                              >
                                {formatCurrency(purchase.cents / 100)}
                              </Text>
                            )}
                            onPress={() =>
                              navigation.navigate("CardPurchases", {
                                id: invoice.card.id,
                                purchaseId: purchase.id,
                              })
                            }
                          />
                        </View>
                      ))}
                    </Surface>
                  )}
                </>
              ) : (
                <Text>Carregando fatura…</Text>
              )}
            </>
          )}
        </KeyboardFormScroll>
      </HeaderHeightContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingTop: 4, gap: 12, paddingBottom: 32 },
  chips: { gap: 8, alignItems: "center" },
  cardInfo: {
    flexDirection: "row",
    gap: 12,
    padding: 14,
    borderRadius: radius.large,
  },
  fact: { flex: 1, gap: 4 },
  list: { borderRadius: radius.large, overflow: "hidden" },
  listValue: { alignSelf: "center", marginRight: 12 },
  inlineForm: { gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  rowActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    paddingHorizontal: 8,
    paddingBottom: 6,
  },
  month: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  monthText: {
    flexShrink: 1,
    textAlign: "center",
  },
  summary: { padding: 16, borderRadius: radius.large, gap: 4 },
  white: { color: "#DDE3FF" },
  amount: { color: "#FFFFFF", fontFamily: fonts.bold },
  totals: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 5 },
  section: { gap: 8, marginTop: 8 },
  chip: { alignSelf: "flex-start" },
});
