import { useCallback, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { Button, Chip, Surface, Text, TextInput } from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import { refreshReminders } from "../notifications/reminders";
import { useFocusEffect } from "@react-navigation/native";

export type CategoryOption = { id: number; name: string; is_income: number };

export function usePlanningScreen(refresh: () => Promise<void>) {
  const db = useSQLiteContext();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  useFocusEffect(
    useCallback(() => {
      void refresh().catch((error) => {
        console.error(error);
        Alert.alert("Erro", "Não foi possível carregar os dados.");
      });
    }, [refresh]),
  );

  async function submit(write: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await write();
      refreshReminders(db);
      await refresh();
    } catch (error) {
      console.error(error);
      Alert.alert(
        "Não foi possível concluir",
        error instanceof Error ? error.message : "Tente novamente.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, submit };
}

export function parseCents(value: string) {
  const text = value.trim();
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(text)) return 0;
  const cents = Math.round(Number(text.replace(",", ".")) * 100);
  return Number.isSafeInteger(cents) ? cents : 0;
}

export function MoneyField({
  label = "Valor (R$)",
  value,
  onChangeText,
}: {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
}) {
  return (
    <TextInput
      mode="outlined"
      label={label}
      value={value}
      onChangeText={onChangeText}
      keyboardType="decimal-pad"
      placeholder="0,00"
    />
  );
}

export function CategoryChoices({
  categories,
  selected,
  onChange,
  allowEmpty = false,
}: {
  categories: CategoryOption[];
  selected: number | null;
  onChange: (value: number | null) => void;
  allowEmpty?: boolean;
}) {
  return (
    <View style={styles.group}>
      <Text variant="labelLarge">Categoria</Text>
      <View style={styles.chips}>
        {allowEmpty && (
          <Chip selected={selected === null} onPress={() => onChange(null)}>
            Sem categoria
          </Chip>
        )}
        {categories.map((category) => (
          <Chip
            key={category.id}
            selected={selected === category.id}
            onPress={() => onChange(category.id)}
          >
            {category.name}
          </Chip>
        ))}
      </View>
      {!categories.length && !allowEmpty && (
        <Text>Crie uma categoria em Ferramentas → Gerenciar categorias.</Text>
      )}
    </View>
  );
}

export function PlanningCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Surface style={styles.card}>
      <Text variant="titleMedium">{title}</Text>
      {children}
    </Surface>
  );
}

export function FormActions({
  onCancel,
  onSave,
  busy,
  label = "Salvar",
}: {
  onCancel: () => void;
  onSave: () => void;
  busy: boolean;
  label?: string;
}) {
  return (
    <View style={styles.chips}>
      <Button onPress={onCancel} disabled={busy}>
        Cancelar
      </Button>
      <Button mode="contained" onPress={onSave} disabled={busy} loading={busy}>
        {label}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, padding: 16, gap: 12 },
  group: { gap: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
