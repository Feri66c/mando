"use server";

// Delegar pendientes a un tramitador (decisión 119). La base valida quién delega, guarda solo la huella de la
// clave del enlace y escribe la bitácora; aquí solo se traduce el resultado para la pantalla.

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type DelegarState = { ok: boolean; error: string | null; message?: string | null };
export type NewDelegation = DelegarState & { token?: string; expiresAt?: string };

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Tu sesión terminó. Vuelve a ingresar.");
  return supabase;
}

function friendly(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  if (/create_delegation|function .* does not exist|relation .*delegation/i.test(message)) {
    return "Falta instalar la pieza 34 en la base de datos.";
  }
  if (/row-level security|permission denied/i.test(message)) return "No tienes permiso para hacer eso en este evento.";
  if (/fetch failed|network/i.test(message)) return "Sin conexión con el servidor. Revisa la señal e intenta de nuevo.";
  return message || "Algo falló. Intenta de nuevo.";
}

export async function createDelegationAction(input: {
  eventId: string;
  helper: string;
  requirementIds: string[];
  alertIds: string[];
}): Promise<NewDelegation> {
  try {
    const supabase = await db();
    const { data, error } = await supabase.rpc("create_delegation", {
      p_event: input.eventId,
      p_helper: input.helper,
      p_requirements: input.requirementIds,
      p_alerts: input.alertIds,
    });
    if (error) throw error;
    const out = data as { token: string; expires_at: string };
    refresh();
    return { ok: true, error: null, token: out.token, expiresAt: out.expires_at };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function reviewDelegationAction(input: { itemId: string; approve: boolean; note?: string }): Promise<DelegarState> {
  try {
    const supabase = await db();
    const { error } = await supabase.rpc("review_delegation_item", { p_item: input.itemId, p_approve: input.approve, p_note: input.note ?? null });
    if (error) throw error;
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message: input.approve ? "Aprobado. Quedó en la bitácora." : "Le pediste corregir. Lo verá en su enlace." };
}

export async function revokeDelegationAction(delegationId: string): Promise<DelegarState> {
  try {
    const supabase = await db();
    const { error } = await supabase.rpc("revoke_delegation", { p_delegation: delegationId });
    if (error) throw error;
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message: "Enlace anulado." };
}
