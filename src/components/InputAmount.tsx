import React from "react";
import { View, StyleSheet } from "react-native";
import CurrencyInput from "react-native-currency-input";
import { fonts, radius, useAppTheme } from "../theme";

interface InputAmountProps {
  value: number | null;
  onChangeValue: (value: number) => void;
}

export const InputAmount = ({ value, onChangeValue }: InputAmountProps) => {
  const theme = useAppTheme();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.outlineVariant,
        },
      ]}
    >
      <CurrencyInput
        value={value === 0 ? null : value}
        onChangeValue={(nextValue) => onChangeValue(nextValue ?? 0)}
        minValue={0}
        prefix="R$ "
        delimiter="."
        separator=","
        precision={2}
        placeholder="R$ 0,00"
        placeholderTextColor={theme.colors.onSurfaceDisabled}
        style={[styles.amountText, { color: theme.colors.primary }]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 20,
    borderRadius: radius.large,
    borderWidth: 1,
    marginBottom: 16,
  },
  amountText: {
    fontSize: 42,
    fontFamily: fonts.bold,
    textAlign: "center",
  },
});
