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
  if (/does not exist/i.test(message)) return "Falta instalar la pieza 50 (After Party en modo fiesta) en la base de datos.";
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

export async function addItemAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_party_add_item", { p_event: text(fd, "event_id"), p_title: text(fd, "title") });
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
