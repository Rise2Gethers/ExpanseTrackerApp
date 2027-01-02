import { StyleSheet, View } from "react-native";
import { Icon, Surface, Text, TouchableRipple } from "react-native-paper";
import { radius, useAppTheme } from "../theme";

export type Tone = "neutral" | "income";

export function IconTile({
  icon,
  tone = "neutral",
  background,
  color,
}: {
  icon: string;
  tone?: Tone;
  background?: string;
  color?: string;
}) {
  const { colors } = useAppTheme();
  const income = tone === "income";
  return (
    <View
      style={[
        styles.tile,
        {
          backgroundColor:
            background ??
            (income ? colors.incomeContainer : colors.primaryContainer),
        },
      ]}
    >
      <Icon
        source={icon}
        size={22}
        color={color ?? (income ? colors.income : colors.primary)}
      />
    </View>
  );
}

export function Tag({ label }: { label: string }) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.tag, { backgroundColor: colors.primaryContainer }]}>
      <Text
        variant="labelMedium"
        numberOfLines={1}
        style={{ color: colors.onPrimaryContainer }}
      >
        {label}
      </Text>
    </View>
  );
}

export type CardAction = {
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
};

// Cartão compacto: ícone, textos e valor em uma linha, ações lado a lado.
export function ItemCard({
  icon,
  tone = "neutral",
  title,
  details,
  amount,
  actions,
  faded = false,
}: {
  icon: string;
  tone?: Tone;
  title: string;
  details: string[];
  amount?: string;
  actions: CardAction[];
  faded?: boolean;
}) {
  const { colors } = useAppTheme();
  return (
    <Surface
      elevation={0}
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.outlineVariant,
        },
      ]}
    >
      <View style={[styles.row, faded && styles.faded]}>
        <IconTile icon={icon} tone={tone} />
        <View style={styles.texts}>
          <Text variant="titleMedium" numberOfLines={2}>
            {title}
          </Text>
          {details.map((detail) => (
            <Text
              key={detail}
              variant="bodySmall"
              style={{ color: colors.onSurfaceVariant }}
            >
              {detail}
            </Text>
          ))}
        </View>
        {amount !== undefined && (
          <Text
            variant="titleMedium"
            style={[
              styles.amount,
              { color: tone === "income" ? colors.income : colors.onSurface },
            ]}
          >
            {amount}
          </Text>
        )}
      </View>
      <View style={[styles.actions, { borderTopColor: colors.outlineVariant }]}>
        {actions.map((action, index) => (
          <TouchableRipple
            key={action.label}
            accessibilityRole="button"
            accessibilityLabel={`${action.label} ${title}`}
            accessibilityState={{ disabled: !!action.disabled }}
            disabled={action.disabled}
            onPress={action.onPress}
            style={[
              styles.action,
              index > 0 && {
                borderLeftWidth: 1,
                borderLeftColor: colors.outlineVariant,
              },
            ]}
          >
            <Text
              variant="labelLarge"
              numberOfLines={1}
              style={{
                color: action.disabled
                  ? colors.onSurfaceDisabled
                  : action.danger
                    ? colors.error
                    : colors.primary,
              }}
            >
              {action.label}
            </Text>
          </TouchableRipple>
        ))}
      </View>
    </Surface>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: 40,
    height: 40,
    borderRadius: radius.medium,
    alignItems: "center",
    justifyContent: "center",
  },
  tag: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    flexShrink: 1,
    borderRadius: radius.small,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  card: { borderRadius: radius.large, borderWidth: 1, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  faded: { opacity: 0.65 },
  texts: { flex: 1, gap: 1 },
  amount: { fontVariant: ["tabular-nums"] },
  actions: { flexDirection: "row", borderTopWidth: 1 },
  action: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
});
