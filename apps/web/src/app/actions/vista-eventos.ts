"use server";

// «Mis eventos» (decisión 100): prioridad y ocultar son de cada persona; bloquear y eliminar, del backend.
// Los permisos los decide la base (set_my_event_view, set_event_block, set_event_archived).

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type VistaState = { ok: boolean; error: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function call(fn: string, args: Record<string, unknown>): Promise<VistaState> {
  if (!UUID.test(String(args.p_event ?? ""))) return { ok: false, error: "Evento desconocido." };
  const supabase = await createClient();
  if (!supabase) return { ok: false, error: "La app aún no está conectada a Supabase." };
  const { error } = await supabase.rpc(fn, args);
  if (error) {
    const m = error.message ?? "";
    return { ok: false, error: /permission denied|row-level/i.test(m) ? "No tienes permiso para hacer eso." : m || "Algo falló. Intenta de nuevo." };
  }
  refresh();
  return { ok: true, error: null };
}

export async function setPriority(eventId: string, priority: 1 | 2 | 3) {
  return call("set_my_event_view", { p_event: eventId, p_priority: priority, p_hidden: null });
}

export async function setHidden(eventId: string, hidden: boolean) {
  return call("set_my_event_view", { p_event: eventId, p_priority: null, p_hidden: hidden });
}

export async function setBlock(eventId: string, reason: "crisis" | "actualizacion" | null, note: string) {
  return call("set_event_block", { p_event: eventId, p_reason: reason, p_note: note.slice(0, 300) || null });
}

export async function setArchived(eventId: string, reason: string | null) {
  return call("set_event_archived", { p_event: eventId, p_reason: reason });
}

/**
 * Decisión 129: borra para siempre eventos que ya están en la papelera. La base exige que quien borra sea el
 * backend de cada evento, que todos estén en la papelera y que se escriba ELIMINAR; deja una constancia que no se borra.
 */
export async function purgeEvents(eventIds: string[], confirm: string): Promise<VistaState & { count?: number }> {
  const ids = Array.from(new Set((Array.isArray(eventIds) ? eventIds : []).map(String).filter((id) => UUID.test(id))));
  if (ids.length === 0) return { ok: false, error: "Elige al menos un evento." };
  if (String(confirm ?? "").trim().toUpperCase() !== "ELIMINAR") return { ok: false, error: "Para borrar para siempre escribe ELIMINAR." };
  const supabase = await createClient();
  if (!supabase) return { ok: false, error: "La app aún no está conectada a Supabase." };
  const { data, error } = await supabase.rpc("purge_events", { p_events: ids, p_confirm: "ELIMINAR" });
  if (error) {
    const m = error.message ?? "";
    if (/purge_events|schema cache|function .* does not exist/i.test(m))
      return { ok: false, error: "Falta instalar la pieza 37 en la base de datos (borrar para siempre). Te la dejé lista en Supabase: solo pulsa Run." };
    return { ok: false, error: /permission denied|row-level/i.test(m) ? "No tienes permiso para hacer eso." : m || "Algo falló. Intenta de nuevo." };
  }
  refresh();
  return { ok: true, error: null, count: Number(data ?? ids.length) };
}
