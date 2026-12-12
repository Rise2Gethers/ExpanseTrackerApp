// Ponto único de acesso ao expo-notifications.
//
// Importamos arquivos internos de "expo-notifications/build/..." em vez do
// pacote principal porque o ponto de entrada inicializa o push remoto, que não
// é suportado no Expo Go e gera erro ao abrir o app. Esses caminhos não são
// API pública e podem mudar entre versões do SDK: ao atualizar o Expo, confira
// se os arquivos abaixo ainda existem (o typecheck acusa se algum sumir).
// Se o app deixar de usar o Expo Go, troque tudo por
// `export { ... } from "expo-notifications";`.
export { cancelScheduledNotificationAsync } from "expo-notifications/build/cancelScheduledNotificationAsync";
export { getAllScheduledNotificationsAsync } from "expo-notifications/build/getAllScheduledNotificationsAsync";
export { scheduleNotificationAsync } from "expo-notifications/build/scheduleNotificationAsync";
export { setNotificationChannelAsync } from "expo-notifications/build/setNotificationChannelAsync";
export { AndroidImportance } from "expo-notifications/build/NotificationChannelManager.types";
export {
  getPermissionsAsync,
  requestPermissionsAsync,
} from "expo-notifications/build/NotificationPermissions";
export {
  IosAuthorizationStatus,
  type NotificationPermissionsStatus,
} from "expo-notifications/build/NotificationPermissions.types";
export { setNotificationHandler } from "expo-notifications/build/NotificationsHandler";
export { SchedulableTriggerInputTypes } from "expo-notifications/build/Notifications.types";
