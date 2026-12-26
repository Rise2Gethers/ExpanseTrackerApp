import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, SectionList, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Checkbox,
  Icon,
  Surface,
  Switch,
  Text,
  TextInput,
  TouchableRipple,
  useTheme,
} from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParams } from "../../App";
import { AccountField } from "../components/AccountField";
import { FormDialog, FormDialogActions } from "../components/KeyboardForm";
import {
  CategoryChoices,
  PlanningCard,
  type CategoryOption,
} from "../components/PlanningForm";
import { accountChoices, primaryAccountId } from "../database/accounts";
import {
  categoryKey,
  importStatement,
  planStatement,
  setOwnAccount,
  type StatementRow,
} from "../database/statements";
import { OfxError, parseOfx, plainText, type Statement } from "../utils/ofx";
import { pickTextFile } from "../utils/pickTextFile";
import { displayDay, formatCurrency } from "../utils/transactionDates";

const ownWarning = "Transferência entre contas suas.";

// Amarelo para o motivo da conferência e azul para a categoria.
const tones = {
  light: {
    warning: { background: "#FFE999", text: "#5C4300" },
    category: { background: "#DCE8FF", text: "#174EA6" },
  },
  dark: {
    warning: { background: "#5A4600", text: "#FFE58A" },
    category: { background: "#1B3A73", text: "#C2D7FF" },
  },
};

export function ImportStatementScreen({
  navigation,
}: NativeStackScreenProps<RootStackParams, "ImportStatement">) {
  const db = useSQLiteContext();
  const { colors, dark } = useTheme();
  const tone = dark ? tones.dark : tones.light;
  const { bottom } = useSafeAreaInsets();
  const [accounts, setAccounts] = useState<
    Awaited<ReturnType<typeof accountChoices>>
  >([]);
  const [accountId, setAccountId] = useState(primaryAccountId);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [statement, setStatement] = useState<Statement>();
  const [rows, setRows] = useState<StatementRow[]>();
  const [imported, setImported] = useState(0);
  const [editing, setEditing] = useState<StatementRow>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      accountChoices(db),
      db.getAllAsync<CategoryOption>(
        "SELECT id, name, is_income FROM categories ORDER BY name",
      ),
    ])
      .then(([choices, options]) => {
        if (!active) return;
        setAccounts(choices);
        setCategories(options);
      })
      .catch((error) => {
        console.error("Erro ao preparar a importação:", error);
        if (active) Alert.alert("Não foi possível carregar as contas.");
      });
    return () => {
      active = false;
    };
  }, [db]);

  const run = useCallback(async (action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      if (!(error instanceof OfxError))
        console.error("Erro na importação do extrato:", error);
      Alert.alert(
        "Não foi possível continuar",
        error instanceof OfxError ? error.message : "Tente novamente.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);

  async function prepare(next: Statement, account: number) {
    const plan = await planStatement(db, account, next.entries);
    setStatement(next);
    setAccountId(account);
    setRows(plan.rows);
    setImported(plan.imported);
  }

  const chooseFile = () =>
    run(async () => {
      const text = await pickTextFile();
      if (text !== null) await prepare(parseOfx(text), accountId);
    });

  const sections = useMemo(() => {
    if (!rows) return [];
    const review = rows.filter((row) => row.own || row.warning);
    const ready = rows.filter((row) => !row.own && !row.warning);
    return [
      {
        key: "review",
        title: "Para conferir",
        hint: "Ficam desmarcados para não contar duas vezes. Marque os que devem entrar.",
        data: review,
      },
      { key: "ready", title: "Novos lançamentos", hint: "", data: ready },
    ].filter(({ data }) => data.length);
  }, [rows]);

  const selected = rows?.filter((row) => row.selected) ?? [];
  const income = selected.reduce((sum, r) => sum + Math.max(r.cents, 0), 0);
  const expenses = selected.reduce((sum, r) => sum + Math.min(r.cents, 0), 0);

  function toggle(row: StatementRow) {
    setRows((current) =>
      current?.map((item) =>
        item.importKey === row.importKey
          ? { ...item, selected: !item.selected }
          : item,
      ),
    );
  }

  // A categoria e "esta conta é minha" valem para o mesmo nome no extrato
  // inteiro; a descrição, só para o lançamento aberto.
  const saveEdit = () =>
    run(async () => {
      if (!editing) return;
      const original = rows?.find((r) => r.importKey === editing.importKey);
      const ownChanged = original?.own !== editing.own;
      const categoryChanged = original?.categoryId !== editing.categoryId;
      if (ownChanged) await setOwnAccount(db, editing.name, editing.own);
      const name = plainText(editing.name);
      setRows((current) =>
        current?.map((item) => {
          const next = { ...item };
          if (ownChanged && plainText(item.name) === name) {
            next.own = editing.own;
            next.selected = !editing.own && !item.warning;
          }
          if (categoryChanged && categoryKey(item) === categoryKey(editing))
            next.categoryId = editing.categoryId;
          if (item.importKey === editing.importKey)
            next.description = editing.description.trim() || item.name;
          return next;
        }),
      );
      setEditing(undefined);
    });

  const confirmImport = () =>
    run(async () => {
      const count = await importStatement(db, accountId, selected);
      Alert.alert(
        "Extrato importado",
        `${count} ${count === 1 ? "lançamento adicionado" : "lançamentos adicionados"} ao histórico.`,
      );
      navigation.goBack();
    });

  const categoryNames = new Map(categories.map(({ id, name }) => [id, name]));
  const sameName = editing
    ? (rows?.filter((row) => plainText(row.name) === plainText(editing.name))
        .length ?? 1)
    : 0;

  return (
    <View style={styles.fill}>
      <SectionList
        sections={sections}
        keyExtractor={(row) => row.importKey}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <PlanningCard title="Extrato da conta">
            <Text>
              No app do banco, exporte o extrato em OFX e escolha o arquivo
              aqui. Nada é lançado antes de você confirmar.
            </Text>
            {!!rows?.length && (
              <Text>
                Toque em um lançamento para mudar a categoria (em azul) ou a
                descrição.
              </Text>
            )}
            <Button
              mode={statement ? "outlined" : "contained"}
              icon="file-upload-outline"
              disabled={busy}
              onPress={chooseFile}
            >
              {statement ? "Escolher outro arquivo" : "Escolher arquivo OFX"}
            </Button>
            {busy && !rows && <ActivityIndicator />}
            {statement && rows && (
              <>
                <Text variant="titleSmall">
                  {statement.bank} · {displayDay(statement.start)} a{" "}
                  {displayDay(statement.end)}
                </Text>
                {statement.balance && (
                  <Text variant="bodySmall">
                    Saldo no banco em {displayDay(statement.balance.day)}:{" "}
                    {formatCurrency(statement.balance.cents / 100)}
                  </Text>
                )}
                {accounts.length > 1 && (
                  <AccountField
                    label="Conta de destino"
                    accounts={accounts}
                    value={accountId}
                    disabled={busy}
                    onChange={(id) => {
                      if (id !== accountId)
                        void run(() => prepare(statement, id));
                    }}
                  />
                )}
                {imported > 0 && (
                  <Text variant="bodySmall">
                    {imported === 1
                      ? "1 lançamento já importado antes ficou de fora."
                      : `${imported} lançamentos já importados antes ficaram de fora.`}
                  </Text>
                )}
                {statement.invalid > 0 && (
                  <Text variant="bodySmall" style={{ color: colors.error }}>
                    {statement.invalid === 1
                      ? "1 registro do arquivo não pôde ser lido."
                      : `${statement.invalid} registros do arquivo não puderam ser lidos.`}
                  </Text>
                )}
                {!rows.length && (
                  <Text>Não há lançamentos novos neste extrato.</Text>
                )}
              </>
            )}
          </PlanningCard>
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.section}>
            <Text variant="titleMedium">
              {section.title} ({section.data.length})
            </Text>
            {!!section.hint && (
              <Text
                variant="bodySmall"
                style={{ color: colors.onSurfaceVariant }}
              >
                {section.hint}
              </Text>
            )}
          </View>
        )}
        renderItem={({ item }) => (
          <Surface style={styles.row} elevation={1}>
            <Checkbox.Android
              status={item.selected ? "checked" : "unchecked"}
              disabled={busy}
              onPress={() => toggle(item)}
              accessibilityLabel={`Lançar ${item.description}, ${formatCurrency(item.cents / 100)}`}
            />
            <TouchableRipple
              style={styles.fill}
              accessibilityRole="button"
              accessibilityHint="Abre a edição do lançamento"
              disabled={busy}
              onPress={() => setEditing(item)}
            >
              <View style={styles.details}>
                <View style={styles.line}>
                  <Text
                    variant="bodyLarge"
                    numberOfLines={1}
                    style={styles.fill}
                  >
                    {item.description}
                  </Text>
                  <Text variant="bodyLarge">
                    {formatCurrency(item.cents / 100)}
                  </Text>
                </View>
                <View style={styles.line}>
                  <Text
                    variant="bodySmall"
                    style={{ color: colors.onSurfaceVariant }}
                  >
                    {displayDay(item.day)}
                  </Text>
                  <View
                    style={[
                      styles.category,
                      { backgroundColor: tone.category.background },
                    ]}
                  >
                    <Icon
                      source={
                        item.categoryId === null
                          ? "tag-plus-outline"
                          : "tag-outline"
                      }
                      size={14}
                      color={tone.category.text}
                    />
                    <Text
                      variant="labelMedium"
                      numberOfLines={1}
                      style={[styles.shrink, { color: tone.category.text }]}
                    >
                      {(item.categoryId !== null &&
                        categoryNames.get(item.categoryId)) ||
                        "Escolher categoria"}
                    </Text>
                  </View>
                </View>
                {(item.own || item.warning) && (
                  <View
                    style={[
                      styles.warning,
                      { backgroundColor: tone.warning.background },
                    ]}
                  >
                    <Icon
                      source={item.own ? "swap-horizontal" : "alert"}
                      size={16}
                      color={tone.warning.text}
                    />
                    <Text
                      variant="bodySmall"
                      style={[styles.fill, { color: tone.warning.text }]}
                    >
                      {item.own ? ownWarning : item.warning}
                    </Text>
                  </View>
                )}
              </View>
            </TouchableRipple>
          </Surface>
        )}
      />
      {!!rows?.length && (
        <Surface
          style={[styles.footer, { paddingBottom: bottom + 12 }]}
          elevation={3}
        >
          <Text variant="bodySmall">
            Entradas {formatCurrency(income / 100)} · Saídas{" "}
            {formatCurrency(Math.abs(expenses) / 100)}
          </Text>
          <Button
            mode="contained"
            loading={busy}
            disabled={busy || !selected.length}
            onPress={confirmImport}
          >
            Importar {selected.length}{" "}
            {selected.length === 1 ? "lançamento" : "lançamentos"}
          </Button>
        </Surface>
      )}
      <FormDialog
        title="Editar lançamento"
        visible={!!editing}
        dismissable={!busy}
        onDismiss={() => setEditing(undefined)}
      >
        {editing && (
          <>
            <Text>
              {displayDay(editing.day)} · {formatCurrency(editing.cents / 100)}
            </Text>
            <TextInput
              mode="outlined"
              label="Descrição"
              value={editing.description}
              onChangeText={(description) =>
                setEditing({ ...editing, description })
              }
            />
            <CategoryChoices
              categories={categories.filter(
                (item) => Boolean(item.is_income) === editing.cents > 0,
              )}
              selected={editing.categoryId}
              onChange={(categoryId) => setEditing({ ...editing, categoryId })}
              allowEmpty
            />
            {editing.kind === "pix" && (
              <View style={styles.line}>
                <View style={styles.fill}>
                  <Text variant="labelLarge">Esta conta é minha</Text>
                  <Text variant="bodySmall">
                    Transferências com {editing.name} ficam desmarcadas, agora e
                    nas próximas importações.
                  </Text>
                </View>
                <Switch
                  value={editing.own}
                  disabled={busy}
                  onValueChange={(own) => setEditing({ ...editing, own })}
                />
              </View>
            )}
            {sameName > 1 && (
              <Text variant="bodySmall">
                A categoria vale para todos os lançamentos do mesmo tipo com
                este nome no extrato.
              </Text>
            )}
          </>
        )}
        <FormDialogActions>
          <Button disabled={busy} onPress={() => setEditing(undefined)}>
            Cancelar
          </Button>
          <Button mode="contained" disabled={busy} onPress={saveEdit}>
            Salvar
          </Button>
        </FormDialogActions>
      </FormDialog>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 8 },
  section: { marginTop: 12, gap: 2 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    paddingLeft: 4,
  },
  details: { paddingVertical: 10, paddingRight: 12, paddingLeft: 4, gap: 6 },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  shrink: { flexShrink: 1 },
  category: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    gap: 4,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  warning: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  footer: { paddingHorizontal: 16, paddingTop: 12, gap: 8 },
});
