import { KeyboardFormScroll } from "../components/KeyboardForm";
import { useEffect, useRef, useState } from "react";
import { Alert, StyleSheet } from "react-native";
import {
  ActivityIndicator,
  Button,
  TextInput,
  Icon,
  Surface,
  Text,
  useTheme,
} from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  editManualTransaction,
  getTransaction,
  removeTransaction,
  type Transaction,
} from "../database/transactions";
import {
  transactionDay,
  formatCurrency,
  formatTransactionDate,
} from "../utils/transactionDates";
import {
  FormActions,
  MoneyField,
  parseCents,
} from "../components/PlanningForm";
import { CalendarDateField } from "../components/CalendarDateField";
import { refreshReminders } from "../notifications/reminders";
import type { RootStackParams } from "../../App";
import { receiptForEntry, type SavedReceipt } from "../database/receipts";
import { ReceiptItems } from "../components/ReceiptBanner";

export function TransactionDetailsScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootStackParams, "TransactionDetails">) {
  const database = useSQLiteContext();
  const theme = useTheme();
  const [transaction, setTransaction] = useState<Transaction>();
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const { id } = route.params;

  const [draft, setDraft] = useState<{
    description: string;
    value: string;
    date: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<SavedReceipt | null>(null);
  const lock = useRef(false);
  const kind = transaction?.origin?.kind;
  const canEdit =
    transaction &&
    !kind &&
    !transaction.transfer &&
    !/^\[(Fixo|Pagamento cartão|Antecipação cartão)\]/.test(
      transaction.entry.description,
    );

  async function change(operation: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await operation();
    } catch (error) {
      Alert.alert(
        "Não foi possível concluir",
        error instanceof Error ? error.message : "Tente novamente.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function confirmUndo() {
    Alert.alert(
      "Desfazer confirmação?",
      "O saldo será estornado e o compromisso voltará a ficar pendente.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Desfazer",
          style: "destructive",
          onPress: () => {
            void change(async () => {
              await removeTransaction(database, id);
              refreshReminders(database);
              navigation.goBack();
            });
          },
        },
      ],
    );
  }

  function saveEdit() {
    if (!draft || !transaction) return;
    const cents = parseCents(draft.value);
    const day = draft.date;
    if (!day || day > transactionDay(new Date()) || !cents) {
      Alert.alert(
        "Confira o lançamento",
        "Informe um valor positivo e selecione uma data até hoje.",
      );
      return;
    }
    const date =
      day === transactionDay(transaction.entry.date)
        ? transaction.entry.date
        : `${day}T15:00:00.000Z`;
    void change(async () => {
      await editManualTransaction(
        database,
        id,
        draft.description.trim(),
        cents,
        date,
      );
      setTransaction(await getTransaction(database, id));
      setDraft(undefined);
    });
  }

  useEffect(() => {
    let active = true;
    receiptForEntry(database, id)
      .then((result) => {
        if (active) setReceipt(result);
      })
      .catch((error) => console.error("Erro ao carregar nota fiscal:", error));
    getTransaction(database, id)
      .then((result) => {
        if (!active) return;
        setTransaction(result);
        setStatus("ready");
      })
      .catch((error) => {
        console.error("Erro ao carregar lançamento:", error);
        if (active) setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [database, id]);

  return (
    <KeyboardFormScroll
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
    >
      {status === "loading" && <ActivityIndicator />}
      {status === "error" && (
        <Text>Não foi possível carregar o lançamento.</Text>
      )}
      {status === "ready" &&
        (transaction ? (
          <Surface style={styles.card}>
            <Icon
              source={
                transaction.transfer
                  ? "swap-horizontal"
                  : (transaction.icon ?? "dots-horizontal")
              }
              size={30}
              color={theme.colors.primary}
            />
            <Text variant="titleLarge">
              {transaction.transfer
                ? "Transferência"
                : kind === "opening"
                  ? "Saldo inicial"
                  : (transaction.categoryName ?? "Sem categoria")}
            </Text>
            <Text variant="headlineMedium">
              {formatCurrency(
                transaction.transfer
                  ? transaction.transfer.cents / 100
                  : transaction.entry.value,
              )}
            </Text>
            <Text>
              {transaction.transfer
                ? "Entre contas"
                : kind === "opening"
                  ? "Ajuste de abertura"
                  : transaction.entry.value >= 0
                    ? "Receita"
                    : "Despesa"}{" "}
              · {formatTransactionDate(transaction.entry.date)}
            </Text>
            {!transaction.transfer && transaction.accountName && (
              <Text>Conta · {transaction.accountName}</Text>
            )}
            <Text variant="labelLarge">
              {transaction.transfer ? "Origem → Destino" : "Descrição"}
            </Text>
            <Text selectable>
              {transaction.entry.description.trim() || "Sem descrição"}
            </Text>
            {receipt && receipt.items.length > 0 && (
              <>
                <Text variant="labelLarge">
                  Itens da nota fiscal
                  {receipt.store ? ` · ${receipt.store}` : ""}
                </Text>
                <ReceiptItems items={receipt.items} />
              </>
            )}
            {canEdit &&
              (draft ? (
                <>
                  <MoneyField
                    value={draft.value}
                    onChangeText={(value) => setDraft({ ...draft, value })}
                  />
                  <CalendarDateField
                    value={draft.date}
                    disabled={busy}
                    onChange={(date) => setDraft({ ...draft, date })}
                  />
                  <TextInput
                    mode="outlined"
                    label="Descrição"
                    value={draft.description}
                    onChangeText={(description) =>
                      setDraft({ ...draft, description })
                    }
                  />
                  <FormActions
                    busy={busy}
                    onSave={saveEdit}
                    onCancel={() => setDraft(undefined)}
                  />
                </>
              ) : (
                <Button
                  mode="contained-tonal"
                  icon="pencil-outline"
                  onPress={() =>
                    setDraft({
                      description: transaction.entry.description,
                      value: Math.abs(transaction.entry.value)
                        .toFixed(2)
                        .replace(".", ","),
                      date:
                        transactionDay(transaction.entry.date) ||
                        transactionDay(new Date()),
                    })
                  }
                >
                  Editar lançamento
                </Button>
              ))}
            {(kind === "fixed" || kind === "installment") && (
              <Button
                mode="outlined"
                icon="undo"
                disabled={busy}
                loading={busy}
                onPress={confirmUndo}
              >
                Desfazer confirmação
              </Button>
            )}
          </Surface>
        ) : (
          <Text>Lançamento não encontrado.</Text>
        ))}
    </KeyboardFormScroll>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20 },
  card: { padding: 20, gap: 10, borderRadius: 18 },
});
