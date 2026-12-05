"use server";

// Ficha del evento (decisiones 121 a 126): dirección con mapa, hora del cliente y cuentas oficiales.
// La base valida quién la cambia y la deja en la bitácora; aquí se limpia lo que escribió la persona.

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { geocode } from "@/lib/geocode";
import { cleanSocial, parseCoords, pickClientZone, SOCIAL_NETWORKS, type GeoPoint, type SocialAccounts } from "@mando/core/event-sheet";

export type SheetInput = {
  address: string;
  /** Coordenadas ya resueltas (del buscador, de un enlace pegado o de «Estoy aquí»). */
  point: GeoPoint | null;
  clientTimezone: string;
  social: Record<string, string>;
};
export type SheetState = { ok: boolean; error: string | null; message?: string | null };

const NOT_INSTALLED = "Falta instalar la pieza 35 en la base de datos (ficha del evento). Te la dejé lista en Supabase: solo pulsa Run.";

function friendly(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  if (/set_event_details|schema cache|function .* does not exist/i.test(message)) return NOT_INSTALLED;
  if (/row-level security|permission denied/i.test(message)) return "No tienes permiso para cambiar la ficha de este evento.";
  if (/fetch failed|network/i.test(message)) return "Sin conexión con el servidor. Revisa la señal e intenta de nuevo.";
  return message || "Algo falló. Intenta de nuevo.";
}

/** Revisa la ficha antes de mandarla a la base. Devuelve el texto del problema o los datos limpios. */
function clean(input: SheetInput): string | { address: string; point: GeoPoint | null; tz: string | null; social: SocialAccounts } {
  const { accounts, invalid } = cleanSocial(input.social);
  if (invalid.length) {
    const names = invalid.map((k) => SOCIAL_NETWORKS.find((n) => n.clave === k)?.nombre ?? k).join(" y ");
    return `Revisa la cuenta de ${names}: escribe solo la cuenta (por ejemplo @marca) o pega el enlace del perfil.`;
  }
  const tz = input.clientTimezone ? pickClientZone(input.clientTimezone) : null;
  if (input.clientTimezone && !tz) return "Elige la zona del cliente de la lista.";
  const point = input.point && Number.isFinite(input.point.lat) && Number.isFinite(input.point.lng) ? parseCoords(`${input.point.lat},${input.point.lng}`) : null;
  return { address: String(input.address ?? "").trim().slice(0, 300), point, tz, social: accounts };
}

/** Guarda la ficha. Lo usa la pantalla de crear evento (justo después de crearlo) y el panel del evento. */
export async function saveEventSheet(eventId: string, input: SheetInput): Promise<SheetState> {
  const c = clean(input);
  if (typeof c === "string") return { ok: false, error: c };
  try {
    const supabase = await createClient();
    if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
    const { error } = await supabase.rpc("set_event_details", {
      p_event: eventId,
      p_address: c.address || null,
      p_lat: c.point?.lat ?? null,
      p_lng: c.point?.lng ?? null,
      p_client_tz: c.tz,
      p_social: c.social,
    });
    if (error) throw error;
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message: "Ficha guardada. Quedó en la bitácora." };
}

/** Revisa la ficha sin guardarla: la pantalla de crear evento la valida antes de crear. */
export async function checkEventSheet(input: SheetInput): Promise<SheetState> {
  const c = clean(input);
  return typeof c === "string" ? { ok: false, error: c } : { ok: true, error: null };
}

export type LocateResult = { ok: true; point: GeoPoint; label: string | null } | { ok: false; error: string };

const SHORT_LINK = /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i;

/**
 * Ubica el lugar en el mapa: si el productor pegó coordenadas o un enlace de Google Maps o Waze, se leen directo;
 * si escribió una dirección, se busca en OpenStreetMap (gratis y sin clave).
 */
export async function locatePlace(text: string): Promise<LocateResult> {
  const supabase = await createClient();
  const { data } = (await supabase?.auth.getUser()) ?? { data: { user: null } };
  if (!data.user) return { ok: false, error: "Tu sesión terminó. Vuelve a ingresar." };
  let q = String(text ?? "").trim().slice(0, 400);
  if (!q) return { ok: false, error: "Escribe la dirección o pega el enlace de Google Maps." };

  const direct = parseCoords(q);
  if (direct) return { ok: true, point: direct, label: null };

  // Enlace corto de Google Maps (lo que sale al pulsar «Compartir»): se sigue la redirección para leer las coordenadas.
  if (SHORT_LINK.test(q)) {
    try {
      let url = q;
      for (let i = 0; i < 4; i++) {
        const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(8000) });
        const next = res.headers.get("location");
        if (!next) break;
        const point = parseCoords(next);
        if (point) return { ok: true, point, label: null };
        url = new URL(next, url).toString();
        const place = url.match(/\/maps\/place\/([^/@]+)/);
        if (place) q = decodeURIComponent(place[1].replace(/\+/g, " "));
      }
    } catch {
      /* si el enlace no abre, se intenta como dirección */
    }
    if (SHORT_LINK.test(q)) return { ok: false, error: "No pude leer ese enlace. Abre el lugar en Google Maps, copia el enlace largo de la barra o escribe la dirección." };
  }

  try {
    const hit = await geocode(q);
    if (!hit) return { ok: false, error: "No encontré esa dirección en el mapa. Agrega el distrito y la ciudad, o pega el enlace de Google Maps." };
    return { ok: true, point: hit.point, label: hit.label };
  } catch {
    return { ok: false, error: "El buscador de mapas no respondió. Pega el enlace de Google Maps del lugar o usa «Estoy aquí»." };
  }
}

/** Decisión 128: qué componentes se pueden imprimir o exportar fuera del backend. Queda en la bitácora. */
export async function saveEventPrintables(eventId: string, keys: string[]): Promise<SheetState> {
  const clean = Array.from(new Set((Array.isArray(keys) ? keys : []).map(String).filter((k) => /^[a-z0-9-]{1,60}$/.test(k)))).slice(0, 80);
  try {
    const supabase = await createClient();
    if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
    const { error } = await supabase.rpc("set_event_printables", { p_event: eventId, p_keys: clean });
    if (error) throw error;
  } catch (e) {
    const message = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
    if (/set_event_printables|schema cache|function .* does not exist/i.test(message))
      return { ok: false, error: "Falta instalar la pieza 36 en la base de datos (qué se imprime). Te la dejé lista en Supabase: solo pulsa Run." };
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message: "Listo. Quedó en la bitácora." };
}

/** Decisión 144: color acento y portada del evento. La foto ya está subida al cubo; aquí solo se guarda su ruta. */
export async function saveEventLook(eventId: string, input: { accent: string; coverPath: string | null; clearCover: boolean }): Promise<SheetState> {
  try {
    const supabase = await createClient();
    if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
    const { error } = await supabase.rpc("set_event_look", {
      p_event: eventId,
      p_accent: String(input.accent ?? "").slice(0, 40),
      p_cover_path: input.coverPath,
      p_clear_cover: Boolean(input.clearCover),
    });
    if (error) throw error;
  } catch (e) {
    const message = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
    if (/set_event_look|schema cache|function .* does not exist/i.test(message))
      return { ok: false, error: "Falta instalar la pieza 44 en la base de datos (color y portada). Te la dejé lista en Supabase: solo pulsa Run." };
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message: "Look guardado. Ya se ve en la cabecera del evento." };
}
