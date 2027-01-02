import { KeyboardFormScroll } from "../components/KeyboardForm";
import { useCallback, useState } from "react";
import { Alert } from "react-native";
import { SegmentedButtons, Text, TextInput } from "react-native-paper";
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
import { parseDay } from "../database/planning";
import { getOpeningBalance, setOpeningBalance } from "../database/transactions";
import { displayDay, transactionDay } from "../utils/transactionDates";

export function OpeningBalanceScreen({
  navigation,
  route,
}: NativeStackScreenProps<RootStackParams, "OpeningBalance">) {
  const db = useSQLiteContext();
  const accountId = route.params?.accountId;
  const [date, setDate] = useState(() =>
    displayDay(transactionDay(new Date())),
  );
  const [amount, setAmount] = useState("");
  const [sign, setSign] = useState("positive");
  const [ready, setReady] = useState(false);
  const refresh = useCallback(async () => {
    const saved = await getOpeningBalance(db, accountId);
    if (saved) {
      setDate(displayDay(transactionDay(saved.date)));
      setAmount(Math.abs(saved.value).toFixed(2).replace(".", ","));
      setSign(saved.value < 0 ? "negative" : "positive");
    }
    setReady(true);
  }, [db, accountId]);
  const { busy, submit } = usePlanningScreen(refresh);

  function save() {
    const day = parseDay(date);
    const cents = parseCents(amount);
    if (
      !day ||
      day > transactionDay(new Date()) ||
      (!cents && !/^0+(?:[,.]0{1,2})?$/.test(amount.trim()))
    ) {
      Alert.alert(
        "Confira o saldo inicial",
        "Informe um valor e uma data até hoje, no formato DD/MM/AAAA.",
      );
      return;
    }
    void submit(async () => {
      await setOpeningBalance(
        db,
        sign === "negative" ? -cents : cents,
        `${day}T15:00:00.000Z`,
        accountId,
      );
      navigation.goBack();
    });
  }

  return (
    <KeyboardFormScroll
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16 }}
    >
      <PlanningCard
        title={route.params?.accountName ?? "Saldo na data de referência"}
      >
        <Text>
          Informe quanto havia antes dos lançamentos que você já registrou. Esse
          ajuste entra no saldo e fica fora dos totais de receitas e despesas.
        </Text>
        <SegmentedButtons
          value={sign}
          onValueChange={setSign}
          buttons={[
            { value: "positive", label: "Positivo" },
            { value: "negative", label: "Negativo" },
          ]}
        />
        <MoneyField
          label="Saldo inicial (R$)"
          value={amount}
          onChangeText={setAmount}
        />
        <TextInput
          mode="outlined"
          label="Data (DD/MM/AAAA)"
          value={date}
          onChangeText={setDate}
        />
        <FormActions
          busy={busy || !ready}
          onSave={save}
          onCancel={() => navigation.goBack()}
        />
      </PlanningCard>
    </KeyboardFormScroll>
  );
}
