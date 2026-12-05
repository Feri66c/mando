// Mando Cliente (decisión 147): la vitrina en vivo que el productor general entrega al cliente.
// Todo sale de una sola lectura (`client_view`), que usan el cliente y el backend («Ver como cliente»).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ElementStatus } from "./planning";
import { planningPercent } from "./planning";

export type BoardColumn = "cumplido" | "proceso" | "consulta";
export type BoardLight = "verde" | "ambar" | "naranja" | "hielo";
export type BoardCard = { id: string; title: string; detail: string | null; column: BoardColumn; light: BoardLight };

export const BOARD_COLUMNS: { key: BoardColumn; label: string }[] = [
  { key: "cumplido", label: "Se cumplió" },
  { key: "proceso", label: "En proceso" },
  { key: "consulta", label: "En consulta" },
];

export const LIGHT_LABEL: Record<BoardLight, string> = {
  verde: "Listo",
  ambar: "Avanzando",
  naranja: "Con ajuste",
  hielo: "Esperando respuesta",
};

/** Nombres para el cliente: sin jerga técnica y sin montos. El presupuesto no sale en el tablero. */
const CLIENT_NAMES: Record<string, string> = {
  legal: "Permisos y documentos",
  personal: "Equipo en campo",
  tecnico: "Técnica y montaje",
  aprobaciones: "Tus aprobaciones",
};

export type ClientMilestone = { id: string; title: string; status: string; startsAt: string; endsAt: string };
export type ClientPhoto = { id: string; kind: string; filePath: string; url: string | null; caption: string | null; stage: "antes" | "despues" | null; at: string };
export type ClientLogEntry = { id: number; at: string; text: string; picked: boolean };
export type ClientNoticeRow = { id: string; kind: "ok" | "observation" | "unconfirmed"; body: string; at: string };
export type RequestStatus = "open" | "acknowledged" | "resolved";
export type ClientRequest = {
  id: string;
  kind: "mensaje" | "referencia";
  body: string;
  filePath: string | null;
  fileName: string | null;
  fileUrl: string | null;
  link: string | null;
  at: string;
  status: RequestStatus;
  by: string | null;
};

export type ClientView = {
  preview: boolean;
  event: { name: string; status: string; startsAt: string | null; endsAt: string | null; timezone: string; headline: string | null; createdAt: string };
  planning: ElementStatus[];
  milestones: ClientMilestone[];
  route: { total: number; done: number };
  photos: ClientPhoto[];
  log: ClientLogEntry[];
  notices: ClientNoticeRow[];
  requests: ClientRequest[];
  photoCount: number;
};

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  open: "Recibido",
  acknowledged: "En atención",
  resolved: "Resuelto",
};

/** El tablero tipo Monday: piezas de la planificación (sin presupuesto), hitos y lo que el cliente pidió. */
export function buildBoard(view: Pick<ClientView, "planning" | "milestones" | "requests">): BoardCard[] {
  const cards: BoardCard[] = [];
  for (const el of view.planning) {
    const title = CLIENT_NAMES[el.key];
    if (!title) continue;
    if (el.ready) {
      cards.push({ id: `p-${el.key}`, title, detail: null, column: "cumplido", light: "verde" });
    } else if (el.key === "aprobaciones") {
      // Lo que falta aquí depende del cliente: queda «en consulta».
      cards.push({ id: `p-${el.key}`, title, detail: `${el.done} de ${Math.max(el.total, 1)} aprobados`, column: "consulta", light: "hielo" });
    } else {
      cards.push({ id: `p-${el.key}`, title, detail: `${Math.min(el.done, el.total)} de ${Math.max(el.total, 1)} listos`, column: "proceso", light: "ambar" });
    }
  }
  for (const m of view.milestones) {
    if (m.status === "done") cards.push({ id: `m-${m.id}`, title: m.title, detail: null, column: "cumplido", light: "verde" });
    else
      cards.push({
        id: `m-${m.id}`,
        title: m.title,
        detail: m.status === "in_progress" ? "En curso ahora" : null,
        column: "proceso",
        light: m.status === "at_risk" || m.status === "moved" ? "naranja" : "ambar",
      });
  }
  for (const r of view.requests) {
    if (r.status === "resolved") continue;
    cards.push({
      id: `r-${r.id}`,
      title: r.body.length > 70 ? `${r.body.slice(0, 69)}…` : r.body,
      detail: `Tu pedido · ${REQUEST_STATUS_LABEL[r.status]}`,
      column: "consulta",
      light: "hielo",
    });
  }
  return cards;
}

/** Avance general en porcentaje: la planificación antes del evento; la hoja de ruta el día del evento. */
export function overallPercent(view: Pick<ClientView, "event" | "planning" | "route">): number {
  if (view.event.status === "closed") return 100;
  if (view.event.status === "live" && view.route.total > 0) return Math.round((view.route.done / view.route.total) * 100);
  return planningPercent(view.planning);
}

/** La frase de la portada. Si el backend escribió una, manda esa. */
export function clientHeadline(view: Pick<ClientView, "event" | "planning" | "route" | "requests" | "milestones">): string {
  if (view.event.headline) return view.event.headline;
  const pct = overallPercent(view);
  if (view.event.status === "closed") return "Evento cumplido. Gracias por confiar en nosotros.";
  const atRisk = view.milestones.some((m) => m.status === "at_risk");
  const waiting = view.planning.some((p) => p.key === "aprobaciones" && !p.ready);
  const tail = atRisk ? "estamos ajustando un detalle" : waiting ? "esperamos tus aprobaciones" : "todo en orden";
  if (view.event.status === "live") return `En vivo · ${pct} % del programa cumplido, ${tail}.`;
  return `Preparación ${pct} %, ${tail}.`;
}

/** Cuenta regresiva en palabras: «Faltan 3 días», «Faltan 5 h 20 min», «Empezó». */
export function countdown(startsAt: string | null, now: Date = new Date()): { label: string; days: number; hours: number; minutes: number } | null {
  if (!startsAt) return null;
  const ms = new Date(startsAt).getTime() - now.getTime();
  if (Number.isNaN(ms)) return null;
  if (ms <= 0) return { label: "Empezó", days: 0, hours: 0, minutes: 0 };
  const minutesTotal = Math.floor(ms / 60000);
  const days = Math.floor(minutesTotal / 1440);
  const hours = Math.floor((minutesTotal % 1440) / 60);
  const minutes = minutesTotal % 60;
  const label = days >= 1 ? `Faltan ${days} ${days === 1 ? "día" : "días"}` : `Faltan ${hours} h ${minutes} min`;
  return { label, days, hours, minutes };
}

/** Ruta del archivo de referencia del cliente en el cubo privado: <evento>/cliente/<id>-<nombre limpio>. */
export function clientFilePath(eventId: string, fileId: string, fileName: string): string {
  const clean = fileName
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(-80);
  return `${eventId}/cliente/${fileId}-${clean || "archivo"}`;
}

export const MAX_CLIENT_FILE_BYTES = 20 * 1024 * 1024;

type Raw = Record<string, unknown>;
const arr = (v: unknown): Raw[] => (Array.isArray(v) ? (v as Raw[]) : []);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Convierte la respuesta de `client_view` (sin enlaces firmados). */
export function parseClientView(raw: unknown): ClientView {
  const r = (raw ?? {}) as Raw;
  const ev = (r.event ?? {}) as Raw;
  const route = (r.route ?? {}) as Raw;
  return {
    preview: r.preview === true,
    event: {
      name: String(ev.name ?? ""),
      status: String(ev.status ?? "draft"),
      startsAt: str(ev.starts_at),
      endsAt: str(ev.ends_at),
      timezone: str(ev.timezone) ?? "America/Lima",
      headline: str(ev.headline),
      createdAt: String(ev.created_at ?? ""),
    },
    planning: arr(r.planning).map((p) => ({
      key: String(p.key),
      ready: p.ready === true,
      done: Number(p.done ?? 0),
      total: Number(p.total ?? 0),
      missing: Array.isArray(p.missing) ? (p.missing as string[]) : [],
    })),
    milestones: arr(r.milestones).map((m) => ({ id: String(m.id), title: String(m.title), status: String(m.status), startsAt: String(m.starts_at), endsAt: String(m.ends_at) })),
    route: { total: Number(route.total ?? 0), done: Number(route.done ?? 0) },
    photos: arr(r.photos).map((p) => ({
      id: String(p.id),
      kind: String(p.kind),
      filePath: String(p.file_path),
      url: null,
      caption: str(p.caption),
      stage: p.stage === "antes" || p.stage === "despues" ? p.stage : null,
      at: String(p.at),
    })),
    log: arr(r.log).map((l) => ({ id: Number(l.id), at: String(l.at), text: String(l.text), picked: l.picked === true })),
    notices: arr(r.notices).map((n) => ({ id: String(n.id), kind: (n.kind as ClientNoticeRow["kind"]) ?? "ok", body: String(n.body), at: String(n.at) })),
    requests: arr(r.requests).map((q) => ({
      id: String(q.id),
      kind: q.kind === "referencia" ? "referencia" : "mensaje",
      body: String(q.body),
      filePath: str(q.file_path),
      fileName: str(q.file_name),
      fileUrl: null,
      link: str(q.link),
      at: String(q.at),
      status: q.status === "acknowledged" || q.status === "resolved" ? q.status : "open",
      by: str(q.by),
    })),
    photoCount: Number(r.photo_count ?? 0),
  };
}

/** Lee la vista del cliente y firma por una hora las fotos y los archivos que adjuntó. Null si no hay permiso o falta la pieza 46. */
export async function fetchClientView(client: SupabaseClient, eventId: string): Promise<ClientView | null> {
  const { data, error } = await client.rpc("client_view", { p_event: eventId });
  if (error || !data) return null;
  const view = parseClientView(data);
  const paths = [...view.photos.map((p) => p.filePath), ...view.requests.map((q) => q.filePath).filter((p): p is string => Boolean(p))];
  if (paths.length > 0) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrls(paths, 60 * 60);
    const urls = new Map<string, string>();
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
    for (const p of view.photos) p.url = urls.get(p.filePath) ?? null;
    for (const q of view.requests) q.fileUrl = q.filePath ? (urls.get(q.filePath) ?? null) : null;
  }
  return view;
}
