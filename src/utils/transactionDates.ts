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

const longDayFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "UTC",
  day: "numeric",
  month: "long",
});

// "Hoje", "Ontem", "31 de dezembro" ou, em outros anos, "31/12/2025".
export function relativeDay(day: string, today = transactionDay(new Date())) {
  if (!day) return "Data indisponível";
  if (day === today) return "Hoje";
  const date = new Date(`${day}T12:00:00Z`);
  const yesterday = new Date(`${today}T12:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  if (day === yesterday.toISOString().slice(0, 10)) return "Ontem";
  // Nos últimos 11 meses o dia e o mês bastam para identificar a data.
  const limit = new Date(`${today}T12:00:00Z`);
  limit.setUTCMonth(limit.getUTCMonth() - 11);
  return date >= limit ? longDayFormatter.format(date) : displayDay(day);
}

// "janeiro de 2027" → "Janeiro de 2027"
export const sentenceCase = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);
