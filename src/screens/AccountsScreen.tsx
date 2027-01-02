import { FormDialog, FormDialogActions } from "../components/KeyboardForm";
import { useCallback, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { ActivityIndicator, Button, Text, TextInput } from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { AccountField } from "../components/AccountField";
import { ItemCard } from "../components/ItemCard";
import { radius, useAppTheme } from "../theme";
import { MoneyField, parseCents } from "../components/PlanningForm";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParams } from "../../App";
import {
  deleteAccount,
  primaryAccountId,
  listAccounts,
  saveAccount,
  transferBetweenAccounts,
  type Account,
} from "../database/accounts";
import { processDue } from "../database/planning";
import { formatCurrency } from "../utils/transactionDates";

export function AccountsScreen({
  navigation,
}: NativeStackScreenProps<RootStackParams, "Accounts">) {
  const db = useSQLiteContext();
  const { colors } = useAppTheme();
  const [accounts, setAccounts] = useState<Account[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [draft, setDraft] = useState<{ id?: number; name: string }>();
  const [transfer, setTransfer] = useState<{
    from: number;
    to: number;
    amount: string;
  }>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const load = useCallback(async () => {
    try {
      await processDue(db);
      setAccounts(await listAccounts(db));
      setLoadFailed(false);
    } catch (error) {
      console.warn("Erro ao carregar contas", error);
      setLoadFailed(true);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function submit(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await action();
      setDraft(undefined);
      setTransfer(undefined);
      await load();
    } catch (error) {
      Alert.alert(
        "Não foi possível concluir",
        error instanceof Error ? error.message : "Tente novamente.",
      );
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  function confirmDelete(id: number, name: string) {
    Alert.alert(
      "Excluir conta?",
      `"${name}" será removida. Só é possível excluir contas sem lançamentos.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: () => void submit(() => deleteAccount(db, id)),
        },
      ],
    );
  }

  return (
    <>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        {loadFailed ? (
          <Button onPress={load}>Tentar carregar contas novamente</Button>
        ) : !accounts ? (
          <ActivityIndicator />
        ) : (
          <>
            <View style={[styles.total, { backgroundColor: colors.brand }]}>
              <Text variant="labelLarge" style={{ color: colors.onBrandMuted }}>
                Saldo total
              </Text>
              <Text
                variant="headlineLarge"
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{ color: colors.onBrand }}
              >
                {formatCurrency(
                  accounts.reduce((total, { balance }) => total + balance, 0),
                )}
              </Text>
            </View>
            <View style={styles.buttons}>
              <Button
                icon="plus"
                mode="outlined"
                style={styles.button}
                onPress={() => setDraft({ name: "" })}
              >
                Nova conta
              </Button>
              {accounts.length > 1 && (
                <Button
                  icon="swap-horizontal"
                  mode="contained"
                  style={styles.button}
                  onPress={() =>
                    setTransfer({
                      from: accounts[0].id,
                      to: accounts[1].id,
                      amount: "",
                    })
                  }
                >
                  Transferir
                </Button>
              )}
            </View>
            {accounts.map(({ id, name, balance }) => (
              <ItemCard
                key={id}
                icon={
                  id === primaryAccountId ? "wallet-outline" : "bank-outline"
                }
                title={name}
                details={id === primaryAccountId ? ["Conta padrão"] : []}
                amount={formatCurrency(balance)}
                actions={[
                  {
                    label: "Renomear",
                    disabled: busy,
                    onPress: () => setDraft({ id, name }),
                  },
                  {
                    label: "Saldo inicial",
                    disabled: busy,
                    onPress: () =>
                      navigation.navigate("OpeningBalance", {
                        accountId: id,
                        accountName: name,
                      }),
                  },
                  ...(id === primaryAccountId
                    ? []
                    : [
                        {
                          label: "Excluir",
                          danger: true,
                          disabled: busy,
                          onPress: () => confirmDelete(id, name),
                        },
                      ]),
                ]}
              />
            ))}
          </>
        )}
      </ScrollView>
      <FormDialog
        title={draft?.id ? "Renomear conta" : "Adicionar conta"}
        visible={!!draft}
        dismissable={!busy}
        onDismiss={() => setDraft(undefined)}
      >
        <TextInput
          label="Nome da conta"
          value={draft?.name ?? ""}
          onChangeText={(name) =>
            setDraft((current) => current && { ...current, name })
          }
          maxLength={50}
          disabled={busy}
          mode="outlined"
        />

        <FormDialogActions>
          <Button disabled={busy} onPress={() => setDraft(undefined)}>
            Cancelar
          </Button>
          <Button
            loading={busy}
            disabled={busy || !draft?.name.trim()}
            onPress={() => {
              if (draft)
                void submit(() => saveAccount(db, draft.name, draft.id));
            }}
          >
            Salvar
          </Button>
        </FormDialogActions>
      </FormDialog>
      <FormDialog
        title="Transferir entre contas"
        visible={!!transfer}
        dismissable={!busy}
        onDismiss={() => setTransfer(undefined)}
      >
        {transfer && accounts && (
          <View style={{ gap: 8 }}>
            <AccountField
              label="Origem"
              accounts={accounts}
              value={transfer.from}
              disabled={busy}
              onChange={(from) =>
                setTransfer({
                  ...transfer,
                  from,
                  to: from === transfer.to ? transfer.from : transfer.to,
                })
              }
            />
            <AccountField
              label="Destino"
              accounts={accounts.filter(({ id }) => id !== transfer.from)}
              value={transfer.to}
              disabled={busy}
              onChange={(to) => setTransfer({ ...transfer, to })}
            />
            <MoneyField
              value={transfer.amount}
              onChangeText={(amount) => setTransfer({ ...transfer, amount })}
            />
          </View>
        )}

        <FormDialogActions>
          <Button disabled={busy} onPress={() => setTransfer(undefined)}>
            Cancelar
          </Button>
          <Button
            loading={busy}
            disabled={busy || !transfer || !parseCents(transfer.amount)}
            onPress={() => {
              if (transfer)
                void submit(() =>
                  transferBetweenAccounts(
                    db,
                    transfer.from,
                    transfer.to,
                    parseCents(transfer.amount),
                    new Date().toISOString(),
                  ),
                );
            }}
          >
            Transferir
          </Button>
        </FormDialogActions>
      </FormDialog>
    </>
  );
}

const styles = StyleSheet.create({
  total: { padding: 18, borderRadius: radius.large, gap: 2 },
  buttons: { flexDirection: "row", gap: 8 },
  button: { flex: 1 },
});
