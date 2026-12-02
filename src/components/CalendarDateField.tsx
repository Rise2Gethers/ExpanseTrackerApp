import { useState } from "react";
import { Keyboard, Platform, View } from "react-native";
import { Button, Text } from "react-native-paper";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import { transactionDay } from "../utils/transactionDates";

function pickerDay(date: Date) {
  return [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function CalendarDateField({
  value,
  onChange,
  label = "Data",
  disabled = false,
}: {
  value: string;
  onChange: (day: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const today = transactionDay(new Date());
  const current = new Date(`${value || today}T12:00:00`);
  const maximumDate = new Date(`${today}T23:59:59`);
  const formatted = (value || today).split("-").reverse().join(" / ");

  return (
    <View style={{ gap: 6 }}>
      <Text variant="labelLarge">{label}</Text>
      <Button
        mode="outlined"
        icon="calendar-outline"
        disabled={disabled}
        accessibilityLabel={`${label}: ${formatted}. Abrir calendário`}
        onPress={() => {
          Keyboard.dismiss();
          if (Platform.OS === "android") {
            DateTimePickerAndroid.open({
              value: current,
              maximumDate,
              mode: "date",
              display: "calendar",
              onChange: (event, next) => {
                if (event.type === "set" && next) onChange(pickerDay(next));
              },
            });
          } else if (Platform.OS === "ios") {
            setOpen((visible) => !visible);
          }
        }}
      >
        {formatted}
      </Button>
      {open && !disabled && Platform.OS === "ios" && (
        <>
          <DateTimePicker
            mode="date"
            display="inline"
            value={current}
            maximumDate={maximumDate}
            onChange={(_, next) => {
              if (next) onChange(pickerDay(next));
            }}
          />
          <Button onPress={() => setOpen(false)}>Concluir</Button>
        </>
      )}
    </View>
  );
}
