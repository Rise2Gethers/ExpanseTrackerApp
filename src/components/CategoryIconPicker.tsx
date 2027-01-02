import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Icon, Text, useTheme } from "react-native-paper";

export const DEFAULT_CATEGORY_ICON = "dots-horizontal";

const CATEGORY_ICONS = [
  { name: "silverware-fork-knife", label: "Alimentação" },
  { name: "bus", label: "Transporte" },
  { name: "cart-outline", label: "Mercado" },
  { name: "food-croissant", label: "Padaria" },
  { name: "shopping", label: "Compras" },
  { name: "tshirt-crew-outline", label: "Roupas" },
  { name: "party-popper", label: "Lazer" },
  { name: "file-document-outline", label: "Contas" },
  { name: "hospital-box-outline", label: "Saúde" },
  { name: "pill", label: "Farmácia" },
  { name: "cash", label: "Dinheiro" },
  { name: "laptop", label: "Trabalho" },
  { name: "home-outline", label: "Casa" },
  { name: "sofa-outline", label: "Móveis" },
  { name: "flash-outline", label: "Energia" },
  { name: "wifi", label: "Internet" },
  { name: "television-play", label: "Streaming" },
  { name: "school-outline", label: "Educação" },
  { name: "dumbbell", label: "Academia" },
  { name: "airplane", label: "Viagem" },
  { name: "gift-outline", label: "Presente" },
  { name: "heart-outline", label: "Bem-estar" },
  { name: "coffee-outline", label: "Café" },
  { name: "music-note", label: "Música" },
  { name: "paw", label: "Pet" },
  { name: "fuel", label: "Combustível" },
  { name: "dots-horizontal", label: "Genérico" },
  { name: "plus-circle-outline", label: "Novo" },
];

type CategoryIconPickerProps = {
  value: string;
  onChange: (icon: string) => void;
  disabled?: boolean;
};

export function CategoryIconPicker({
  value,
  onChange,
  disabled,
}: CategoryIconPickerProps) {
  const { colors } = useTheme();

  return (
    <View style={styles.field}>
      <Text variant="labelMedium">Ícone da categoria</Text>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.options}
      >
        {CATEGORY_ICONS.map(({ name, label }) => {
          const selected = name === value;
          const color = selected
            ? colors.onPrimaryContainer
            : colors.onSurfaceVariant;

          return (
            <Pressable
              key={name}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ selected, disabled }}
              disabled={disabled}
              onPress={() => onChange(name)}
              style={[
                styles.option,
                {
                  backgroundColor: selected
                    ? colors.primaryContainer
                    : colors.elevation.level2,
                  borderColor: selected
                    ? colors.primary
                    : colors.outlineVariant,
                },
              ]}
            >
              <Icon source={name} size={22} color={color} />
              <Text variant="labelSmall" style={{ color, textAlign: "center" }}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  options: { gap: 8, paddingBottom: 4 },
  option: {
    minWidth: 72,
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
  },
});
