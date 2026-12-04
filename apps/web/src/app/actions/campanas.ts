"use server";

// Campañas por acciones y puntos (decisión 132): sumar una acción o un punto a una campaña ya creada.
// Los permisos los decide la base (solo el productor general de la organización).

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkCampaignActions } from "@mando/core/campaign";
import { zonedDateTimeToIso } from "@mando/core/time";

export type CampaignState = { ok: boolean; error: string | null; message?: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (fd: FormData, key: string, max = 200) => String(fd.get(key) ?? "").trim().slice(0, max);
const point = (fd: FormData) => ({
  ciudad: text(fd, "ciudad", 80),
  lugar: text(fd, "lugar", 120),
  responsable: text(fd, "responsable", 80),
});

function friendly(m: string): string {
  if (/permission denied|row-level/i.test(m)) return "No tienes permiso para hacer eso.";
  if (/add_campaign_action|add_action_point/.test(m) && /function|schema cache/i.test(m)) {
    return "Falta instalar la pieza 39 de la base (Acciones y puntos de campaña).";
  }
  return m || "Algo falló. Intenta de nuevo.";
}

/** «Sumar acción»: nombre, rango, día central con su hora y el primer punto. Copia el tipo y el brief madre. */
export async function addCampaignAction(_prev: CampaignState, formData: FormData): Promise<CampaignState> {
  const campaign = text(formData, "campana");
  if (!UUID.test(campaign)) return { ok: false, error: "Campaña desconocida." };
  const input = {
    nombre: text(formData, "nombre", 120),
    desde: text(formData, "desde", 10),
    hasta: text(formData, "hasta", 10),
    central: text(formData, "central", 10),
    hora: text(formData, "hora", 5),
    puntos: [point(formData)],
  };
  const problem = checkCampaignActions([input]);
  if (problem) return { ok: false, error: problem.replace(" de la acción 1", " de la acción").replace("la acción 1", "la acción") };
  const central = zonedDateTimeToIso(input.central, input.hora, text(formData, "zona") || "America/Lima");
  if (!central) return { ok: false, error: "Elige el día central y su hora." };
  const supabase = await createClient();
  if (!supabase) return { ok: false, error: "La app aún no está conectada a Supabase." };
  const { error } = await supabase.rpc("add_campaign_action", {
    p_campaign: campaign,
    p_action: { ...input, central },
  });
  if (error) return { ok: false, error: friendly(error.message ?? "") };
  refresh();
  return { ok: true, error: null, message: "Acción sumada. Ya está en el calendario de la campaña." };
}

/** «Sumar punto»: un punto más de activación (ciudad, locación, responsable) en una acción. */
export async function addActionPoint(_prev: CampaignState, formData: FormData): Promise<CampaignState> {
  const action = text(formData, "accion");
  if (!UUID.test(action)) return { ok: false, error: "Acción desconocida." };
  const p = point(formData);
  if (!p.ciudad && !p.lugar) return { ok: false, error: "Escribe la ciudad o la locación del punto." };
  const supabase = await createClient();
  if (!supabase) return { ok: false, error: "La app aún no está conectada a Supabase." };
  const { error } = await supabase.rpc("add_action_point", { p_action: action, p_point: p });
  if (error) return { ok: false, error: friendly(error.message ?? "") };
  refresh();
  return { ok: true, error: null, message: "Punto sumado. Entra a él para invitar a su equipo." };
}
