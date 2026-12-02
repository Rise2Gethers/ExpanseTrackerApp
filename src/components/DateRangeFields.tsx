import { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Button } from "react-native-paper";
import DateTimePicker, {
  DateTimePickerAndroid,
} from "@react-native-community/datetimepicker";
import {
  displayDay,
  transactionDay,
  type DateRange,
} from "../utils/transactionDates";

type Bound = keyof DateRange;

export function DateRangeFields({
  range,
  onChange,
  disabled,
}: {
  range: DateRange;
  onChange: (range: DateRange) => void;
  disabled?: boolean;
}) {
  const [active, setActive] = useState<Bound | null>(null);

  function pickerValue(bound: Bound) {
    return new Date(`${range[bound] || transactionDay(new Date())}T12:00:00`);
  }

  function select(bound: Bound, value: Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const date = String(value.getDate()).padStart(2, "0");
    onChange({ ...range, [bound]: `${year}-${month}-${date}` });
  }

  function open(bound: Bound) {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: pickerValue(bound),
        mode: "date",
        onChange: (event, value) => {
          if (event.type === "set" && value) select(bound, value);
        },
      });
    } else {
      setActive(bound);
    }
  }

  return (
    <View style={styles.fields}>
      <View style={styles.buttons}>
        <Button
          compact
          mode="outlined"
          disabled={disabled}
          icon="calendar-start"
          onPress={() => open("start")}
        >
          {range.start ? displayDay(range.start) : "Data inicial"}
        </Button>
        <Button
          compact
          mode="outlined"
          disabled={disabled}
          icon="calendar-end"
          onPress={() => open("end")}
        >
          {range.end ? displayDay(range.end) : "Data final"}
        </Button>
      </View>
      {!disabled && active && Platform.OS === "ios" && (
        <View>
          <DateTimePicker
            accessibilityLabel={
              active === "start" ? "Data inicial" : "Data final"
            }
            value={pickerValue(active)}
            mode="date"
            display="spinner"
            onChange={(_, value) => {
              if (value) select(active, value);
            }}
          />
          <Button onPress={() => setActive(null)}>Concluir</Button>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fields: { gap: 8 },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
