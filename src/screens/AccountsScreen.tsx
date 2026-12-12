import { FormDialog, FormDialogActions } from "../components/KeyboardForm";
import { useCallback, useRef, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  List,
  Text,
  TextInput,
  useTheme,
} from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { AccountField } from "../components/AccountField";
import { MoneyField, parseCents } from "../components/PlanningForm";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParams } from "../../App";
import {
  deleteAccount,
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
  const theme = useTheme();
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

  return (
    <>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        {loadFailed ? (
          <Button onPress={load}>Tentar carregar contas novamente</Button>
        ) : !accounts ? (
          <ActivityIndicator />
        ) : (
          <>
            <Text variant="labelLarge">Saldo total</Text>
            <Text variant="headlineMedium">
              {formatCurrency(
                accounts.reduce((total, account) => total + account.balance, 0),
              )}
            </Text>
            {accounts.map(({ id, name, balance }) => (
              <List.Item
                key={id}
                title={name}
                description={
                  id === 1 ? "Conta padrão · fixos e faturas" : undefined
                }
                left={(props) => (
                  <List.Icon
                    {...props}
                    icon={id === 1 ? "wallet-outline" : "bank-outline"}
                  />
                )}
                right={() => (
                  <Text style={{ alignSelf: "center" }}>
                    {formatCurrency(balance)}
                  </Text>
                )}
                onPress={() => setDraft({ id, name })}
              />
            ))}
            <View style={{ gap: 8 }}>
              <Button
                icon="plus"
                mode="outlined"
                onPress={() => setDraft({ name: "" })}
              >
                Adicionar conta
              </Button>
              {accounts.length > 1 && (
                <Button
                  icon="swap-horizontal"
                  mode="contained"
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
          {draft?.id !== undefined && (
            <Button
              disabled={busy}
              onPress={() => {
                const { id, name } = draft;
                if (id === undefined) return;
                setDraft(undefined);
                navigation.navigate("OpeningBalance", {
                  accountId: id,
                  accountName: name,
                });
              }}
            >
              Saldo inicial
            </Button>
          )}
          {draft?.id !== undefined && draft.id !== 1 && (
            <Button
              disabled={busy}
              textColor={theme.colors.error}
              onPress={() => {
                const { id, name } = draft;
                if (id === undefined) return;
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
              }}
            >
              Excluir
            </Button>
          )}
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
