import { useCallback, useRef, useState } from "react";
import { Alert, AppState, ScrollView } from "react-native";
import { Button, List, Switch, Text } from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import {
  getReminderSettings,
  requestReminderPermission,
  saveReminderSetting,
  scheduleReminderTest,
} from "../notifications/reminders";

export function NotificationsScreen() {
  const db = useSQLiteContext();
  const [settings, setSettings] = useState<{
    enabled: boolean;
    permitted: boolean;
  }>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const updateSettings = useCallback(
    async () => setSettings(await getReminderSettings(db)),
    [db],
  );

  useFocusEffect(
    useCallback(() => {
      const load = () => {
        void updateSettings().catch((error) =>
          console.warn("Erro ao carregar notificações", error),
        );
      };
      load();
      const listener = AppState.addEventListener("change", (state) => {
        if (state === "active") load();
      });
      return () => listener.remove();
    }, [updateSettings]),
  );

  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      console.warn("Erro ao configurar notificações", error);
      Alert.alert(
        "Notificações",
        "Não foi possível atualizar os avisos. Tente novamente.",
      );
    } finally {
      try {
        await updateSettings();
      } catch (error) {
        console.warn("Erro ao carregar notificações", error);
      }
      lock.current = false;
      setBusy(false);
    }
  }

  function showPermissionAlert() {
    Alert.alert(
      "Notificações indisponíveis",
      "Permita as notificações do app nos ajustes do celular para receber os avisos.",
    );
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
      <List.Item
        title="Lembretes financeiros"
        description="Faturas e lançamentos fixos"
        left={(props) => <List.Icon {...props} icon="bell-outline" />}
        right={() => (
          <Switch
            accessibilityLabel="Lembretes financeiros"
            value={settings?.enabled ?? false}
            disabled={busy || !settings}
            onValueChange={(enabled) => {
              void run(async () => {
                if (enabled && !(await requestReminderPermission())) {
                  showPermissionAlert();
                  return;
                }
                await saveReminderSetting(db, enabled);
              });
            }}
          />
        )}
      />
      {settings?.enabled && !settings.permitted && (
        <Text>Os avisos estão bloqueados nos ajustes do celular.</Text>
      )}
      <Text>
        Os avisos são agendados para as 9h, no horário de Brasília, com até 90
        dias de antecedência. A programação é renovada ao abrir o app.
      </Text>
      <Button
        mode="outlined"
        icon="bell-ring-outline"
        disabled={busy || !settings}
        onPress={() => {
          void run(async () => {
            if (await scheduleReminderTest()) {
              Alert.alert(
                "Teste agendado",
                "Minimize o app para conferir a notificação em cerca de 10 segundos.",
              );
            } else {
              showPermissionAlert();
            }
          });
        }}
      >
        Enviar teste em 10 segundos
      </Button>
    </ScrollView>
  );
}
