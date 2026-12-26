import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import {
  Button,
  Icon,
  PaperProvider,
  Surface,
  Text,
  useTheme,
} from "react-native-paper";
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
} from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import {
  AppState,
  Easing,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from "@react-navigation/native-stack";
import { SQLiteProvider, useSQLiteContext } from "expo-sqlite";

import { lightTheme, darkTheme } from "./src/theme";
import { FinancialPlanScreen } from "./src/screens/FinancialPlanScreen";
import { ImportCsvScreen } from "./src/screens/ImportCsvScreen";
import { ImportStatementScreen } from "./src/screens/ImportStatementScreen";
import { AccountsScreen } from "./src/screens/AccountsScreen";
import { InsightsScreen } from "./src/screens/InsightsScreen";
import { ScanReceiptScreen } from "./src/screens/ScanReceiptScreen";
import type { ReceiptDraft } from "./src/database/receipts";
import { FixedPlansScreen } from "./src/screens/FixedPlansScreen";
import { CreditCardsScreen } from "./src/screens/CreditCardsScreen";
import { CardInvoiceScreen } from "./src/screens/CardInvoiceScreen";
import { NewCardPurchaseScreen } from "./src/screens/NewCardPurchaseScreen";
import { CardPurchasesScreen } from "./src/screens/CardPurchasesScreen";
import { NotificationsScreen } from "./src/screens/NotificationsScreen";
import { refreshReminders } from "./src/notifications/reminders";
import { OpeningBalanceScreen } from "./src/screens/OpeningBalanceScreen";
import { ToolsScreen } from "./src/screens/ToolsScreen";
import { TransactionDetailsScreen } from "./src/screens/TransactionDetailsScreen";
import { HistoryScreen } from "./src/screens/HistoryScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { NewEntryScreen } from "./src/screens/NewEntryScreen";
import ManageCategoriesScreen from "./src/screens/ManageCategoriesScreen";
import {
  PreferencesProvider,
  usePreferences,
} from "./src/contexts/PreferencesContext";
import { initializeDatabase } from "./src/database/initializeDatabase";

const Stack = createNativeStackNavigator<RootStackParams>();

export type RootStackParams = {
  MainTabs: undefined;
  Settings: undefined;
  Accounts: undefined;
  ImportCsv: undefined;
  ImportStatement: undefined;
  Notifications: undefined;
  Tools: undefined;
  FinancialPlan: undefined;
  OpeningBalance: { accountId: number; accountName: string } | undefined;
  FixedPlans: undefined;
  CreditCards: undefined;
  ManageCards: undefined;
  CardPurchases: { id: number; purchaseId: number };
  NewCardPurchase: { id?: number; receipt?: ReceiptDraft } | undefined;
  ScanReceipt: undefined;
  Insights: undefined;
  TransactionDetails: { id: number };
  EntryTypePicker: undefined;
  NewEntryScreen: { type: "income" | "expense"; receipt?: ReceiptDraft };
  ManageCategories: undefined;
};

export type MainTabParams = {
  History: undefined;
  Dashboard: undefined;
};

const Tabs = createBottomTabNavigator<MainTabParams>();

function EntryTypePicker({
  navigation,
}: NativeStackScreenProps<RootStackParams, "EntryTypePicker">) {
  const theme = useTheme();
  const { bottom } = useSafeAreaInsets();

  return (
    <View style={[styles.pickerOverlay, { paddingBottom: bottom + 68 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Fechar opções de lançamento"
        onPress={() => navigation.goBack()}
        style={StyleSheet.absoluteFill}
      />
      <Surface style={styles.picker}>
        <Button
          mode="contained"
          icon="arrow-down"
          buttonColor="#17663D"
          textColor="#FFFFFF"
          onPress={() =>
            navigation.replace("NewEntryScreen", { type: "income" })
          }
        >
          Receita
        </Button>
        <Button
          mode="contained"
          icon="arrow-up"
          buttonColor={theme.colors.errorContainer}
          textColor={theme.colors.onErrorContainer}
          onPress={() =>
            navigation.replace("NewEntryScreen", { type: "expense" })
          }
        >
          Despesa
        </Button>
        <Button
          mode="contained-tonal"
          icon="credit-card-outline"
          onPress={() => navigation.replace("NewCardPurchase")}
        >
          Compra no cartão
        </Button>
        <Button
          mode="contained-tonal"
          icon="qrcode-scan"
          onPress={() => navigation.replace("ScanReceipt")}
        >
          Escanear nota fiscal
        </Button>
      </Surface>
    </View>
  );
}

const styles = StyleSheet.create({
  launchBar: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  moduleShortcut: {
    flex: 1,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  launchButton: {
    width: 56,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  pickerOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.18)",
  },
  picker: {
    padding: 8,
    gap: 8,
    borderRadius: 18,
  },
});

function ModuleShortcut({
  icon,
  title,
  onPress,
}: {
  icon: string;
  title: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={styles.moduleShortcut}
    >
      <Icon source={icon} color={colors.primary} size={24} />
      <Text variant="labelSmall" style={{ color: colors.onSurface }}>
        {title}
      </Text>
    </Pressable>
  );
}

function MainTabs({
  navigation,
}: NativeStackScreenProps<RootStackParams, "MainTabs">) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();

  return (
    <Tabs.Navigator
      initialRouteName="Dashboard"
      backBehavior="initialRoute"
      tabBar={({ state }) => (
        <View
          style={[
            styles.launchBar,
            {
              paddingBottom: bottom + 8,
              backgroundColor: theme.colors.surface,
              borderTopColor: theme.colors.outlineVariant,
            },
          ]}
        >
          {state.routes[state.index].name === "Dashboard" && (
            <ModuleShortcut
              icon="credit-card-outline"
              title="Cartões"
              onPress={() => navigation.navigate("CreditCards")}
            />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Novo lançamento"
            onPress={() => navigation.navigate("EntryTypePicker")}
            style={({ pressed }) => [
              styles.launchButton,
              {
                backgroundColor: theme.colors.primary,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Icon source="plus" color={theme.colors.onPrimary} size={28} />
          </Pressable>
          {state.routes[state.index].name === "Dashboard" && (
            <ModuleShortcut
              icon="calendar-sync-outline"
              title="Fixos"
              onPress={() => navigation.navigate("FixedPlans")}
            />
          )}
        </View>
      )}
      screenOptions={{
        headerShown: false,
        animation: "shift",
        transitionSpec: {
          animation: "timing",
          config: { duration: 300, easing: Easing.inOut(Easing.cubic) },
        },
        sceneStyleInterpolator: ({ current }) => ({
          sceneStyle: {
            transform: [
              {
                translateX: current.progress.interpolate({
                  inputRange: [-1, 0, 1],
                  outputRange: [-width, 0, width],
                }),
              },
            ],
          },
        }),
      }}
    >
      <Tabs.Screen
        name="History"
        component={HistoryScreen}
        options={{ lazy: false }}
      />
      <Tabs.Screen name="Dashboard" component={HomeScreen} />
    </Tabs.Navigator>
  );
}

function AppContent() {
  const db = useSQLiteContext();
  useEffect(() => {
    refreshReminders(db);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshReminders(db);
    });
    return () => subscription.remove();
  }, [db]);
  const { isThemeDark } = usePreferences();
  const theme = isThemeDark ? darkTheme : lightTheme;

  const navigationTheme = isThemeDark ? DarkTheme : DefaultTheme;

  return (
    <PaperProvider theme={theme}>
      <NavigationContainer
        theme={{
          ...navigationTheme,
          colors: {
            ...navigationTheme.colors,
            background: theme.colors.background,
            card: theme.colors.surface,
            text: theme.colors.onSurface,
            primary: theme.colors.primary,
            border: theme.colors.outlineVariant,
          },
        }}
      >
        <Stack.Navigator initialRouteName="MainTabs">
          <Stack.Screen
            name="MainTabs"
            component={MainTabs}
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="Settings"
            component={SettingsScreen}
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="FinancialPlan"
            component={FinancialPlanScreen}
            options={{ title: "Limites e metas" }}
          />
          <Stack.Screen
            name="ImportStatement"
            component={ImportStatementScreen}
            options={{ title: "Importar extrato" }}
          />
          <Stack.Screen
            name="ImportCsv"
            component={ImportCsvScreen}
            options={{ title: "Importar lançamentos" }}
          />
          <Stack.Screen
            name="Accounts"
            component={AccountsScreen}
            options={{ title: "Contas" }}
          />
          <Stack.Screen
            name="Notifications"
            component={NotificationsScreen}
            options={{ title: "Notificações" }}
          />
          <Stack.Screen
            name="EntryTypePicker"
            component={EntryTypePicker}
            options={{
              headerShown: false,
              presentation: "transparentModal",
              animation: "fade",
            }}
          />
          <Stack.Screen
            name="NewEntryScreen"
            component={NewEntryScreen}
            options={({ route }) => ({
              title:
                route.params.type === "income"
                  ? "Nova receita"
                  : "Nova despesa",
              presentation: "modal",
            })}
          />
          <Stack.Screen
            name="Tools"
            component={ToolsScreen}
            options={{ title: "Ferramentas" }}
          />
          <Stack.Screen
            name="FixedPlans"
            component={FixedPlansScreen}
            options={{ title: "Valores fixos" }}
          />
          <Stack.Screen
            name="CreditCards"
            component={CardInvoiceScreen}
            options={{ title: "Cartões de crédito" }}
          />
          <Stack.Screen
            name="ManageCards"
            component={CreditCardsScreen}
            options={{ title: "Gerenciar cartões" }}
          />
          <Stack.Screen
            name="NewCardPurchase"
            component={NewCardPurchaseScreen}
            options={{ title: "Compra no cartão" }}
          />
          <Stack.Screen
            name="CardPurchases"
            component={CardPurchasesScreen}
            options={{ title: "Detalhes da compra" }}
          />
          <Stack.Screen
            name="OpeningBalance"
            component={OpeningBalanceScreen}
            options={{ title: "Saldo inicial" }}
          />
          <Stack.Screen
            name="Insights"
            component={InsightsScreen}
            options={{ title: "Visão geral" }}
          />
          <Stack.Screen
            name="ScanReceipt"
            component={ScanReceiptScreen}
            options={{ title: "Escanear nota fiscal" }}
          />
          <Stack.Screen
            name="TransactionDetails"
            component={TransactionDetailsScreen}
            options={{ title: "Detalhes do lançamento" }}
          />
          <Stack.Screen
            name="ManageCategories"
            component={ManageCategoriesScreen}
            options={{ title: "Gerenciar categorias" }}
          />
        </Stack.Navigator>
        <StatusBar style={isThemeDark ? "light" : "dark"} />
      </NavigationContainer>
    </PaperProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <PreferencesProvider>
        <SQLiteProvider databaseName="products.db" onInit={initializeDatabase}>
          <AppContent />
        </SQLiteProvider>
      </PreferencesProvider>
    </SafeAreaProvider>
  );
}
