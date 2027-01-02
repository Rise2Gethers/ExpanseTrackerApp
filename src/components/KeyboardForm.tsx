import { useContext, type ComponentProps } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { HeaderHeightContext } from "@react-navigation/elements";
import { Portal, Surface, Text } from "react-native-paper";

export function KeyboardFormScroll(props: ComponentProps<typeof ScrollView>) {
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === "android" ? "height" : undefined}
      keyboardVerticalOffset={headerHeight}
    >
      <ScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        {...props}
      />
    </KeyboardAvoidingView>
  );
}

export function FormDialog({
  visible,
  dismissable,
  onDismiss,
  title,
  children,
}: {
  visible: boolean;
  dismissable: boolean;
  onDismiss: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!visible) return null;
  const close = () => {
    if (dismissable) onDismiss();
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <Portal.Host>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.overlay}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            accessible={false}
            onPress={close}
          />
          <Surface accessibilityViewIsModal style={styles.dialog}>
            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={styles.content}
            >
              <Text variant="headlineSmall" accessibilityRole="header">
                {title}
              </Text>
              {children}
            </ScrollView>
          </Surface>
        </KeyboardAvoidingView>
      </Portal.Host>
    </Modal>
  );
}

export function FormDialogActions({ children }: { children: React.ReactNode }) {
  return <View style={styles.actions}>{children}</View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  overlay: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 16,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  dialog: { borderRadius: 16, flexShrink: 1 },
  content: { padding: 20, gap: 12 },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: 4,
  },
});
