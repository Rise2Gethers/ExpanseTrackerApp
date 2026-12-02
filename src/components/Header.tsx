import React from "react";
import { Appbar, useTheme } from "react-native-paper";
import { StyleSheet, View } from "react-native";

interface HeaderProps {
  title: string;
  showBackButton?: boolean;
  onBackPress?: () => void;
  leftActionIcon?: string;
  leftActionLabel?: string;
  onLeftActionPress?: () => void;
  backgroundColor?: string;
  rightActionIcon?: string;
  onRightActionPress?: () => void;
}

export const Header = ({
  title,
  showBackButton = false,
  onBackPress,
  leftActionIcon,
  leftActionLabel,
  onLeftActionPress,
  backgroundColor,
  rightActionIcon,
  onRightActionPress,
}: HeaderProps) => {
  const theme = useTheme();
  return (
    <Appbar.Header
      style={{ backgroundColor: backgroundColor ?? theme.colors.surface }}
      elevated
    >
      {showBackButton ? (
        <Appbar.BackAction onPress={onBackPress} />
      ) : leftActionIcon ? (
        <Appbar.Action
          icon={leftActionIcon}
          accessibilityLabel={leftActionLabel}
          onPress={onLeftActionPress}
        />
      ) : (
        <View style={{ width: 48 }} />
      )}

      <Appbar.Content title={title} titleStyle={styles.title} />

      {rightActionIcon ? (
        <Appbar.Action icon={rightActionIcon} onPress={onRightActionPress} />
      ) : (
        <View style={{ width: 48 }} />
      )}
    </Appbar.Header>
  );
};

const styles = StyleSheet.create({
  title: {
    fontWeight: "bold",
    fontSize: 18,
    alignSelf: "center",
  },
});
