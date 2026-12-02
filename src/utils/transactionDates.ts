const dayKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const dateTimeFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
  timeStyle: "short",
});

export const formatCurrency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
}).format;

export function transactionDay(value: string | Date) {
  const date = typeof value === "string" ? new Date(value) : value;
  if (!Number.isFinite(date.getTime())) return "";
  const parts = dayKeyFormatter.formatToParts(date);
  const part = (key: string) => parts.find(({ type }) => type === key)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function formatTransactionDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? dateTimeFormatter.format(date)
    : "Data indisponível";
}

export function displayDay(day: string) {
  return day.split("-").reverse().join("/");
}

export type DateRange = { start: string; end: string };

export function matchesRange(date: string, { start, end }: DateRange) {
  if (!start && !end) return true;
  const day = transactionDay(date);
  return !!day && (!start || day >= start) && (!end || day <= end);
}
