import React, { useState, useCallback, useMemo, useRef } from "react";
import {
  View,
  StyleSheet,
  SectionList,
  Alert,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import {
  Text,
  TextInput,
  Button,
  List,
  Divider,
  SegmentedButtons,
  useTheme,
  Icon,
  IconButton,
  Surface,
} from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import { drizzle } from "drizzle-orm/expo-sqlite";
import { asc, eq } from "drizzle-orm";
import { useFocusEffect } from "@react-navigation/native";

import {
  CategoryIconPicker,
  DEFAULT_CATEGORY_ICON,
} from "../components/CategoryIconPicker";
import * as schema from "../database/schemas/productSchema";

// Tipo derivado do schema — TypeScript vai reclamar automaticamente
// se o schema mudar e este tipo ficar desatualizado.
type Category = typeof schema.category.$inferSelect;

export default function ManageCategoriesScreen() {
  const database = useSQLiteContext();
  // useMemo: o objeto drizzle é criado uma vez e reutilizado entre renders.
  // Sem isso, um novo objeto seria instanciado a cada re-render da tela.
  const db = useMemo(() => drizzle(database, { schema }), [database]);
  const theme = useTheme();

  // ── Estado do formulário ───────────────────────────────────────────────
  const [name, setName] = useState("");
  const [selectedIcon, setSelectedIcon] = useState(DEFAULT_CATEGORY_ICON);
  // SegmentedButtons trabalha com string, não boolean
  const [incomeType, setIncomeType] = useState<"false" | "true">("false");
  const [isLoading, setIsLoading] = useState(false);
  const saveLock = useRef(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [editedName, setEditedName] = useState("");
  const [editedIcon, setEditedIcon] = useState(DEFAULT_CATEGORY_ICON);
  const [editedType, setEditedType] = useState("expense");

  // ── Estado da lista ────────────────────────────────────────────────────
  // SectionList exige dados no formato [{ title, data }]
  // Dois grupos: Despesas e Receitas, cada um ordenado por createdAt
  const [sections, setSections] = useState<
    { title: string; data: Category[] }[]
  >([]);

  const fetchCategories = useCallback(async () => {
    try {
      // Busca todas as categorias ordenadas por data de criação
      const data = await db
        .select()
        .from(schema.category)
        .orderBy(asc(schema.category.createdAt));

      // Separa em dois grupos para o SectionList
      const despesas = data.filter((c) => !c.isIncome);
      const receitas = data.filter((c) => c.isIncome);

      // Só mostra a seção se tiver itens — evita cabeçalho de seção vazio
      const result = [];
      if (despesas.length > 0)
        result.push({ title: "Despesas", data: despesas });
      if (receitas.length > 0)
        result.push({ title: "Receitas", data: receitas });
      setSections(result);
    } catch (error) {
      console.error("Erro ao buscar categorias:", error);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void fetchCategories();
    }, [fetchCategories]),
  );

  async function updateCategory() {
    const nextName = editedName.trim();
    if (!editing || !nextName || saveLock.current) return;
    saveLock.current = true;
    setIsLoading(true);
    try {
      await db
        .update(schema.category)
        .set({
          name: nextName,
          icon: editedIcon,
          isIncome: editedType === "income",
          color:
            (editedType === "income") === editing.isIncome
              ? editing.color
              : editedType === "income"
                ? "#2ECC71"
                : "#E74C3C",
        })
        .where(eq(schema.category.id, editing.id));
      setEditing(null);
      await fetchCategories();
    } catch (error) {
      console.error("Erro ao editar categoria:", error);
      Alert.alert("Erro", "Não foi possível editar a categoria.");
    } finally {
      saveLock.current = false;
      setIsLoading(false);
    }
  }

  async function handleAdd() {
    if (saveLock.current) return;
    if (!name.trim()) {
      Alert.alert("Atenção", "O nome da categoria não pode ser vazio.");
      return;
    }
    saveLock.current = true;
    setIsLoading(true);
    try {
      await db.insert(schema.category).values({
        name: name.trim(),
        color: incomeType === "true" ? "#2ECC71" : "#E74C3C",
        isIncome: incomeType === "true",
        icon: selectedIcon,
        // ISO 8601 com Date.now() para ordenar novas categorias após as nativas
        createdAt: new Date().toISOString(),
      });
      // Limpa o formulário após salvar
      setName("");
      setSelectedIcon(DEFAULT_CATEGORY_ICON);
      setIncomeType("false");
      await fetchCategories();
    } catch (error) {
      console.error("Erro ao criar categoria:", error);
      Alert.alert("Erro", "Não foi possível salvar a categoria.");
    } finally {
      saveLock.current = false;
      setIsLoading(false);
    }
  }

  async function handleDelete(cat: Category) {
    // Verifica se há lançamentos vinculados antes de apagar
    const linked = await db
      .select()
      .from(schema.entry)
      .where(eq(schema.entry.categoryId, cat.id))
      .limit(1);

    const msg =
      linked.length > 0
        ? `"${cat.name}" possui lançamentos. Eles ficarão sem categoria. Continuar?`
        : `Apagar a categoria "${cat.name}"?`;

    Alert.alert("Apagar categoria", msg, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Apagar",
        style: "destructive",
        onPress: async () => {
          try {
            await database.withExclusiveTransactionAsync(
              async (transaction) => {
                await transaction.runAsync(
                  "UPDATE fixed_plans SET category_id = NULL WHERE category_id = ?",
                  cat.id,
                );
                await transaction.runAsync(
                  "UPDATE card_purchases SET category_id = NULL WHERE category_id = ?",
                  cat.id,
                );
                await transaction.runAsync(
                  "UPDATE fixed_occurrences SET category_id = NULL WHERE category_id = ?",
                  cat.id,
                );
                const tx = drizzle(transaction);
                await tx
                  .update(schema.entry)
                  .set({ categoryId: null })
                  .where(eq(schema.entry.categoryId, cat.id));
                await tx
                  .delete(schema.category)
                  .where(eq(schema.category.id, cat.id));
              },
            );
            await fetchCategories();
          } catch (err) {
            console.error("Erro ao apagar:", err);
            Alert.alert("Erro", "Não foi possível apagar a categoria.");
          }
        },
      },
    ]);
  }

  // ── Cores semânticas ajustadas para dark mode ──────────────────────────
  // Problema original: "#2ECC71" hardcoded ficava invisível sobre fundo escuro.
  // Solução: usamos as cores do tema para containers e texto, e só usamos
  // verde/vermelho fixo no ícone (que contrasta bem em qualquer fundo).
  function getTypeColors(isIncome: boolean) {
    if (isIncome) {
      return {
        iconColor: "#2ECC71",
        labelColor: theme.dark ? "#A8E6CF" : "#1A7A45", // verde claro no dark, escuro no light
      };
    }
    return {
      iconColor: theme.colors.error,
      labelColor: theme.colors.error,
    };
  }

  // ── Renderização de cada item da lista ────────────────────────────────
  function renderItem({ item }: { item: Category }) {
    const { iconColor, labelColor } = getTypeColors(item.isIncome);
    return (
      <>
        <List.Item
          title={item.name}
          titleStyle={{ color: theme.colors.onSurface, fontWeight: "600" }}
          description={item.isIncome ? "Receita (+)" : "Despesa (-)"}
          descriptionStyle={{ color: labelColor, fontWeight: "500" }}
          left={() => (
            // Círculo colorido com o ícone da categoria
            <View
              style={[
                styles.iconCircle,
                { backgroundColor: theme.colors.elevation.level3 },
              ]}
            >
              <Icon source={item.icon} size={20} color={iconColor} />
            </View>
          )}
          right={() => (
            <View style={{ flexDirection: "row" }}>
              <IconButton
                icon="pencil-outline"
                accessibilityLabel={`Editar ${item.name}`}
                disabled={isLoading}
                onPress={() => {
                  setEditedName(item.name);
                  setEditedIcon(item.icon);
                  setEditedType(item.isIncome ? "income" : "expense");
                  setEditing(item);
                }}
              />
              <IconButton
                icon="trash-can-outline"
                iconColor={theme.colors.error}
                accessibilityLabel={`Excluir ${item.name}`}
                disabled={isLoading}
                onPress={() => {
                  void handleDelete(item).catch((error) => {
                    console.error("Erro ao consultar categoria:", error);
                    Alert.alert(
                      "Erro",
                      "Não foi possível verificar os lançamentos da categoria.",
                    );
                  });
                }}
              />
            </View>
          )}
          style={{ backgroundColor: theme.colors.surface }}
        />
        <Divider />
      </>
    );
  }

  // ── Cabeçalho de cada seção (Despesas / Receitas) ─────────────────────
  function renderSectionHeader({ section }: { section: { title: string } }) {
    const isReceita = section.title === "Receitas";
    return (
      <View
        style={[
          styles.sectionHeader,
          { backgroundColor: theme.colors.background },
        ]}
      >
        <Icon
          source={isReceita ? "arrow-down-circle" : "arrow-up-circle"}
          size={16}
          color={
            isReceita
              ? theme.dark
                ? "#A8E6CF"
                : "#1A7A45"
              : theme.colors.error
          }
        />
        <Text
          variant="labelLarge"
          style={[
            styles.sectionTitle,
            {
              color: isReceita
                ? theme.dark
                  ? "#A8E6CF"
                  : "#1A7A45"
                : theme.colors.error,
            },
          ]}
        >
          {section.title}
        </Text>
      </View>
    );
  }

  // ── Render principal ──────────────────────────────────────────────────
  return (
    // SectionList não permite elemento pai com scroll — usamos View + SectionList diretamente.
    // O formulário fica dentro do ListHeaderComponent para rolar junto com a lista.
    <View
      style={[styles.container, { backgroundColor: theme.colors.background }]}
    >
      <Modal
        transparent
        visible={editing !== null}
        animationType="fade"
        onRequestClose={() => {
          if (!saveLock.current) setEditing(null);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.editOverlay}
        >
          <Surface style={styles.editCard}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.editForm}
            >
              <Text variant="titleLarge" accessibilityRole="header">
                Editar categoria
              </Text>
              <TextInput
                label="Nome da categoria"
                mode="outlined"
                value={editedName}
                onChangeText={setEditedName}
                disabled={isLoading}
              />
              <SegmentedButtons
                value={editedType}
                onValueChange={setEditedType}
                buttons={[
                  { value: "income", label: "Receita", disabled: isLoading },
                  { value: "expense", label: "Despesa", disabled: isLoading },
                ]}
              />
              {editing && (editedType === "income") !== editing.isIncome && (
                <Text variant="bodySmall">
                  A troca de tipo vale para novos lançamentos. Os valores já
                  registrados são preservados.
                </Text>
              )}
              <CategoryIconPicker
                value={editedIcon}
                onChange={setEditedIcon}
                disabled={isLoading}
              />
              <View style={styles.editActions}>
                <Button disabled={isLoading} onPress={() => setEditing(null)}>
                  Cancelar
                </Button>
                <Button
                  mode="contained"
                  disabled={isLoading || !editedName.trim()}
                  loading={isLoading}
                  onPress={updateCategory}
                >
                  Salvar
                </Button>
              </View>
            </ScrollView>
          </Surface>
        </KeyboardAvoidingView>
      </Modal>

      <SectionList
        sections={sections}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        contentContainerStyle={styles.listContent}
        stickySectionHeadersEnabled={true}
        ListHeaderComponent={
          // ── Formulário de criação ──────────────────────────────────
          <View
            style={[
              styles.form,
              {
                backgroundColor: theme.colors.surface,
                borderBottomColor: theme.colors.outline,
              },
            ]}
          >
            <TextInput
              mode="outlined"
              label="Nome da categoria"
              value={name}
              onChangeText={setName}
              style={styles.input}
              outlineStyle={{ borderRadius: 10 }}
            />

            {/* Seletor de tipo: SegmentedButtons com cores semânticas corretas */}
            <Text
              variant="labelMedium"
              style={[
                styles.fieldLabel,
                { color: theme.colors.onSurfaceVariant },
              ]}
            >
              Tipo
            </Text>
            <SegmentedButtons
              value={incomeType}
              onValueChange={(v) => setIncomeType(v as "false" | "true")}
              buttons={[
                {
                  value: "false",
                  label: "Despesa",
                  icon: "arrow-up-circle-outline",
                  // errorContainer é vermelho claro tanto no light quanto no dark — correto para despesa
                  style:
                    incomeType === "false"
                      ? { backgroundColor: theme.colors.errorContainer }
                      : undefined,
                  labelStyle:
                    incomeType === "false"
                      ? { color: theme.colors.onErrorContainer }
                      : undefined,
                },
                {
                  value: "true",
                  label: "Receita",
                  icon: "arrow-down-circle-outline",
                  // surfaceVariant é neutro — funciona bem em ambos os modos
                  style:
                    incomeType === "true"
                      ? { backgroundColor: theme.colors.secondaryContainer }
                      : undefined,
                  labelStyle:
                    incomeType === "true"
                      ? { color: theme.colors.onSecondaryContainer }
                      : undefined,
                },
              ]}
              style={styles.segmented}
            />

            <View style={styles.iconPicker}>
              <CategoryIconPicker
                value={selectedIcon}
                onChange={setSelectedIcon}
                disabled={isLoading}
              />
            </View>

            <Button
              mode="contained"
              onPress={handleAdd}
              loading={isLoading}
              disabled={isLoading}
              contentStyle={{ height: 48 }}
              style={styles.addButton}
            >
              Adicionar categoria
            </Button>
          </View>
        }
        ListEmptyComponent={
          <Text
            style={[styles.emptyText, { color: theme.colors.onSurfaceVariant }]}
          >
            Nenhuma categoria cadastrada.
          </Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  editOverlay: {
    flex: 1,
    justifyContent: "center",
    padding: 20,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  editCard: { borderRadius: 20, maxHeight: "95%" },
  editForm: { gap: 12, padding: 18 },
  editActions: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  listContent: { paddingBottom: 40 },
  form: { padding: 20, borderBottomWidth: 1, marginBottom: 8 },
  input: { marginBottom: 16 },
  fieldLabel: { marginBottom: 8 },
  segmented: { marginBottom: 16 },
  iconPicker: { marginBottom: 16 },
  addButton: { borderRadius: 10 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  sectionTitle: { fontWeight: "700" },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 4,
    alignSelf: "center",
    marginLeft: 8,
  },
  deleteBtn: { justifyContent: "center", alignItems: "center" },
  emptyText: { textAlign: "center", marginTop: 40, fontSize: 14 },
});
