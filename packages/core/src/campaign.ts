// Campañas con varias fechas (decisión 131).
// Una campaña junta varias fechas bajo una misma marca (feria de varios días, semanas o un mes de acciones).
// Cada fecha es un evento completo; aquí vive la lógica común: armar la lista de fechas y el resumen.

import type { EventStatus } from "./labels";

export const CAMPAIGN_MAX_DATES = 60;

/** Una fecha tal como se escribe en la pantalla: día y hora en la hora del evento, nombre y lugar opcionales. */
export type CampaignDateInput = { fecha: string; hora: string; nombre: string; lugar: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HOUR = /^\d{2}:\d{2}$/;

/** Suma días a una fecha AAAA-MM-DD sin tocar la hora ni la zona. */
export function addDays(fecha: string, days: number): string {
  if (!DAY.test(fecha)) return "";
  const [y, m, d] = fecha.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** La fecha siguiente a la última: un día después, a la misma hora y en el mismo lugar. */
export function nextDate(prev: CampaignDateInput | undefined, step = 1): CampaignDateInput {
  if (!prev) return { fecha: "", hora: "10:00", nombre: "", lugar: "" };
  return { fecha: prev.fecha ? addDays(prev.fecha, step) : "", hora: prev.hora || "10:00", nombre: "", lugar: prev.lugar };
}

/** «Repetir»: n fechas desde el día de inicio, cada día o cada semana, a la misma hora. */
export function repeatDates(start: string, hora: string, count: number, every: "dia" | "semana"): CampaignDateInput[] {
  const n = Math.max(1, Math.min(CAMPAIGN_MAX_DATES, Math.floor(count) || 1));
  const step = every === "semana" ? 7 : 1;
  return Array.from({ length: n }, (_, i) => ({
    fecha: DAY.test(start) ? addDays(start, i * step) : "",
    hora: HOUR.test(hora) ? hora : "10:00",
    nombre: every === "dia" ? `Día ${i + 1}` : `Semana ${i + 1}`,
    lugar: "",
  }));
}

/** Qué le falta a la lista de fechas. null = lista lista para crear. */
export function checkCampaignDates(dates: readonly CampaignDateInput[]): string | null {
  if (dates.length === 0) return "Suma al menos una fecha a la campaña.";
  if (dates.length > CAMPAIGN_MAX_DATES) return `Hasta ${CAMPAIGN_MAX_DATES} fechas por campaña. Suma las demás después.`;
  for (const [i, d] of dates.entries()) {
    if (!DAY.test(d.fecha) || !HOUR.test(d.hora)) return `A la fecha ${i + 1} le falta el día o la hora.`;
  }
  return null;
}

export type CampaignEvent = { id: string; status: EventStatus; startsAt: string | null; archived: boolean; openAlerts: number };

export type CampaignSummary = {
  total: number;
  planned: number;
  live: number;
  closed: number;
  openAlerts: number;
  first: string | null;
  last: string | null;
  /** La próxima fecha que no ha cerrado (en vivo o por venir). */
  nextId: string | null;
  /** Cuánto de la campaña ya cerró, de 0 a 100. */
  progress: number;
};

/** Resumen de la campaña: cuántas fechas, en qué estado, alertas abiertas y avance. La papelera no cuenta. */
export function summarizeCampaign(events: readonly CampaignEvent[], now = new Date()): CampaignSummary {
  const active = events.filter((e) => !e.archived);
  const byTime = [...active].sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  const count = (s: EventStatus) => active.filter((e) => e.status === s).length;
  const closed = count("closed");
  const live = active.find((e) => e.status === "live");
  const upcoming = byTime.find((e) => e.status !== "closed" && (e.startsAt ?? "") >= now.toISOString());
  const pending = byTime.find((e) => e.status !== "closed");
  return {
    total: active.length,
    planned: active.length - closed - count("live"),
    live: count("live"),
    closed,
    openAlerts: active.reduce((n, e) => n + e.openAlerts, 0),
    first: byTime[0]?.startsAt ?? null,
    last: byTime[byTime.length - 1]?.startsAt ?? null,
    nextId: (live ?? upcoming ?? pending)?.id ?? null,
    progress: active.length ? Math.round((closed / active.length) * 100) : 0,
  };
}
