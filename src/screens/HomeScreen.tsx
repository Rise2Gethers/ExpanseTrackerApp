import React, { useCallback, useState } from "react";
import { View, StyleSheet, FlatList, Alert } from "react-native";
import { Text, useTheme } from "react-native-paper";
import { Header } from "../components";
import { TransactionRow } from "../components/TransactionRow";
import {
  listTransactions,
  removeTransaction,
  type Transaction,
} from "../database/transactions";
import { useSQLiteContext } from "expo-sqlite";
import type { MainTabParams, RootStackParams } from "../../App";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  useFocusEffect,
  type CompositeScreenProps,
} from "@react-navigation/native";

export function HomeScreen({
  navigation,
}: CompositeScreenProps<
  BottomTabScreenProps<MainTabParams, "Dashboard">,
  NativeStackScreenProps<RootStackParams>
>) {
  const theme = useTheme();
  const database = useSQLiteContext();
  const [entries, setEntries] = useState<Transaction[]>([]);
  const [walletBalance, setWalletBalance] = useState(0);
  const [loadError, setLoadError] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [wallet, transactions] = await Promise.all([
        database.getFirstAsync<{ value: number }>(
          "SELECT value FROM wallets WHERE id = 1",
        ),
        listTransactions(database, 5),
      ]);
      setWalletBalance(wallet?.value ?? 0);
      setEntries(transactions);
      setLoadError(false);
    } catch (error) {
      console.error("Erro ao buscar dados:", error);
      setLoadError(true);
    }
  }, [database]);

  function remove(id: number) {
    Alert.alert("Remover lançamento", "Deseja remover este lançamento?", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Remover",
        style: "destructive",
        onPress: async () => {
          try {
            await removeTransaction(database, id);
            await fetchData();
          } catch (error) {
            console.error("Erro ao remover:", error);
            Alert.alert("Erro", "Não foi possível remover o lançamento.");
          }
        },
      },
    ]);
  }

  useFocusEffect(
    useCallback(() => {
      void fetchData();
    }, [fetchData]),
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Header
        title="Resumo"
        showBackButton={false}
        leftActionIcon="menu"
        leftActionLabel="Ferramentas"
        onLeftActionPress={() => navigation.navigate("Tools")}
        rightActionIcon="cog"
        onRightActionPress={() => navigation.navigate("Settings")}
      />

      <View style={{ flex: 1, paddingHorizontal: 24, paddingBottom: 8 }}>
        {/* Wallet como TEXT, não TextInput — bug #2 do backlog resolvido */}
        <View
          style={[styles.walletCard, { backgroundColor: theme.colors.surface }]}
        >
          <Text
            variant="labelMedium"
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            Saldo atual
          </Text>
          <Text
            variant="headlineLarge"
            style={{
              fontWeight: "bold",
              color: walletBalance >= 0 ? "#27AE60" : theme.colors.error,
              marginTop: 4,
            }}
          >
            {walletBalance < 0 ? "-" : ""}R${" "}
            {Math.abs(walletBalance).toFixed(2).replace(".", ",")}
          </Text>
        </View>

        <Text
          variant="titleLarge"
          style={{
            fontWeight: "bold",
            color: theme.colors.onBackground,
            marginVertical: 20,
          }}
        >
          Últimos lançamentos
        </Text>

        <FlatList
          data={entries}
          keyExtractor={(item) => String(item.entry.id)}
          renderItem={({ item }) => (
            <TransactionRow
              transaction={item}
              onPress={() =>
                navigation.navigate("TransactionDetails", { id: item.entry.id })
              }
              onLongPress={() => remove(item.entry.id)}
            />
          )}
          ListEmptyComponent={
            <Text style={{ textAlign: "center", marginTop: 40 }}>
              {loadError
                ? "Não foi possível carregar os lançamentos."
                : "Nenhum lançamento ainda. Toque em + para começar."}
            </Text>
          }
          contentContainerStyle={{ paddingBottom: 12 }}
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  walletCard: {
    marginTop: 32,
    marginBottom: 8,
    padding: 24,
    borderRadius: 20,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
  },
});
