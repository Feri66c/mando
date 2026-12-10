"use server";

// «Panel → WhatsApp» (decisión 158): el backend conecta el WhatsApp de MANDO una sola vez.
// La clave (token) de Meta se guarda en la base y nunca vuelve a la pantalla ni pasa por Vercel.

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type WhatsappConfigState = { ok: boolean; error: string | null; message?: string };

export type WhatsappStatus = {
  connected: boolean;
  phone_id_tail: string | null;
  can_manage: boolean;
  template_codigo: string;
  template_invitacion: string;
  pg_net: boolean;
  recent: { kind: string; phone_tail: string | null; at: string; note: string | null; status_code: number | null; error: string | null }[];
};

function friendly(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  if (/could not find the function|does not exist/i.test(message)) return "Falta instalar la pieza 50 (WhatsApp) en la base.";
  if (/fetch failed|network/i.test(message)) return "Sin conexión con el servidor. Intenta de nuevo.";
  return message || "Algo falló. Intenta de nuevo.";
}

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
  return supabase;
}

export async function getWhatsappStatus(): Promise<{ status: WhatsappStatus | null; error: string | null }> {
  try {
    const supabase = await db();
    const { data, error } = await supabase.rpc("whatsapp_status");
    if (error) throw error;
    return { status: data as WhatsappStatus, error: null };
  } catch (e) {
    return { status: null, error: friendly(e) };
  }
}

export async function saveWhatsappConfig(_prev: WhatsappConfigState, formData: FormData): Promise<WhatsappConfigState> {
  try {
    const supabase = await db();
    const { error } = await supabase.rpc("set_whatsapp_config", {
      p_phone_id: String(formData.get("phone_id") ?? ""),
      p_token: String(formData.get("token") ?? ""),
      p_template_codigo: String(formData.get("template_codigo") ?? "") || null,
      p_template_invitacion: String(formData.get("template_invitacion") ?? "") || null,
    });
    if (error) throw error;
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message: "Guardado. La clave quedó en la base de MANDO y ya no se muestra." };
}

export async function disconnectWhatsapp(): Promise<WhatsappConfigState> {
  try {
    const supabase = await db();
    const { error } = await supabase.rpc("disconnect_whatsapp");
    if (error) throw error;
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message: "WhatsApp desconectado. Los códigos vuelven a llegar solo por correo." };
}
