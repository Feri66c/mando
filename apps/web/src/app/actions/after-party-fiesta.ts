"use server";

// After Party en modo fiesta (decisión 160). Cada acción llama a una función de la base, que valida quién es quién.
// Aquí solo se leen los formularios.

import { refresh } from "next/cache";
import { zonedDateTimeToIso } from "@mando/core/time";
import { createClient } from "@/lib/supabase/server";
import type { ApState } from "./after-party";

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const num = (fd: FormData, key: string) => {
  const v = text(fd, key).replace(/,/g, "");
  return v === "" ? null : Number(v);
};

function friendly(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  if (/row-level security|permission denied/i.test(message)) return "No tienes permiso para hacer eso en este After Party.";
  if (/fetch failed|network/i.test(message)) return "Sin conexión con el servidor. Revisa la señal e intenta de nuevo.";
  if (/does not exist|Could not find the function/i.test(message)) return "Falta instalar una pieza del After Party en la base de datos (la 50, la 51 o la 52).";
  return message || "Algo falló. Intenta de nuevo.";
}

async function run(fn: string, args: Record<string, unknown>, message?: string): Promise<ApState> {
  try {
    const supabase = await createClient();
    if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Tu sesión terminó. Vuelve a ingresar.");
    const { error } = await supabase.rpc(fn, args);
    if (error) throw error;
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message: message ?? null };
}

/** Fecha y hora del formulario, en la zona del evento. Vacío = todavía sin fecha. */
function when(fd: FormData): string | null {
  const date = text(fd, "date");
  if (!date) return null;
  return zonedDateTimeToIso(date, text(fd, "time") || "20:00", text(fd, "timezone") || null);
}

export async function openPartyAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_open_party", { p_event: text(fd, "event_id"), p_when: when(fd), p_place: text(fd, "place") || null, p_note: text(fd, "note") || null }, "After Party abierto. Ahora invita a tu gente.");
}

export async function updatePartyAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_update", { p_event: text(fd, "event_id"), p_when: when(fd), p_place: text(fd, "place") || null, p_note: text(fd, "note") || null }, "Guardado.");
}

export async function inviteGuestAction(_prev: ApState, fd: FormData): Promise<ApState> {
  const profile = text(fd, "profile_id");
  return run(
    "ap_add_member",
    { p_event: text(fd, "event_id"), p_profile: profile || null, p_name: text(fd, "name") || null, p_phone: text(fd, "phone") || null, p_role: "registra" },
    profile ? "Invitado." : "Invitado. Copia su enlace privado y envíaselo.",
  );
}

export async function removeGuestAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_set_member", { p_member: text(fd, "member_id"), p_role: null, p_active: false }, "Ya no está en la lista.");
}

export async function rsvpAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_rsvp", { p_member: text(fd, "member_id"), p_going: text(fd, "going") === "si" });
}

/** Sin la pieza 51 la base solo conoce «qué»: cuánto, para cuántos y «yo lo llevo» viajan solo si se usaron. */
function itemArgs(fd: FormData, title: string, qty: string, serves: number | null, take: boolean) {
  const args: Record<string, unknown> = { p_event: text(fd, "event_id"), p_title: title };
  if (qty) args.p_qty = qty;
  if (serves) args.p_serves = serves;
  if (take) args.p_take = true;
  return args;
}

export async function addItemAction(_prev: ApState, fd: FormData): Promise<ApState> {
  const serves = num(fd, "serves");
  return run("ap_party_add_item", itemArgs(fd, text(fd, "title"), text(fd, "qty"), serves && serves > 0 ? Math.round(serves) : null, text(fd, "take") === "si"));
}

export async function setItemAction(_prev: ApState, fd: FormData): Promise<ApState> {
  const serves = num(fd, "serves");
  return run("ap_party_set_item", { p_item: text(fd, "item_id"), p_qty: text(fd, "qty") || null, p_serves: serves && serves > 0 ? Math.round(serves) : null }, "Guardado.");
}

/** Suma de una vez todo lo que el plan sugiere y todavía falta. Lo que ya está en la lista se salta. */
export async function addSuggestedAction(_prev: ApState, fd: FormData): Promise<ApState> {
  let added = 0;
  try {
    const supabase = await createClient();
    if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Tu sesión terminó. Vuelve a ingresar.");
    const titles = fd.getAll("title").map(String);
    const qtys = fd.getAll("qty").map(String);
    for (let i = 0; i < titles.length && i < 20; i++) {
      const title = titles[i]!.trim();
      if (!title) continue;
      const { error } = await supabase.rpc("ap_party_add_item", itemArgs(fd, title, (qtys[i] ?? "").trim(), null, false));
      if (!error) added++;
      else if (error.code !== "23505") throw error;
    }
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message: added === 0 ? "Ya estaba todo en la lista." : `${added} ${added === 1 ? "cosa sumada" : "cosas sumadas"} a la lista. Ahora cada quien toma la suya.` };
}

export async function setStyleAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_set_style", { p_event: text(fd, "event_id"), p_style: text(fd, "style") || null }, "Listo: ese es el plan.");
}

export async function openVoteAction(_prev: ApState, fd: FormData): Promise<ApState> {
  const open = text(fd, "open") === "si";
  return run("ap_party_open_vote", { p_event: text(fd, "event_id"), p_open: open }, open ? "Votación abierta." : "Votación cerrada.");
}

export async function voteAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_vote", { p_event: text(fd, "event_id"), p_style: text(fd, "style") });
}

export async function setInviteAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_set_invite", { p_event: text(fd, "event_id"), p_text: text(fd, "text") || null }, "Invitación guardada.");
}

export async function takeItemAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_take_item", { p_item: text(fd, "item_id"), p_take: text(fd, "take") === "si" });
}

export async function removeItemAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_remove_item", { p_item: text(fd, "item_id") });
}

export async function addRideAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_add_ride", { p_event: text(fd, "event_id"), p_driver: text(fd, "driver_id") || null, p_rider: text(fd, "rider_id") || null, p_pickup: text(fd, "pickup") || null }, "Anotado.");
}

export async function removeRideAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_remove_ride", { p_ride: text(fd, "ride_id") });
}

export async function spendAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run(
    "ap_party_add_expense",
    {
      p_event: text(fd, "event_id"),
      p: {
        what: text(fd, "what"),
        amount: num(fd, "amount") ?? 0,
        category: text(fd, "category") || "Otros",
        payment_method: text(fd, "payment_method") || "Efectivo",
        paid_by: text(fd, "paid_by") || null,
        members: fd.getAll("members").map(String).filter(Boolean),
        item_id: text(fd, "item_id") || null,
      },
    },
    "Gasto anotado.",
  );
}

export async function voidSpendAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_void_expense", { p_expense: text(fd, "expense_id"), p_reason: text(fd, "reason") }, "Gasto anulado.");
}

export async function payAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run(
    "ap_party_pay",
    { p_event: text(fd, "event_id"), p_from: text(fd, "from_id") || null, p_to: text(fd, "to_id"), p_amount: num(fd, "amount") ?? 0, p_method: text(fd, "method"), p_note: text(fd, "note") || null },
    "Pago anotado. Falta que quien recibe lo confirme.",
  );
}

export async function confirmPayAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_confirm", { p_payment: text(fd, "payment_id") }, "Confirmado.");
}

export async function closePartyAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_close", { p_event: text(fd, "event_id") }, "After Party cerrado: todos en cero.");
}

export async function setTemplateAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_set_template", { p_event: text(fd, "event_id"), p_template: text(fd, "template") || null });
}
