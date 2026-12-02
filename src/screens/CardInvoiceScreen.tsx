import { useCallback, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { Button, Chip, IconButton, Text, useTheme } from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParams } from "../../App";
import { CalendarDateField } from "../components/CalendarDateField";
import {
  FormActions,
  MoneyField,
  parseCents,
  PlanningCard,
  usePlanningScreen,
} from "../components/PlanningForm";
import {
  getCardInvoice,
  monthDate,
  payCardInvoice,
} from "../database/planning";
import {
  displayDay,
  formatCurrency,
  transactionDay,
} from "../utils/transactionDates";

const monthLabel = new Intl.DateTimeFormat("pt-BR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function CardInvoiceScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootStackParams, "CardInvoice">) {
  const db = useSQLiteContext();
  const theme = useTheme();
  const cardId = route.params.id;
  const [month, setMonth] = useState(() =>
    transactionDay(new Date()).slice(0, 7),
  );
  const [loaded, setLoaded] = useState<{
    month: string;
    invoice: Awaited<ReturnType<typeof getCardInvoice>>;
  }>();
  const [draft, setDraft] = useState<{ amount: string; date: string } | null>(
    null,
  );
  const invoice = loaded?.month === month ? loaded.invoice : undefined;
  const loadId = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++loadId.current;
    const result = await getCardInvoice(db, cardId, month);
    if (id === loadId.current) setLoaded({ month, invoice: result });
  }, [db, cardId, month]);
  const { busy, submit } = usePlanningScreen(refresh);
  const today = transactionDay(new Date());

  function changeMonth(offset: number) {
    setDraft(null);
    setMonth((current) => monthDate(current, 1, offset).slice(0, 7));
  }

  function save() {
    if (!draft || !invoice) return;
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

  const due = invoice
    ? [...new Set(invoice.items.map((item) => item.due))]
    : [];
  const overdue = invoice?.items.some(
    (item) => item.remaining > 0 && item.due < today,
  );

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
    >
      <View style={styles.month}>
        <IconButton
          icon="chevron-left"
          accessibilityLabel="Mês anterior"
          disabled={busy}
          onPress={() => changeMonth(-1)}
        />
        <Text variant="titleLarge" style={styles.monthText}>
          {monthLabel.format(new Date(`${month}-01T12:00:00Z`))}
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
              { backgroundColor: theme.dark ? "#1E4789" : "#174791" },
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
            {due.length > 0 && (
              <Text style={styles.white}>
                {due.length === 1 ? "Vencimento" : "Vencimentos"} ·{" "}
                {due.map(displayDay).join(" · ")}
              </Text>
            )}
          </View>
          {draft ? (
            <PlanningCard title="Registrar pagamento">
              <MoneyField
                value={draft.amount}
                onChangeText={(amount) => setDraft({ ...draft, amount })}
              />
              <CalendarDateField
                label="Data do pagamento"
                value={draft.date}
                onChange={(date) => setDraft({ ...draft, date })}
                disabled={busy}
              />
              <Text variant="bodySmall">
                Em um pagamento parcial, as parcelas com vencimento mais próximo
                são abatidas primeiro.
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
                icon="receipt-text-outline"
                onPress={() =>
                  navigation.navigate("CardPurchases", { id: cardId })
                }
              >
                Ver compras do cartão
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
          {invoice.items.map((item) => (
            <PlanningCard key={item.id} title={item.description}>
              <Text>
                {item.category_name ?? "Sem categoria"} · Parcela {item.number}/
                {item.installments} · {displayDay(item.due)}
              </Text>
              <Text variant="titleMedium">
                {formatCurrency(item.cents / 100)}
              </Text>
              <Text variant="bodySmall">
                {item.remaining === 0
                  ? "Paga"
                  : item.remaining === item.cents
                    ? "Em aberto"
                    : `Restam ${formatCurrency(item.remaining / 100)}`}
              </Text>
            </PlanningCard>
          ))}
        </>
      ) : (
        <Text>Carregando fatura…</Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 18, gap: 14, paddingBottom: 32 },
  month: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  monthText: {
    textTransform: "capitalize",
    flexShrink: 1,
    textAlign: "center",
  },
  summary: { padding: 20, borderRadius: 22, gap: 8 },
  white: { color: "#E8F1FF" },
  amount: { color: "#FFFFFF", fontWeight: "700" },
  totals: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 5 },
  section: { gap: 8, marginTop: 8 },
  chip: { alignSelf: "flex-start" },
});
