import { Appbar } from "react-native-paper";
import { useAppTheme } from "../theme";

interface HeaderProps {
  title: string;
  showBackButton?: boolean;
  onBackPress?: () => void;
  rightActionIcon?: string;
  rightActionLabel?: string;
  onRightActionPress?: () => void;
}

export const Header = ({
  title,
  showBackButton = false,
  onBackPress,
  rightActionIcon,
  rightActionLabel,
  onRightActionPress,
}: HeaderProps) => {
  const { colors } = useAppTheme();
  return (
    <Appbar.Header style={{ backgroundColor: colors.background }}>
      {showBackButton && (
        <Appbar.BackAction accessibilityLabel="Voltar" onPress={onBackPress} />
      )}
      <Appbar.Content title={title} />
      {rightActionIcon && (
        <Appbar.Action
          icon={rightActionIcon}
          accessibilityLabel={rightActionLabel}
          onPress={onRightActionPress}
        />
      )}
    </Appbar.Header>
  );
};
