// Conexión con Supabase (la misma base que la web). La sesión se guarda en el teléfono (SQLite de la app).
import "react-native-url-polyfill/auto";
import "expo-sqlite/localStorage/install";
import { createClient } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

/** false si la app se compiló sin las claves públicas de Supabase (se muestra un aviso en vez de fallar). */
export const supabaseReady = Boolean(url && key);

export const supabase = createClient(url || "https://sin-configurar.supabase.co", key || "sin-configurar", {
  auth: {
    storage: localStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// En el teléfono la sesión se renueva solo mientras la app está abierta (recomendación de Supabase).
if (Platform.OS !== "web") {
  AppState.addEventListener("change", (state) => {
    if (state === "active") supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

/** Mensaje claro en español para un error de Supabase o de red. */
export function friendly(error: unknown): string {
  const message =
    error instanceof Error ? error.message : String((error as { message?: string } | null)?.message ?? error ?? "");
  if (/row-level security|permission denied/i.test(message)) return "No tienes permiso para hacer eso en este evento.";
  if (/network|fetch failed|failed to fetch|timed out|offline/i.test(message)) return "Sin señal. Lo intento de nuevo cuando vuelva.";
  return message.replace(/^.*?ERROR:\s*/, "") || "Algo falló. Intenta de nuevo.";
}
