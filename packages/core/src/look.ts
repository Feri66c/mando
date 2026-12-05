// Color y portada del evento (decisión 144).
import type { SupabaseClient } from "@supabase/supabase-js";
import acentos from "../../../config/acentos.json";

export type Accent = { clave: string; nombre: string; color: string };

/** La cartilla: colores que no chocan con el semáforo. El primero (amarillo MANDO) es el de siempre. */
export const ACCENTS: Accent[] = acentos.acentos;
export const DEFAULT_ACCENT = ACCENTS[0];

export function accentOf(clave: string | null | undefined): Accent {
  return ACCENTS.find((a) => a.clave === clave) ?? DEFAULT_ACCENT;
}

/** Ruta de la portada en el cubo privado: va con las marcas del evento, <evento>/marcas/portada-<id>.<ext>. */
export function coverPath(eventId: string, fileId: string, fileName: string): string | null {
  const ext = /\.(png|jpe?g|webp)$/i.exec(fileName)?.[1]?.toLowerCase();
  return ext ? `${eventId}/marcas/portada-${fileId}.${ext}` : null;
}

export type EventLook = { installed: boolean; accent: Accent; coverUrl: string | null };

/** Sin la pieza 44, el evento se ve como siempre (amarillo MANDO, sin portada). */
export async function fetchEventLook(client: SupabaseClient, eventId: string): Promise<EventLook> {
  const { data, error } = await client.from("events").select("accent, cover_path").eq("id", eventId).maybeSingle();
  if (error || !data) return { installed: false, accent: DEFAULT_ACCENT, coverUrl: null };
  const path = (data.cover_path as string | null) ?? null;
  let coverUrl: string | null = null;
  if (path) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrl(path, 60 * 60);
    coverUrl = signed?.signedUrl ?? null;
  }
  return { installed: true, accent: accentOf(data.accent as string | null), coverUrl };
}
