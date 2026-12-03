import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { readAsStringAsync } from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import {
  BackupValidationError,
  createBackup,
  exportTransactionsCsv,
  readBackup,
  restoreBackup,
} from "../database/backup";
import { refreshReminders } from "../notifications/reminders";
import { resetPlanningSql } from "../database/planning";
import appConfig from "../../app.json";
import React, { useRef, useState } from "react";
import { View, StyleSheet, ScrollView, Alert, Image, Platform } from "react-native";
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

  const [dataAction, setDataAction] = useState(false);
  const dataLock = useRef(false);
  const [backup, setBackup] = useState<Awaited<ReturnType<typeof readBackup>> | null>(null);
  const supportsFiles = Platform.OS === "android" || Platform.OS === "ios";

  async function handleDataAction(action: () => Promise<void>, failureMessage: string) {
    if (dataLock.current || wipeLock.current) return;
    dataLock.current = true;
    setDataAction(true);
    try {
      await action();
    } catch (error) {
      console.warn("Erro ao gerenciar arquivos dos dados", error);
      Alert.alert(
        "Não foi possível concluir",
        error instanceof BackupValidationError ? error.message : failureMessage,
      );
    } finally {
      dataLock.current = false;
      setDataAction(false);
    }
  }

  function shareData(kind: "json" | "csv") {
    void handleDataAction(async () => {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert("Compartilhamento indisponível", "O dispositivo não oferece um destino para o arquivo.");
        return;
      }
      const contents = kind === "json"
        ? JSON.stringify(await createBackup(database))
        : await exportTransactionsCsv(database);
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const type = kind === "json" ? "backup" : "historico";
      const file = new File(Paths.cache, `expanse-${type}-${timestamp}.${kind}`);
      file.create();
      await file.write(contents);
      await Sharing.shareAsync(file.uri, {
        mimeType: kind === "json" ? "application/json" : "text/csv",
        UTI: kind === "json" ? "public.json" : "public.comma-separated-values-text",
        dialogTitle: kind === "json" ? "Salvar backup" : "Exportar histórico",
      });
    }, "Não foi possível exportar o arquivo.");
  }

  function chooseBackup() {
    void handleDataAction(async () => {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (result.canceled) return;
      const uri = result.assets[0].uri;
      try {
        let contents: string;
        try {
          contents = await new File(uri).text();
        } catch {
          contents = "";
        }
        if (!contents.trim()) contents = await readAsStringAsync(uri);
        setBackup(await readBackup(database, contents));
      } finally {
        try {
          new File(uri).delete();
        } catch (error) {
          console.warn("Erro ao remover a cópia temporária do backup", error);
        }
      }
    }, "Não foi possível abrir o backup. Salve o arquivo no aparelho e selecione-o pelo app Arquivos.");
  }

  function confirmRestore() {
    if (!backup) return;
    void handleDataAction(async () => {
      await restoreBackup(database, backup);
      setBackup(null);
      refreshReminders(database);
      Alert.alert("Backup restaurado", "Os dados do arquivo estão disponíveis neste aparelho.");
    }, "O backup não pôde ser restaurado. Os dados atuais foram preservados.");
  }

  async function handleWipeData() {
    if (confirmation !== confirmationPhrase || wipeLock.current || dataLock.current) return;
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

        {supportsFiles && (
          <>
            <List.Section>
              <List.Subheader>Seus dados</List.Subheader>
              <List.Item
                title="Salvar backup"
                description="Crie uma cópia dos lançamentos, cartões e fixos"
                left={(props) => <List.Icon {...props} icon="database-export-outline" />}
                disabled={dataAction}
                onPress={() => shareData("json")}
              />
              <List.Item
                title="Restaurar backup"
                description="Recupere os dados de um arquivo JSON do app"
                left={(props) => <List.Icon {...props} icon="database-import-outline" />}
                disabled={dataAction}
                onPress={chooseBackup}
              />
              <List.Item
                title="Exportar histórico em CSV"
                description="Abra os lançamentos registrados em uma planilha"
                left={(props) => <List.Icon {...props} icon="file-delimited-outline" />}
                disabled={dataAction}
                onPress={() => shareData("csv")}
              />
            </List.Section>
            <Divider style={styles.divider} />
          </>
        )}

        <List.Section>
          <List.Subheader style={{ color: theme.colors.error }}>
            Zona de Perigo
          </List.Subheader>

          <Button
            mode="outlined"
            textColor={theme.colors.error}
            style={{ borderColor: theme.colors.error, marginHorizontal: 16 }}
            icon="delete-outline"
            disabled={dataAction}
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
          visible={backup !== null}
          dismissable={!dataAction}
          onDismiss={() => setBackup(null)}
        >
          <Dialog.Title>Restaurar backup</Dialog.Title>
          <Dialog.Content>
            {backup && (
              <>
                <Text>
                  Backup de {new Date(backup.createdAt).toLocaleString("pt-BR")}
                </Text>
                <Text style={{ marginVertical: 12 }}>
                  {backup.tables.entries.length} lançamentos · {backup.tables.credit_cards.length} cartões · {backup.tables.fixed_plans.length} fixos
                </Text>
              </>
            )}
            <Text>Ao restaurar, os dados atuais deste aparelho serão substituídos pelos dados do arquivo.</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button disabled={dataAction} onPress={() => setBackup(null)}>Cancelar</Button>
            <Button disabled={dataAction} loading={dataAction} onPress={confirmRestore}>Restaurar</Button>
          </Dialog.Actions>
        </Dialog>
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
