// Avisos push (decisión 16): el servidor manda los avisos de cada alerta según la escala de criticidad del evento.
// Aquí el teléfono pide permiso, obtiene su identificador de Expo y lo registra para la persona.
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { supabase } from "./supabase";
import { readJson, writeJson } from "./store";

const KEY = "push:token";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export type PushResult = "ok" | "denied" | "unavailable";

/** Pide permiso y registra el teléfono. Sin cuenta de Expo configurada todavía, responde «unavailable». */
export async function registerPush(ask: boolean): Promise<PushResult> {
  if (Platform.OS === "web" || !Device.isDevice) return "unavailable";
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) return "unavailable";
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted" && ask) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== "granted") return "denied";
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const { error } = await supabase.rpc("register_push_token", { p_token: token, p_platform: Platform.OS });
  if (error) return "unavailable";
  await writeJson(KEY, token);
  return "ok";
}

export async function unregisterPush() {
  const token = await readJson<string>(KEY);
  if (!token) return;
  try {
    await supabase.rpc("unregister_push_token", { p_token: token });
  } catch {
    // sin señal: el servidor lo moverá cuando otra persona entre en este teléfono
  }
}
