import { refreshReminders } from "../notifications/reminders";
import { resetPlanningSql } from "../database/planning";
import appConfig from "../../app.json";
import React, { useRef, useState } from "react";
import { View, StyleSheet, ScrollView, Alert, Image } from "react-native";
import {
  Text,
  Avatar,
  List,
  Switch,
  Button,
  Divider,
  useTheme,
  Dialog,
  Portal,
  TextInput,
} from "react-native-paper";
import { useSQLiteContext } from "expo-sqlite";
import { Header } from "../components";
import { usePreferences } from "../contexts/PreferencesContext";
import Rise2GetherLogo from "../utils/logo.png";

interface SettingsScreenProps {
  navigation: any;
}

export function SettingsScreen({ navigation }: SettingsScreenProps) {
  const theme = useTheme();
  const { isThemeDark, toggleTheme } = usePreferences();

  const database = useSQLiteContext();
  const [showWipeDialog, setShowWipeDialog] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [wiping, setWiping] = useState(false);
  const wipeLock = useRef(false);
  const confirmationPhrase = "Apagar todos os dados";

  async function handleWipeData() {
    if (confirmation !== confirmationPhrase || wipeLock.current) return;
    wipeLock.current = true;
    setWiping(true);
    try {
      await database.withExclusiveTransactionAsync(async (transaction) => {
        await transaction.execAsync(`
          ${resetPlanningSql}
          DELETE FROM entries;
          DELETE FROM categories;
          DELETE FROM wallets;
          INSERT INTO wallets (id, value) VALUES (1, 0);
        `);
      });
      refreshReminders(database);
      setShowWipeDialog(false);
      Alert.alert("Dados apagados", "O saldo foi zerado.");
    } catch (error) {
      console.error("Erro ao apagar dados:", error);
      Alert.alert("Erro", "Não foi possível apagar os dados.");
    } finally {
      wipeLock.current = false;
      setWiping(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Header
        title="Ajustes"
        showBackButton={true}
        onBackPress={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.profileSection}>
          <Avatar.Text
            size={80}
            label="DA"
            style={{ backgroundColor: theme.colors.primary }}
          />
          <Text
            variant="titleLarge"
            style={[styles.name, { color: theme.colors.onBackground }]}
          >
            Dev Account
          </Text>
          <Text variant="bodyMedium" style={{ color: theme.colors.secondary }}>
            Rise2Gethers - CTO
          </Text>

          {/* Logo da empresa — discreta, abaixo do cargo */}
          <Image
            source={Rise2GetherLogo}
            style={styles.companyLogo}
            resizeMode="contain"
          />
        </View>

        <Divider style={styles.divider} />

        <List.Section>
          <List.Subheader>Preferências</List.Subheader>

          <List.Item
            title="Tema Escuro"
            description="Alternar entre Light e Dark mode"
            left={(props) => <List.Icon {...props} icon="theme-light-dark" />}
            right={() => (
              <Switch value={isThemeDark} onValueChange={toggleTheme} />
            )}
          />

          <List.Item
            title="Notificações"
            description="Lembretes de lançamentos e faturas"
            left={(props) => <List.Icon {...props} icon="bell-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => navigation.navigate("Notifications")}
          />

          <List.Item
            title="Saldo inicial"
            description="Defina o saldo antes dos primeiros lançamentos"
            left={(props) => <List.Icon {...props} icon="wallet-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => navigation.navigate("OpeningBalance")}
          />
          <List.Item
            title="Categorias"
            description="Gerenciar categorias de gastos"
            left={(props) => <List.Icon {...props} icon="shape-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => navigation.navigate("ManageCategories")}
          />
        </List.Section>

        <Divider style={styles.divider} />

        <List.Section>
          <List.Subheader style={{ color: theme.colors.error }}>
            Zona de Perigo
          </List.Subheader>

          <Button
            mode="outlined"
            textColor={theme.colors.error}
            style={{ borderColor: theme.colors.error, marginHorizontal: 16 }}
            icon="delete-outline"
            onPress={() => {
              setConfirmation("");
              setShowWipeDialog(true);
            }}
          >
            Apagar Todos os Dados
          </Button>

          <Text style={styles.versionText}>
            Versão {appConfig.expo.version}
          </Text>
        </List.Section>
      </ScrollView>
      <Portal>
        <Dialog
          visible={showWipeDialog}
          dismissable={!wiping}
          onDismiss={() => setShowWipeDialog(false)}
        >
          <Dialog.Title>Apagar todos os dados</Dialog.Title>
          <Dialog.Content>
            <Text>
              Isso apagará os lançamentos e as categorias deste dispositivo e
              zerará o saldo. A ação é irreversível.
            </Text>
            <TextInput
              label="Digite Apagar todos os dados"
              mode="outlined"
              value={confirmation}
              onChangeText={setConfirmation}
              autoCapitalize="none"
              autoCorrect={false}
              disabled={wiping}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button disabled={wiping} onPress={() => setShowWipeDialog(false)}>
              Cancelar
            </Button>
            <Button
              textColor={theme.colors.error}
              disabled={wiping || confirmation !== confirmationPhrase}
              loading={wiping}
              onPress={handleWipeData}
            >
              Apagar
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: 40,
  },
  profileSection: {
    alignItems: "center",
    paddingVertical: 30,
  },
  name: {
    fontWeight: "bold",
    marginTop: 10,
  },
  divider: {
    marginVertical: 10,
  },
  // Logo pequena e com opacidade reduzida para não competir com o perfil.
  // resizeMode="contain" garante que a proporção original é preservada
  // independente do tamanho do container.
  companyLogo: {
    width: 48,
    height: 48,
    marginTop: 16,
    opacity: 0.75,
  },
  versionText: {
    textAlign: "center",
    marginTop: 20,
    color: "#aaa",
    fontSize: 12,
  },
});
