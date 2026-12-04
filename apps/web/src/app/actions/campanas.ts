"use server";

// Campañas con varias fechas (decisión 131): sumar una fecha a una campaña ya creada.
// Los permisos los decide la base (add_campaign_date: solo el productor general de la organización).

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { zonedDateTimeToIso } from "@mando/core/time";

export type CampaignState = { ok: boolean; error: string | null; message?: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();

export async function addCampaignDate(_prev: CampaignState, formData: FormData): Promise<CampaignState> {
  const campaign = text(formData, "campana");
  if (!UUID.test(campaign)) return { ok: false, error: "Campaña desconocida." };
  const key = zonedDateTimeToIso(text(formData, "fecha"), text(formData, "hora"), text(formData, "zona") || "America/Lima");
  if (!key) return { ok: false, error: "Elige el día y la hora de la nueva fecha." };
  const supabase = await createClient();
  if (!supabase) return { ok: false, error: "La app aún no está conectada a Supabase." };
  const { error } = await supabase.rpc("add_campaign_date", {
    p_campaign: campaign,
    p_key_time: key,
    p_name: text(formData, "nombre").slice(0, 60) || null,
    p_venue: text(formData, "lugar").slice(0, 120) || null,
  });
  if (error) {
    const m = error.message ?? "";
    return { ok: false, error: /permission denied|row-level/i.test(m) ? "No tienes permiso para hacer eso." : m || "Algo falló. Intenta de nuevo." };
  }
  refresh();
  return { ok: true, error: null, message: "Fecha sumada. Ya está en el calendario de la campaña." };
}
