import { StyleSheet, View } from "react-native";
import { Text, TouchableRipple } from "react-native-paper";
import { radius, useAppTheme } from "../theme";
import { formatCurrency } from "../utils/transactionDates";
import { IconTile, Tag } from "./ItemCard";

interface TransactionItemProps {
  title: string;
  tag?: string;
  details?: string;
  amount: number;
  type: "income" | "outcome" | "transfer";
  categoryIcon?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  selected?: boolean;
  /** Posição no grupo: define os cantos arredondados e a linha divisória. */
  first?: boolean;
  last?: boolean;
}

const typeLabels = {
  income: "Receita",
  outcome: "Despesa",
  transfer: "Transferência",
};

export const TransactionItem = ({
  title,
  tag,
  details,
  amount,
  type,
  categoryIcon = "cash",
  onPress,
  onLongPress,
  selected,
  first = true,
  last = true,
}: TransactionItemProps) => {
  const { colors } = useAppTheme();
  const value = formatCurrency(amount);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: selected ? colors.primaryContainer : colors.surface,
          borderColor: colors.outlineVariant,
        },
        first && styles.first,
        last && styles.last,
      ]}
    >
      <TouchableRipple
        onPress={onPress}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityLabel={[typeLabels[type], title, tag, details, value]
          .filter(Boolean)
          .join(", ")}
        accessibilityState={selected === undefined ? undefined : { selected }}
      >
        <View style={styles.row}>
          <IconTile
            icon={selected ? "check-circle" : categoryIcon}
            tone={type === "income" ? "income" : "neutral"}
          />
          <View style={styles.texts}>
            <Text variant="titleSmall" numberOfLines={1}>
              {title}
            </Text>
            {(!!tag || !!details) && (
              <View style={styles.meta}>
                {!!tag && <Tag label={tag} />}
                {!!details && (
                  <Text
                    variant="bodySmall"
                    numberOfLines={1}
                    style={[styles.details, { color: colors.onSurfaceVariant }]}
                  >
                    {details}
                  </Text>
                )}
              </View>
            )}
          </View>
          <Text
            variant="titleSmall"
            style={[
              styles.amount,
              {
                color:
                  type === "income"
                    ? colors.income
                    : type === "transfer"
                      ? colors.onSurfaceVariant
                      : colors.onSurface,
              },
            ]}
          >
            {type === "income" ? `+ ${value}` : value}
          </Text>
        </View>
      </TouchableRipple>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    overflow: "hidden",
  },
  first: {
    borderTopWidth: 1,
    borderTopLeftRadius: radius.large,
    borderTopRightRadius: radius.large,
  },
  last: {
    borderBottomLeftRadius: radius.large,
    borderBottomRightRadius: radius.large,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  texts: { flex: 1, gap: 3 },
  meta: { flexDirection: "row", alignItems: "center", gap: 6 },
  details: { flexShrink: 1 },
  amount: { fontVariant: ["tabular-nums"] },
});
