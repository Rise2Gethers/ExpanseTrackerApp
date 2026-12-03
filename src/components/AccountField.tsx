import { useState } from "react";
import { Button, Menu, Text } from "react-native-paper";
import type { Account } from "../database/accounts";

export function AccountField({ label, accounts, value, onChange, disabled }: {
  label: string;
  accounts: Pick<Account, "id" | "name">[];
  value: number;
  onChange: (id: number) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Text variant="labelLarge">{label}</Text>
      <Menu visible={open} onDismiss={() => setOpen(false)} anchor={
        <Button
          mode="outlined"
          icon="chevron-down"
          disabled={disabled}
          onPress={() => setOpen(true)}
          accessibilityLabel={label + ": " + (accounts.find(({ id }) => id === value)?.name ?? "")}
        >
          {accounts.find(({ id }) => id === value)?.name ?? "Selecionar conta"}
        </Button>
      }>
        {accounts.map(({ id, name }) => (
          <Menu.Item key={id} title={name} onPress={() => {
            setOpen(false);
            onChange(id);
          }} />
        ))}
      </Menu>
    </>
  );
}
