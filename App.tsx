import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Icon, PaperProvider, useTheme } from "react-native-paper";
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
} from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Pressable } from "react-native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { SQLiteProvider } from "expo-sqlite";

import { lightTheme, darkTheme } from "./src/theme";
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

type RootStackParams = {
  MainTabs: undefined;
  Settings: undefined;
  NewEntryScreen: undefined;
  ManageCategories: undefined;
};

const Tabs = createBottomTabNavigator();
function LaunchPlaceholder() {
  return null;
}

function MainTabs({
  navigation,
}: import("@react-navigation/native-stack").NativeStackScreenProps<
  RootStackParams,
  "MainTabs"
>) {
  const theme = useTheme();
  return (
    <Tabs.Navigator
      initialRouteName="Dashboard"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.outlineVariant,
        },
      }}
    >
      <Tabs.Screen
        name="History"
        component={HistoryScreen}
        options={{
          title: "Histórico",
          tabBarIcon: ({ color, size }) => (
            <Icon source="history" color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="Launch"
        component={LaunchPlaceholder}
        options={{
          title: "Novo lançamento",
          tabBarButton: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Novo lançamento"
              onPress={() => navigation.navigate("NewEntryScreen")}
              style={{
                alignSelf: "center",
                width: 52,
                height: 46,
                borderRadius: 23,
                backgroundColor: theme.colors.primary,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon source="plus" color={theme.colors.onPrimary} size={28} />
            </Pressable>
          ),
        }}
      />
      <Tabs.Screen
        name="Dashboard"
        component={HomeScreen}
        options={{
          tabBarIcon: ({ color, size }) => (
            <Icon source="view-dashboard-outline" color={color} size={size} />
          ),
        }}
      />
    </Tabs.Navigator>
  );
}

function AppContent() {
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
            name="NewEntryScreen"
            component={NewEntryScreen}
            options={{ title: "Novo Lançamento", presentation: "modal" }}
          />
          <Stack.Screen
            name="ManageCategories"
            component={ManageCategoriesScreen}
            options={{ title: "Gerir Categorias" }}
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
