import { useEffect, useRef, useState } from "react";
import { Alert, View } from "react-native";
import { ActivityIndicator, Button, List, Text, TextInput } from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import { AccountField } from "../components/AccountField";
import { FormDialog, FormDialogActions, KeyboardFormScroll } from "../components/KeyboardForm";
import { PlanningCard } from "../components/PlanningForm";
import { accountChoices, primaryAccountId } from "../database/accounts";
import { importCsvTransactions, parseTransactionsCsv, planCsvImport } from "../database/importCsv";
import { displayDay, formatCurrency } from "../utils/transactionDates";
import { pickTextFile } from "../utils/pickTextFile";

export function ImportCsvScreen() {
  const db = useSQLiteContext();
  const [accounts, setAccounts] = useState<Awaited<ReturnType<typeof accountChoices>>>([]);
  const [accountId, setAccountId] = useState(primaryAccountId);
  const [data, setData] = useState<ReturnType<typeof parseTransactionsCsv>>();
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof planCsvImport>>>();
  const [previewError, setPreviewError] = useState(false);
  const [paste, setPaste] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    accountChoices(db).then((choices) => {
      if (active) setAccounts(choices);
    }).catch(() => {
      if (active) Alert.alert("Não foi possível carregar as contas.");
    });
    return () => { active = false; };
  }, [db]);

  useEffect(() => {
    if (!data || data.errors.length) return;
    let active = true;
    planCsvImport(db, accountId, data.entries).then((plan) => {
      if (active) setPreview(plan);
    }).catch(() => {
      if (active) setPreviewError(true);
    });
    return () => { active = false; };
  }, [db, accountId, data]);

  function loadCsv(text: string) {
    setData(undefined);
    setPreview(undefined);
    setPreviewError(false);
    try {
      setData(parseTransactionsCsv(text));
      setPaste(null);
    } catch (error) {
      Alert.alert("Confira o CSV", error instanceof Error ? error.message : "Não foi possível ler o CSV.");
    }
  }

  async function chooseFile() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const text = await pickTextFile();
      if (text !== null) loadCsv(text);
    } catch {
      Alert.alert("Não foi possível abrir o CSV", "Você também pode colar o conteúdo do arquivo.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function confirmImport() {
    if (lock.current || !data || data.errors.length || !preview?.toImport.length) return;
    lock.current = true;
    setBusy(true);
    try {
      const imported = await importCsvTransactions(db, accountId, data.entries);
      setPreview(undefined);
      setData(undefined);
      Alert.alert("Importação concluída", `${imported} lançamento(s) adicionado(s) ao histórico.`);
    } catch (error) {
      Alert.alert("Não foi possível importar", error instanceof Error ? error.message : "Tente novamente.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <KeyboardFormScroll contentContainerStyle={{ padding: 16, gap: 12 }}>
        <PlanningCard title="Arquivo de lançamentos">
          <Text>Use o CSV exportado pelo app ou uma planilha com as colunas Data, Descrição e Valor. Use valor negativo para despesas quando não houver coluna Tipo.</Text>
          <Text variant="bodySmall">Exemplo · 05/12/2026;Mercado;-29,90</Text>
          <Button mode="contained" icon="file-delimited-outline" disabled={busy} onPress={chooseFile}>Escolher CSV</Button>
          <Button disabled={busy} onPress={() => setPaste("")}>Colar conteúdo</Button>
        </PlanningCard>

        {data && (
          <PlanningCard title="Prévia da importação">
            {data.errors.length ? (
              <>
                <Text>{data.errors.length} registro(s) com erro. Corrija o arquivo antes de importar.</Text>
                {data.errors.slice(0, 5).map((error) => <Text key={error}>{error}</Text>)}
              </>
            ) : (
              <>
                <AccountField label="Conta de destino" accounts={accounts} value={accountId} disabled={busy || !accounts.length}
                  onChange={(id) => {
                    if (id === accountId) return;
                    setPreview(undefined);
                    setPreviewError(false);
                    setAccountId(id);
                  }} />
                {previewError ? <Text>Não foi possível calcular a prévia para esta conta.</Text> : !preview ? (
                  <ActivityIndicator />
                ) : (
                  <>
                    <Text>{preview.toImport.length} novos · {preview.duplicates} já existentes · {data.skipped} ignorados</Text>
                    {preview.uncategorized > 0 && <Text>{preview.uncategorized} sem categoria correspondente.</Text>}
                    {data.skipped > 0 && <Text variant="bodySmall">Transferências, saldos iniciais, fixos e faturas ficam de fora desta importação.</Text>}
                    {preview.toImport.slice(0, 5).map((row, index) => (
                      <List.Item
                        key={index}
                        title={row.description || row.category || "Sem descrição"}
                        description={displayDay(row.day)}
                        right={() => <Text style={{ alignSelf: "center" }}>{formatCurrency(row.cents / 100)}</Text>}
                      />
                    ))}
                    {preview.toImport.length > 5 && <Text variant="bodySmall">Mostrando os 5 primeiros.</Text>}
                    <Button mode="contained" disabled={busy || !preview.toImport.length} loading={busy} onPress={confirmImport}>
                      Importar lançamentos
                    </Button>
                  </>
                )}
              </>
            )}
          </PlanningCard>
        )}
      </KeyboardFormScroll>
      <FormDialog title="Colar conteúdo do CSV" visible={paste !== null} dismissable={!busy} onDismiss={() => setPaste(null)}>
        <View>
          <TextInput label="Conteúdo do arquivo" value={paste ?? ""} onChangeText={setPaste}
            mode="outlined" multiline numberOfLines={5} style={{ maxHeight: 150 }} autoCapitalize="none" autoCorrect={false} />
        </View>
        <FormDialogActions>
          <Button onPress={() => setPaste(null)}>Cancelar</Button>
          <Button disabled={!paste?.trim()} onPress={() => { if (paste) loadCsv(paste); }}>Ver prévia</Button>
        </FormDialogActions>
      </FormDialog>
    </>
  );
}
