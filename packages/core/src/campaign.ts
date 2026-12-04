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

// ---------------------------------------------------------------------------------------------------------------
// Decisión 132: campaña → acciones → puntos. Una acción tiene nombre, rango (desde / hasta) y día central con su hora;
// ocurre en uno o varios puntos de activación (ciudad, locación y responsable). Cada punto nace como un evento completo.

export const CAMPAIGN_MAX_ACTIONS = 24;
export const ACTION_MAX_POINTS = 20;

export type CampaignPointInput = { ciudad: string; lugar: string; responsable: string };
export type CampaignActionInput = {
  nombre: string;
  desde: string;
  hasta: string;
  /** Día central (AAAA-MM-DD): ahí se arma el minuto a minuto de cada punto. */
  central: string;
  hora: string;
  puntos: CampaignPointInput[];
};

export const emptyPoint = (from?: CampaignPointInput): CampaignPointInput => ({
  ciudad: from?.ciudad ?? "",
  lugar: "",
  responsable: "",
});

/** Una acción nueva: vacía, o empezando el día después de la anterior y con sus mismas ciudades. */
export function nextAction(prev?: CampaignActionInput): CampaignActionInput {
  if (!prev) return { nombre: "", desde: "", hasta: "", central: "", hora: "10:00", puntos: [emptyPoint()] };
  const start = prev.hasta ? addDays(prev.hasta, 1) : "";
  return {
    nombre: "",
    desde: start,
    hasta: start,
    central: start,
    hora: prev.hora || "10:00",
    puntos: prev.puntos.map((p) => ({ ciudad: p.ciudad, lugar: "", responsable: "" })),
  };
}

/** «¿En cuántos puntos?»: agranda o achica la lista sin perder lo ya escrito. */
export function resizePoints(points: readonly CampaignPointInput[], n: number): CampaignPointInput[] {
  const size = Math.max(1, Math.min(ACTION_MAX_POINTS, Math.floor(n) || 1));
  const out = points.slice(0, size);
  while (out.length < size) out.push(emptyPoint(out[out.length - 1]));
  return out;
}

/** Cambiar «desde» o «hasta» mantiene el rango en orden y el día central dentro del rango. */
export function fixRange(a: CampaignActionInput): CampaignActionInput {
  let { desde, hasta, central } = a;
  if (DAY.test(desde) && (!DAY.test(hasta) || hasta < desde)) hasta = desde;
  if (DAY.test(desde) && (!DAY.test(central) || central < desde)) central = desde;
  if (DAY.test(hasta) && DAY.test(central) && central > hasta) central = hasta;
  return { ...a, desde, hasta, central };
}

/** Cuántos días dura la acción (ambos extremos cuentan). */
export function actionDays(desde: string, hasta: string): number {
  if (!DAY.test(desde) || !DAY.test(hasta)) return 0;
  const ms = Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`);
  return ms < 0 ? 0 : Math.round(ms / 86_400_000) + 1;
}

/** Qué le falta a la lista de acciones. null = lista lista para crear. */
export function checkCampaignActions(actions: readonly CampaignActionInput[]): string | null {
  if (actions.length === 0) return "Suma al menos una acción a la campaña.";
  if (actions.length > CAMPAIGN_MAX_ACTIONS) return `Hasta ${CAMPAIGN_MAX_ACTIONS} acciones por campaña. Suma las demás después.`;
  let total = 0;
  for (const [i, a] of actions.entries()) {
    const n = i + 1;
    if (!a.nombre.trim()) return `Escribe el nombre de la acción ${n}.`;
    if (!DAY.test(a.desde) || !DAY.test(a.hasta)) return `A la acción ${n} le faltan las fechas «desde» y «hasta».`;
    if (a.hasta < a.desde) return `En la acción ${n}, «hasta» va después de «desde».`;
    if (!DAY.test(a.central) || !HOUR.test(a.hora)) return `A la acción ${n} le falta el día central o su hora.`;
    if (a.central < a.desde || a.central > a.hasta) return `El día central de la acción ${n} tiene que estar dentro de su rango.`;
    if (a.puntos.length > ACTION_MAX_POINTS) return `Hasta ${ACTION_MAX_POINTS} puntos por acción.`;
    total += Math.max(1, a.puntos.length);
  }
  if (total > CAMPAIGN_MAX_DATES) return `Hasta ${CAMPAIGN_MAX_DATES} puntos en total por campaña. Suma los demás después.`;
  return null;
}

/** Códigos hijos: la acción CP-…-A1 y el punto CP-…-A1-P2. */
export const actionCode = (campaignCode: string, position: number) => `${campaignCode}-A${position}`;
export const pointCode = (campaignCode: string, position: number, point: number) => `${actionCode(campaignCode, position)}-P${point}`;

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
