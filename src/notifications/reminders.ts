// Importa apenas as APIs locais para evitar inicializar push remoto no Expo Go.
import { cancelScheduledNotificationAsync } from "expo-notifications/build/cancelScheduledNotificationAsync";
import { getAllScheduledNotificationsAsync } from "expo-notifications/build/getAllScheduledNotificationsAsync";
import { scheduleNotificationAsync } from "expo-notifications/build/scheduleNotificationAsync";
import { setNotificationChannelAsync } from "expo-notifications/build/setNotificationChannelAsync";
import { AndroidImportance } from "expo-notifications/build/NotificationChannelManager.types";
import {
  getPermissionsAsync,
  requestPermissionsAsync,
} from "expo-notifications/build/NotificationPermissions";
import {
  IosAuthorizationStatus,
  type NotificationPermissionsStatus,
} from "expo-notifications/build/NotificationPermissions.types";
import { setNotificationHandler } from "expo-notifications/build/NotificationsHandler";
import { SchedulableTriggerInputTypes } from "expo-notifications/build/Notifications.types";
import { isRunningInExpoGo } from "expo";
import type { SQLiteDatabase } from "expo-sqlite";
import { Platform } from "react-native";
import { monthDate } from "../database/planning";
import { transactionDay } from "../utils/transactionDates";

const channelId = "expense-tracker-reminders";
const prefix = "expense-tracker:";
const testId = `${prefix}test`;
const supported = Platform.OS === "android" || Platform.OS === "ios";

if (supported) {
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

let useDefaultChannel = false;

async function reminderChannel() {
  if (Platform.OS !== "android" || useDefaultChannel) return undefined;
  try {
    const channel = await setNotificationChannelAsync(channelId, {
      name: "Lembretes financeiros",
      importance: AndroidImportance.HIGH,
    });
    return channel?.id;
  } catch (error) {
    // expo/expo#53907: o Expo Go 58 pode falhar ao acessar canais no Android.
    // Sem um ID explícito, a entrega usa o canal padrão do cliente.
    if (!isRunningInExpoGo() || !String(error).includes("NullPointerException")) {
      throw error;
    }
    useDefaultChannel = true;
    return undefined;
  }
}

function allowed(permissions: NotificationPermissionsStatus) {
  return (
    permissions.granted ||
    permissions.ios?.status === IosAuthorizationStatus.PROVISIONAL
  );
}

async function ensureReminderPermission() {
  const current = await getPermissionsAsync();
  return allowed(current) || allowed(await requestPermissionsAsync());
}

export async function requestReminderPermission() {
  if (!supported) return false;
  await reminderChannel();
  return ensureReminderPermission();
}

export async function getReminderSettings(db: SQLiteDatabase) {
  const saved = await db.getFirstAsync<{ enabled: number }>(
    "SELECT enabled FROM notification_preferences WHERE id = 1",
  );
  return {
    enabled: saved?.enabled === 1,
    permitted: supported && allowed(await getPermissionsAsync()),
  };
}

export async function saveReminderSetting(
  db: SQLiteDatabase,
  enabled: boolean,
) {
  await db.runAsync(
    "INSERT INTO notification_preferences (id, enabled) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled",
    Number(enabled),
  );
  await syncReminders(db);
}

type Reminder = { id: string; at: number; title: string; body: string };
type FixedReminder = {
  id: number;
  day: number;
  cents: number;
  description: string;
  category_name: string;
  next_date: string;
  last_posted_date: string | null;
};

async function upcomingReminders(db: SQLiteDatabase, now = new Date()) {
  const today = transactionDay(now);
  const limit = new Date(`${today}T12:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + 90);
  const end = limit.toISOString().slice(0, 10);
  const [plans, bills, earlyConfirmed] = await Promise.all([
    db.getAllAsync<FixedReminder>(
      `SELECT p.id, p.day, p.cents, p.description, p.category_name, p.next_date,
         CASE WHEN p.auto_confirm = 0 AND EXISTS (
           SELECT 1 FROM fixed_occurrences o WHERE o.plan_id = p.id
           AND o.due = p.last_posted_date AND o.confirmed = 1
         ) THEN NULL ELSE p.last_posted_date END AS last_posted_date
       FROM fixed_plans p WHERE p.active = 1 AND p.next_date <= ?`,
      end,
    ),
    db.getAllAsync<{ id: number; name: string; due: string }>(
      `SELECT c.id, c.name, i.due
       FROM card_installments i
       JOIN card_purchases p ON p.id = i.purchase_id
       JOIN credit_cards c ON c.id = p.card_id
       WHERE i.due BETWEEN ? AND ?
         AND (i.remaining > 0 OR (i.posted_at_due = 1 AND i.due = ?))
       GROUP BY c.id, c.name, i.due`,
      today,
      end,
      today,
    ),
    db.getAllAsync<{ plan_id: number; due: string }>(
      "SELECT plan_id, due FROM fixed_occurrences WHERE confirmed = 1 AND due >= ?",
      today,
    ),
  ]);
  const settled = new Set(
    earlyConfirmed.map((row) => `${row.plan_id}:${row.due}`),
  );
  const items: Reminder[] = [];
  function add(key: string, date: string, title: string, body: string) {
    const at = Date.parse(`${date}T09:00:00-03:00`);
    if (at > now.getTime())
      items.push({ id: `${prefix}${key}:${date}`, at, title, body });
  }
  for (const plan of plans) {
    const name = plan.description || plan.category_name;
    const title =
      plan.cents > 0
        ? "Receita prevista para hoje"
        : "Despesa prevista para hoje";
    const body = `${name} está no seu planejamento para hoje.`;
    const key = `fixed:${plan.id}`;
    if (plan.last_posted_date === today && plan.next_date > today)
      add(key, today, title, body);
    let date = plan.next_date;
    if (date < today) {
      date = monthDate(today, plan.day);
      if (date < today) date = monthDate(today, plan.day, 1);
    }
    while (date <= end) {
      if (!settled.has(`${plan.id}:${date}`)) add(key, date, title, body);
      date = monthDate(date, plan.day, 1);
    }
  }
  for (const bill of bills) {
    add(
      `bill:${bill.id}`,
      bill.due,
      "Fatura vence hoje",
      `A fatura de ${bill.name} está prevista para hoje.`,
    );
  }
  return items
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
    .slice(0, 60);
}

let queue: Promise<void> = Promise.resolve();

export function syncReminders(db: SQLiteDatabase) {
  if (!supported) return Promise.resolve();
  const job = queue.then(async () => {
    const { enabled, permitted } = await getReminderSettings(db);
    const activeChannel = enabled && permitted ? await reminderChannel() : undefined;
    const desired = new Map(
      (enabled && permitted ? await upcomingReminders(db) : []).map((item) => [
        item.id,
        item,
      ]),
    );
    for (const existing of await getAllScheduledNotificationsAsync()) {
      if (!existing.identifier.startsWith(prefix)) continue;
      if (existing.identifier === testId && permitted) continue;
      const item = desired.get(existing.identifier);
      const existingChannel = existing.trigger && "channelId" in existing.trigger
        ? existing.trigger.channelId ?? undefined
        : undefined;
      if (
        item &&
        existingChannel === activeChannel &&
        existing.content.title === item.title &&
        existing.content.body === item.body
      ) {
        desired.delete(item.id);
      } else {
        await cancelScheduledNotificationAsync(existing.identifier);
      }
    }
    for (const item of desired.values()) {
      if (item.at <= Date.now()) continue;
      await scheduleNotificationAsync({
        identifier: item.id,
        content: { title: item.title, body: item.body, sound: "default" },
        trigger: {
          type: SchedulableTriggerInputTypes.DATE,
          date: item.at,
          channelId: activeChannel,
        },
      });
    }
  });
  queue = job.catch(() => {});
  return job;
}

export function refreshReminders(db: SQLiteDatabase) {
  void syncReminders(db).catch((error) =>
    console.warn("Erro ao atualizar lembretes", error),
  );
}

export async function scheduleReminderTest() {
  if (!supported) return false;
  const activeChannel = await reminderChannel();
  if (!(await ensureReminderPermission())) return false;
  await cancelScheduledNotificationAsync(testId);
  await scheduleNotificationAsync({
    identifier: testId,
    content: {
      title: "Teste de notificação",
      body: "Os lembretes do ExpanseTracker estão funcionando.",
      sound: "default",
    },
    trigger: {
      type: SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 10,
      channelId: activeChannel,
    },
  });
  return true;
}
