import { useState } from "react";
import { View } from "react-native";
import { Button, Icon, Surface, Text, useTheme } from "react-native-paper";
import type { NfceItem } from "../utils/nfce";

export function formatReais(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function ReceiptItems({ items }: { items: NfceItem[] }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {items.map((item, index) => (
        <View
          key={`${index}-${item.name}`}
          style={{ flexDirection: "row", gap: 12 }}
        >
          <Text variant="bodyMedium" style={{ flex: 1 }}>
            {item.name}
            {item.quantity > 0 && item.quantity !== 1 ? (
              <Text style={{ color: colors.onSurfaceVariant }}>
                {"  "}
                {item.quantity.toLocaleString("pt-BR")} {item.unit}
              </Text>
            ) : null}
          </Text>
          <Text variant="bodyMedium">{formatReais(item.cents)}</Text>
        </View>
      ))}
    </View>
  );
}

// Resumo da nota fiscal lida, mostrado no topo dos formulários.
export function ReceiptBanner({
  store,
  paymentLabel,
  items,
  switchLabel,
  onSwitch,
}: {
  store: string;
  paymentLabel: string;
  items: NfceItem[];
  switchLabel: string;
  onSwitch: () => void;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const loaded = items.length > 0 || !!store;
  return (
    <Surface
      elevation={1}
      style={{ borderRadius: 16, padding: 12, gap: 8, marginTop: 12 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Icon source="receipt-text-outline" size={22} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text variant="titleSmall">
            {loaded ? "Dados da nota fiscal" : "Nota fiscal sem os dados"}
          </Text>
          <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
            {loaded
              ? [
                  store,
                  paymentLabel,
                  items.length
                    ? `${items.length} ${items.length === 1 ? "item" : "itens"}`
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")
              : "Preencha o valor e a descrição. A nota fica vinculada ao lançamento."}
          </Text>
        </View>
      </View>
      <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
        Confira e altere o que precisar antes de salvar.
      </Text>
      {open && <ReceiptItems items={items} />}
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {items.length > 0 && (
          <Button
            compact
            icon={open ? "chevron-up" : "chevron-down"}
            onPress={() => setOpen((value) => !value)}
          >
            {open ? "Esconder itens" : "Ver itens"}
          </Button>
        )}
        <Button compact icon="swap-horizontal" onPress={onSwitch}>
          {switchLabel}
        </Button>
      </View>
    </Surface>
  );
}
