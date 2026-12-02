import { useCallback, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  ActivityIndicator,
  Button,
  Chip,
  IconButton,
  Text,
  useTheme,
} from "react-native-paper";
import { CalendarDateField } from "./CalendarDateField";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSQLiteContext } from "expo-sqlite";
import {
  FormActions,
  MoneyField,
  parseCents,
  PlanningCard,
  usePlanningScreen,
} from "./PlanningForm";
import {
  confirmCommitment,
  listPendingCommitments,
  processDue,
  type Commitment,
} from "../database/planning";
import {
  displayDay,
  formatCurrency,
  transactionDay,
} from "../utils/transactionDates";

export function PendingSheet({
  onClose,
  onChanged,
}: {
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const theme = useTheme();
  const { bottom } = useSafeAreaInsets();
  const db = useSQLiteContext();
  const [items, setItems] = useState<Commitment[] | null>(null);
  const [draft, setDraft] = useState<{
    item: Commitment;
    amount: string;
    date: string;
  } | null>(null);
  const today = transactionDay(new Date());
  const refresh = useCallback(async () => {
    const now = transactionDay(new Date());
    await processDue(db, now);
    setItems(await listPendingCommitments(db, now));
  }, [db]);
  const { busy, submit } = usePlanningScreen(refresh);

  function confirm() {
    if (!draft) return;
    const date = draft.date;
    const amount = parseCents(draft.amount);
    if (!date || date > transactionDay(new Date()) || !amount) {
      Alert.alert(
        "Confira a confirmação",
        "Informe um valor positivo e selecione uma data até hoje.",
      );
      return;
    }
    void submit(async () => {
      await confirmCommitment(db, draft.item, amount, date);
      setDraft(null);
      await onChanged();
    });
  }

  return (
    <Modal
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.overlay}
      >
        <Pressable
          accessibilityLabel="Fechar pendências"
          onPress={onClose}
          disabled={busy}
          style={StyleSheet.absoluteFill}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.background,
              paddingBottom: Math.max(bottom, 12),
            },
          ]}
        >
          <View style={styles.heading}>
            <Text variant="headlineSmall" accessibilityRole="header">
              Pendências
            </Text>
            <IconButton
              icon="close"
              accessibilityLabel="Fechar"
              disabled={busy}
              onPress={onClose}
            />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.content}
          >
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
                <CalendarDateField
                  label="Data efetiva"
                  value={draft.date}
                  disabled={busy}
                  onChange={(date) => setDraft({ ...draft, date })}
                />
                <FormActions
                  busy={busy}
                  label="Confirmar"
                  onSave={confirm}
                  onCancel={() => setDraft(null)}
                />
              </PlanningCard>
            ) : items === null ? (
              <ActivityIndicator accessibilityLabel="Carregando pendências" />
            ) : items.length ? (
              items.map((item) => (
                <PlanningCard
                  key={`${item.kind}:${item.id}`}
                  title={item.description.replace(/^\[Fixo\] /, "")}
                >
                  <Chip
                    icon={
                      item.due < today
                        ? "clock-alert-outline"
                        : "calendar-outline"
                    }
                    style={styles.chip}
                  >
                    {item.due < today
                      ? "Vencido"
                      : item.due === today
                        ? "Vence hoje"
                        : item.kind === "installment"
                          ? "Fechado"
                          : "Antecipável"}{" "}
                    · {displayDay(item.due)}
                  </Chip>
                  <Text variant="titleLarge">
                    {formatCurrency(item.cents / 100)}
                  </Text>
                  <Button
                    mode="contained-tonal"
                    disabled={busy}
                    onPress={() =>
                      setDraft({
                        item,
                        amount: (Math.abs(item.cents) / 100)
                          .toFixed(2)
                          .replace(".", ","),
                        date: today,
                      })
                    }
                  >
                    {item.cents > 0
                      ? "Marcar como recebido"
                      : "Marcar como pago"}
                  </Button>
                </PlanningCard>
              ))
            ) : (
              <PlanningCard title="Tudo em dia">
                <Text>
                  Nenhum valor fixo ou parcela disponível para confirmar.
                </Text>
              </PlanningCard>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(8, 18, 38, 0.55)",
  },
  sheet: {
    maxHeight: "86%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: "hidden",
  },
  heading: {
    paddingLeft: 20,
    paddingRight: 8,
    paddingTop: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  content: { paddingHorizontal: 18, gap: 12, paddingBottom: 18 },
  chip: { alignSelf: "flex-start", maxWidth: "100%" },
});
