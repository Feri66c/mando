import type { DocState, ElementStatus } from "./planning";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CriticalityConfig } from "./criticality";
import type { Talent } from "./talents";
import { EXPERIENCE_TOLERANCE_MIN, type ChangeOrigin, type ExperienceData, type MinuteRow, type MomentTag } from "./experience";
import { isVisibility, type AccessRow, type BrandKind, type ChainMember, type EmergencyKind, type EmergencyWindow, type RequestStatus, type Visibility } from "./command";
import {
  fallbackPhase,
  isEventPhase,
  isEventRole,
  type AlertStatus,
  type EventPhase,
  type CommitmentOutcome,
  type EventRole,
  type EventStatus,
  type EvidenceKind,
  type ItemStatus,
  type MomentStatus,
} from "./labels";

// Lecturas compartidas por la web y la app. Cada función recibe el cliente de Supabase con la sesión
// de la persona: la base de datos decide qué filas devuelve (seguridad por fila), no esta capa.
// Las escrituras van siempre por las funciones del servidor (rpc), nunca por update directo.

export type CurrentUser = { id: string; email: string | null; fullName: string };

export type MyEvent = {
  id: string;
  name: string;
  eventType: string | null;
  clientName: string | null;
  venueName: string | null;
  timezone: string;
  startsAt: string | null;
  endsAt: string | null;
  status: EventStatus;
  role: EventRole;
  title: string | null;
  /** Clave de la plantilla del tipo de evento (sampling, feria...) y su tamaño. */
  kind: string | null;
  tier: string | null;
  /** Nivel en la jerarquía: 1 productor general … 4 técnicos y proveedores. El cliente no tiene. */
  level: number | null;
  /** Cuándo vio la bienvenida y tomó el mando. null = todavía no. */
  welcomedAt: string | null;
  /** Cuándo aceptó su cargo. Quien ya tomó el mando, ya aceptó. */
  acceptedAt: string | null;
  /** Qué ve dentro del evento (decisión 60): todo, solo su área o solo lo suyo. El cliente no tiene. */
  visibility: Visibility | null;
  /** Directo, de agencia o tercerizado (decisión 62), y el nombre de la agencia si la hay. */
  modality: string;
  agencyName: string | null;
  /** Mi orden (decisión 100): 1 alta, 2 media, 3 baja. Y si lo oculté de mi lista. */
  priority: 1 | 2 | 3;
  hiddenAt: string | null;
  /** Bloqueado por el backend: por crisis o por actualización. Nadie más del equipo entra. */
  blockedAt: string | null;
  blockedReason: "crisis" | "actualizacion" | null;
  blockedNote: string | null;
  /** En la papelera: no aparece en la lista de nadie; el backend lo puede restaurar. */
  archivedAt: string | null;
  archivedReason: string | null;
  /** Fase única del evento (decisión 101) y, si está en planificación, lo que falta. */
  phase: EventPhase;
  phaseMissing: string | null;
};

export type RouteItem = {
  id: string;
  title: string;
  areaId: string | null;
  areaName: string | null;
  areaOrder: number;
  plannedStart: string;
  plannedEnd: string;
  currentStart: string;
  currentEnd: string;
  actualStart: string | null;
  actualEnd: string | null;
  status: ItemStatus;
  isMilestone: boolean;
  /** Lo que la productora estima que toma, en minutos (decisión 34). */
  estimatedMinutes: number | null;
  visibleToViewer: boolean;
  ownerName: string | null;
  providerName: string | null;
  providerPhone: string | null;
};

/** Nombre para mostrar de la persona con sesión. */
export async function fetchProfileName(client: SupabaseClient, userId: string, fallback: string): Promise<string> {
  const { data } = await client.from("profiles").select("full_name").eq("id", userId).maybeSingle();
  return (data?.full_name as string | undefined) ?? fallback;
}

type EventRow = {
  id: string;
  name: string;
  event_type: string | null;
  client_name: string | null;
  venue_name: string | null;
  timezone: string;
  starts_at: string | null;
  ends_at: string | null;
  status: EventStatus;
  kind: string | null;
  tier: string | null;
  modality: string | null;
  agency_name: string | null;
  blocked_at?: string | null;
  blocked_reason?: string | null;
  blocked_note?: string | null;
  archived_at?: string | null;
  archived_reason?: string | null;
};

const EVENT_COLUMNS =
  "id, name, event_type, client_name, venue_name, timezone, starts_at, ends_at, status, kind, tier, modality, agency_name, blocked_at, blocked_reason, blocked_note, archived_at, archived_reason";

function toMyEvent(
  e: EventRow,
  role: EventRole,
  title: string | null,
  level: number | null,
  welcomedAt: string | null,
  acceptedAt: string | null = null,
  visibility: string | null = null,
  priority: number | null = null,
  hiddenAt: string | null = null,
): MyEvent {
  return {
    id: e.id,
    name: e.name,
    eventType: e.event_type,
    clientName: e.client_name,
    venueName: e.venue_name,
    timezone: e.timezone,
    startsAt: e.starts_at,
    endsAt: e.ends_at,
    status: e.status,
    role,
    title,
    kind: e.kind,
    tier: e.tier,
    level,
    welcomedAt,
    acceptedAt: acceptedAt ?? welcomedAt,
    visibility: role === "viewer" ? null : visibility && isVisibility(visibility) ? visibility : "completa",
    modality: e.modality ?? "directo",
    agencyName: e.agency_name,
    priority: priority === 1 || priority === 3 ? priority : 2,
    hiddenAt,
    blockedAt: e.blocked_at ?? null,
    blockedReason: e.blocked_reason === "crisis" || e.blocked_reason === "actualizacion" ? e.blocked_reason : null,
    blockedNote: e.blocked_note ?? null,
    archivedAt: e.archived_at ?? null,
    archivedReason: e.archived_reason ?? null,
    phase: fallbackPhase({ status: e.status, blockedAt: e.blocked_at ?? null, archivedAt: e.archived_at ?? null }),
    phaseMissing: null,
  };
}

/** Orden de «Mis eventos»: primero mi prioridad (alta arriba), después el más próximo. */
export function compareMyEvents(a: MyEvent, b: MyEvent): number {
  return a.priority - b.priority || (a.startsAt ?? "9999").localeCompare(b.startsAt ?? "9999");
}

/** «Mis eventos»: los eventos donde la persona es miembro, con su rol en cada uno. */
export async function fetchMyEvents(client: SupabaseClient, userId: string): Promise<MyEvent[]> {
  // Primero la base pone al día el estado de mis eventos (en vivo a su hora, cerrado 12 h después) y dice su fase.
  // Si la pieza 30 aún no está instalada, se sigue con la fase deducida del estado guardado.
  const phases = new Map<string, { phase: EventPhase; missing: string | null }>();
  const { data: phaseRows, error: phaseError } = await client.rpc("my_event_phases");
  if (!phaseError && Array.isArray(phaseRows)) {
    for (const r of phaseRows as { event_id: string; phase: string; missing: string | null }[]) {
      if (isEventPhase(r.phase)) phases.set(r.event_id, { phase: r.phase, missing: r.missing ?? null });
    }
  }
  const { data, error } = await client
    .from("event_members")
    .select(`role, title, level, welcomed_at, accepted_at, visibility, priority, hidden_at, events (${EVENT_COLUMNS})`)
    .eq("profile_id", userId);
  if (error) throw new Error(`No se pudieron leer tus eventos: ${error.message}`);

  return (data ?? [])
    .map((row) => {
      const event = (Array.isArray(row.events) ? row.events[0] : row.events) as EventRow | null;
      if (!event || !isEventRole(row.role)) return null;
      return toMyEvent(
        event,
        row.role,
        row.title as string | null,
        row.level as number | null,
        row.welcomed_at as string | null,
        row.accepted_at as string | null,
        row.visibility as string | null,
        row.priority as number | null,
        row.hidden_at as string | null,
      );
    })
    .map((e) => {
      const p = e && phases.get(e.id);
      return e && p ? { ...e, phase: p.phase, phaseMissing: p.missing } : e;
    })
    .filter((e): e is MyEvent => e !== null)
    .sort(compareMyEvents);
}

/** Hoja de ruta del evento, tal como la base de datos permite verla a esta persona. */
export async function fetchRouteItems(client: SupabaseClient, eventId: string): Promise<RouteItem[]> {
  const { data, error } = await client
    .from("route_items")
    .select(
      `id, title, area_id, planned_start, planned_end, current_start, current_end, actual_start, actual_end,
       status, is_milestone, visible_to_viewer, estimated_minutes,
       areas (name, sort_order), owner:profiles!route_items_owner_id_fkey (full_name), providers (name, phone)`,
    )
    .eq("event_id", eventId)
    .order("current_start", { ascending: true })
    .order("sort_order", { ascending: true });
  if (error) throw new Error(`No se pudo leer la hoja de ruta: ${error.message}`);
  return (data ?? []).map(toRouteItem);
}

function first<T>(value: T | T[] | null | undefined): T | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toRouteItem(r: any): RouteItem {
  const area = first(r.areas) as { name: string; sort_order: number } | null;
  const owner = first(r.owner) as { full_name: string | null } | null;
  const provider = first(r.providers) as { name: string; phone: string | null } | null;
  return {
    id: r.id,
    title: r.title,
    areaId: r.area_id ?? null,
    areaName: area?.name ?? null,
    areaOrder: area?.sort_order ?? 999,
    plannedStart: r.planned_start,
    plannedEnd: r.planned_end,
    currentStart: r.current_start,
    currentEnd: r.current_end,
    actualStart: r.actual_start ?? null,
    actualEnd: r.actual_end ?? null,
    status: r.status,
    isMilestone: Boolean(r.is_milestone),
    estimatedMinutes: r.estimated_minutes ?? null,
    visibleToViewer: Boolean(r.visible_to_viewer),
    ownerName: owner?.full_name ?? null,
    providerName: provider?.name ?? null,
    providerPhone: provider?.phone ?? null,
  };
}

/** Escala de criticidad del evento (copia de config/criticidad.json guardada en el evento). */
export async function fetchCriticality(client: SupabaseClient, eventId: string): Promise<CriticalityConfig | null> {
  const { data } = await client.from("events").select("criticality_config").eq("id", eventId).maybeSingle();
  return (data?.criticality_config ?? null) as CriticalityConfig | null;
}

export type LogEntry = {
  id: number;
  at: string;
  kind: string;
  level: number | null;
  summary: string;
  visibleToViewer: boolean;
  actorName: string | null;
};

/** Bitácora, de la más reciente a la más antigua. */
export async function fetchLog(client: SupabaseClient, eventId: string, limit = 100): Promise<LogEntry[]> {
  const { data, error } = await client
    .from("log_entries")
    .select("id, at, kind, level, summary, visible_to_viewer, actor:profiles!log_entries_actor_id_fkey (full_name)")
    .eq("event_id", eventId)
    .order("id", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`No se pudo leer la bitácora: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: Number(r.id),
    at: r.at as string,
    kind: r.kind as string,
    level: (r.level as number | null) ?? null,
    summary: r.summary as string,
    visibleToViewer: Boolean(r.visible_to_viewer),
    actorName: (first(r.actor) as { full_name: string | null } | null)?.full_name ?? null,
  }));
}

export type Alert = {
  id: string;
  level: number;
  ruleKey: string | null;
  title: string;
  detail: string | null;
  status: AlertStatus;
  visibleToViewer: boolean;
  raisedAt: string;
  resolvedAt: string | null;
  entityType: string | null;
  entityId: string | null;
};

export async function fetchAlerts(client: SupabaseClient, eventId: string): Promise<Alert[]> {
  const { data, error } = await client
    .from("alerts")
    .select("id, level, rule_key, title, detail, status, visible_to_viewer, raised_at, resolved_at, entity_type, entity_id")
    .eq("event_id", eventId)
    .order("raised_at", { ascending: false });
  if (error) throw new Error(`No se pudieron leer las alertas: ${error.message}`);
  const order: Record<AlertStatus, number> = { open: 0, acknowledged: 1, resolved: 2 };
  return (data ?? [])
    .map((a) => ({
      id: a.id as string,
      level: a.level as number,
      ruleKey: (a.rule_key as string | null) ?? null,
      title: a.title as string,
      detail: (a.detail as string | null) ?? null,
      status: a.status as AlertStatus,
      visibleToViewer: Boolean(a.visible_to_viewer),
      raisedAt: a.raised_at as string,
      resolvedAt: (a.resolved_at as string | null) ?? null,
      entityType: (a.entity_type as string | null) ?? null,
      entityId: (a.entity_id as string | null) ?? null,
    }))
    .sort((a, b) => order[a.status] - order[b.status] || b.level - a.level || b.raisedAt.localeCompare(a.raisedAt));
}

export type Moment = {
  id: string;
  title: string;
  status: MomentStatus;
  level: number;
  templateKey: string | null;
  routeItemId: string | null;
  routeItemTitle: string | null;
  openedAt: string | null;
  resolvedAt: string | null;
  resolution: string | null;
};

export type MomentCheck = { id: string; question: string; answer: string | null; answeredAt: string | null };
export type Commitment = {
  id: string;
  label: string;
  promised: string;
  found: string | null;
  outcome: CommitmentOutcome | null;
  checkedAt: string | null;
};

const MOMENT_COLUMNS =
  "id, title, status, level, template_key, route_item_id, opened_at, resolved_at, resolution, route_items (title)";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toMoment(m: any): Moment {
  return {
    id: m.id,
    title: m.title,
    status: m.status,
    level: m.level,
    templateKey: m.template_key ?? null,
    routeItemId: m.route_item_id ?? null,
    routeItemTitle: (first(m.route_items) as { title: string } | null)?.title ?? null,
    openedAt: m.opened_at ?? null,
    resolvedAt: m.resolved_at ?? null,
    resolution: m.resolution ?? null,
  };
}

/** Momentos críticos del evento (solo el equipo los ve; para el cliente la lista llega vacía). */
export async function fetchMoments(client: SupabaseClient, eventId: string): Promise<Moment[]> {
  const { data, error } = await client.from("critical_moments").select(MOMENT_COLUMNS).eq("event_id", eventId);
  if (error) throw new Error(`No se pudieron leer los momentos críticos: ${error.message}`);
  const order: Record<MomentStatus, number> = { open: 0, escalated: 0, scheduled: 1, resolved: 2 };
  return (data ?? []).map(toMoment).sort((a, b) => order[a.status] - order[b.status] || b.level - a.level);
}

export async function fetchMomentDetail(client: SupabaseClient, eventId: string, momentId: string) {
  const { data, error } = await client
    .from("critical_moments")
    .select(`${MOMENT_COLUMNS}, moment_checks (id, question, answer_text, answered_at, sort_order),
             commitments (id, item_label, promised, found, outcome, checked_at)`)
    .eq("event_id", eventId)
    .eq("id", momentId)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer el momento crítico: ${error.message}`);
  if (!data) return null;
  type CheckRow = { id: string; question: string; answer_text: string | null; answered_at: string | null; sort_order: number };
  type CommitmentRow = { id: string; item_label: string; promised: string; found: string | null; outcome: CommitmentOutcome | null; checked_at: string | null };
  const checks = ((data.moment_checks ?? []) as CheckRow[])
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((c) => ({ id: c.id, question: c.question, answer: c.answer_text, answeredAt: c.answered_at }));
  const commitments = ((data.commitments ?? []) as CommitmentRow[])
    .sort((a, b) => a.item_label.localeCompare(b.item_label))
    .map((c) => ({ id: c.id, label: c.item_label, promised: c.promised, found: c.found, outcome: c.outcome, checkedAt: c.checked_at }));
  return { moment: toMoment(data), checks, commitments };
}

export type Evidence = {
  id: string;
  kind: EvidenceKind;
  note: string | null;
  filePath: string | null;
  url: string | null;
  sha256: string | null;
  capturedAt: string;
  receivedAt: string;
  visibleToViewer: boolean;
  routeItemId: string | null;
  momentId: string | null;
  /** Momento wow o eventualidad, si se marcó así (decisión 67). */
  tag: MomentTag | null;
};

/** Evidencias con enlaces firmados de corta duración (los archivos son privados). */
export async function fetchEvidences(
  client: SupabaseClient,
  eventId: string,
  filter: { routeItemId?: string; momentId?: string; tagged?: boolean } = {},
): Promise<Evidence[]> {
  let query = client
    .from("evidences")
    .select("id, kind, note, file_path, sha256, captured_at, received_at, visible_to_viewer, route_item_id, moment_id, tag")
    .eq("event_id", eventId)
    .order("received_at", { ascending: false })
    .limit(60);
  if (filter.routeItemId) query = query.eq("route_item_id", filter.routeItemId);
  if (filter.momentId) query = query.eq("moment_id", filter.momentId);
  if (filter.tagged) query = query.not("tag", "is", null);
  const { data, error } = await query;
  if (error) throw new Error(`No se pudieron leer las evidencias: ${error.message}`);
  const rows = data ?? [];
  const paths = rows.map((r) => r.file_path as string | null).filter((p): p is string => Boolean(p));
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrls(paths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return rows.map((r) => ({
    id: r.id as string,
    kind: r.kind as EvidenceKind,
    note: (r.note as string | null) ?? null,
    filePath: (r.file_path as string | null) ?? null,
    url: r.file_path ? (urls.get(r.file_path as string) ?? null) : null,
    sha256: (r.sha256 as string | null) ?? null,
    capturedAt: r.captured_at as string,
    receivedAt: r.received_at as string,
    visibleToViewer: Boolean(r.visible_to_viewer),
    routeItemId: (r.route_item_id as string | null) ?? null,
    momentId: (r.moment_id as string | null) ?? null,
    tag: (r.tag as MomentTag | null) ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Panel del productor general: equipo, invitaciones y plantilla del evento
// ---------------------------------------------------------------------------

export type TeamMember = {
  profileId: string;
  fullName: string;
  role: EventRole;
  title: string | null;
  level: number | null;
  welcomedAt: string | null;
};

export type Invitation = {
  id: string;
  email: string;
  fullName: string;
  role: EventRole;
  title: string;
  level: number | null;
  createdAt: string;
};

/** Organizaciones donde la persona es productor general (administra y puede crear eventos). */
export async function fetchAdminOrgs(client: SupabaseClient, userId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await client
    .from("organization_members")
    .select("organization_id, is_admin, organizations (name)")
    .eq("profile_id", userId)
    .eq("is_admin", true);
  if (error) throw new Error(`No se pudo leer tu organización: ${error.message}`);
  return (data ?? []).map((row) => {
    const org = first(row.organizations) as { name: string } | null;
    return { id: row.organization_id as string, name: org?.name ?? "Organización" };
  });
}

/** Equipo del evento, ordenado por jerarquía. El cliente va al final. */
export async function fetchTeam(client: SupabaseClient, eventId: string): Promise<TeamMember[]> {
  const { data, error } = await client
    .from("event_members")
    .select("profile_id, role, title, level, welcomed_at, profiles!event_members_profile_id_fkey (full_name)")
    .eq("event_id", eventId);
  if (error) throw new Error(`No se pudo leer el equipo: ${error.message}`);
  return (data ?? [])
    .filter((row) => isEventRole(row.role))
    .map((row) => {
      const profile = first(row.profiles) as { full_name: string | null } | null;
      return {
        profileId: row.profile_id as string,
        fullName: profile?.full_name ?? "Sin nombre",
        role: row.role as EventRole,
        title: row.title as string | null,
        level: row.level as number | null,
        welcomedAt: row.welcomed_at as string | null,
      };
    })
    .sort((a, b) => (a.level ?? 9) - (b.level ?? 9) || a.fullName.localeCompare(b.fullName));
}

/** Invitaciones que todavía nadie activó. Solo las ve el productor general. */
export async function fetchPendingInvitations(client: SupabaseClient, eventId: string): Promise<Invitation[]> {
  const { data, error } = await client
    .from("invitations")
    .select("id, email, full_name, role, title, level, created_at")
    .eq("event_id", eventId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`No se pudieron leer las invitaciones: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id as string,
    email: row.email as string,
    fullName: row.full_name as string,
    role: row.role as EventRole,
    title: row.title as string,
    level: row.level as number | null,
    createdAt: row.created_at as string,
  }));
}

/** Plantilla copiada en el evento y quién lo creó (para la bienvenida). */
export async function fetchEventTemplate(
  client: SupabaseClient,
  eventId: string,
): Promise<{ template: Record<string, unknown> | null; createdByName: string | null }> {
  const { data, error } = await client
    .from("events")
    .select("template, creator:profiles!events_created_by_fkey (full_name)")
    .eq("id", eventId)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer el tipo de evento: ${error.message}`);
  const creator = first(data?.creator) as { full_name: string | null } | null;
  const template = data?.template as Record<string, unknown> | null;
  return { template: template && Object.keys(template).length > 0 ? template : null, createdByName: creator?.full_name ?? null };
}

// ---- Méritos, cierre y citados ----

export type Criterion = {
  id: string;
  kind: "no_negociable" | "hito_estrella";
  title: string;
  status: "pending" | "ok" | "failed";
  note: string | null;
  checkedAt: string | null;
};

/** No negociables e hitos estrella del evento, en su orden. */
export async function fetchCriteria(client: SupabaseClient, eventId: string): Promise<Criterion[]> {
  const { data, error } = await client
    .from("event_criteria")
    .select("id, kind, title, status, note, checked_at")
    .eq("event_id", eventId)
    .order("sort_order", { ascending: true });
  if (error) throw new Error(`No se pudieron leer los no negociables: ${error.message}`);
  return (data ?? []).map((c) => ({
    id: c.id as string,
    kind: c.kind as Criterion["kind"],
    title: c.title as string,
    status: c.status as Criterion["status"],
    note: (c.note as string | null) ?? null,
    checkedAt: (c.checked_at as string | null) ?? null,
  }));
}

export type EventSummary = {
  items_total: number;
  items_done: number;
  changes: number;
  alerts: number;
  alerts_open: number;
  evidences: number;
  guests: number;
  guests_on_time: number;
};

/** Números para la cuenta de estrellas: los mismos para el equipo y para el cliente. */
export async function fetchScoreInputs(
  client: SupabaseClient,
  eventId: string,
  minLevel = 3,
): Promise<import("./merits").ScoreInputs & { summary: EventSummary }> {
  const { data, error } = await client.rpc("event_score_inputs", { p_event: eventId, p_min_level: minLevel });
  if (error) throw new Error(`No se pudieron leer los méritos del evento: ${error.message}`);
  return data as import("./merits").ScoreInputs & { summary: EventSummary };
}

export type Closing = { closedAt: string | null; publishUrl: string | null };

export async function fetchClosing(client: SupabaseClient, eventId: string): Promise<Closing> {
  const { data, error } = await client.from("events").select("closed_at, publish_url").eq("id", eventId).maybeSingle();
  if (error) throw new Error(`No se pudo leer el cierre del evento: ${error.message}`);
  return { closedAt: (data?.closed_at as string | null) ?? null, publishUrl: (data?.publish_url as string | null) ?? null };
}

/** La valoración que dio esta persona, si ya valoró. */
export async function fetchMyRating(client: SupabaseClient, eventId: string, userId: string): Promise<{ stars: number; comment: string | null } | null> {
  const { data, error } = await client.from("event_ratings").select("stars, comment").eq("event_id", eventId).eq("profile_id", userId).maybeSingle();
  if (error) throw new Error(`No se pudo leer tu valoración: ${error.message}`);
  return data ? { stars: data.stars as number, comment: (data.comment as string | null) ?? null } : null;
}

export type Guest = {
  id: string;
  fullName: string;
  guestRole: string;
  phone: string | null;
  email: string | null;
  callAt: string;
  remindedAt: string | null;
  reminders: number;
  arrivedAt: string | null;
};

/** Citados del evento (hosts e invitados). Solo el equipo los ve. */
export async function fetchGuests(client: SupabaseClient, eventId: string): Promise<Guest[]> {
  const { data, error } = await client
    .from("event_guests")
    .select("id, full_name, guest_role, phone, email, call_at, reminded_at, reminders, arrived_at")
    .eq("event_id", eventId)
    .is("removed_at", null)
    .order("call_at", { ascending: true });
  if (error) throw new Error(`No se pudieron leer los citados: ${error.message}`);
  return (data ?? []).map((g) => ({
    id: g.id as string,
    fullName: g.full_name as string,
    guestRole: g.guest_role as string,
    phone: (g.phone as string | null) ?? null,
    email: (g.email as string | null) ?? null,
    callAt: g.call_at as string,
    remindedAt: (g.reminded_at as string | null) ?? null,
    reminders: Number(g.reminders ?? 0),
    arrivedAt: (g.arrived_at as string | null) ?? null,
  }));
}

// ---- Expediente y locación ----

export type Requirement = {
  id: string;
  key: string | null;
  category: string;
  title: string;
  mandatory: boolean;
  dueAt: string | null;
  /** Nació sin tiempo para su plazo normal: tiene 48 horas desde que se creó (decisión 104). */
  urgent: boolean;
  status: "pending" | "done" | "not_applicable";
  ownerId: string | null;
  ownerName: string | null;
  fileName: string | null;
  fileUrl: string | null;
  note: string | null;
  doneAt: string | null;
  /** Quién lo subió y cuándo lo visó bajo declaración jurada. */
  doneByName: string | null;
  swornAt: string | null;
};

/** Documentos del expediente, con enlace firmado de corta duración para los que ya tienen archivo. */
export async function fetchRequirements(client: SupabaseClient, eventId: string): Promise<Requirement[]> {
  const { data, error } = await client
    .from("event_requirements")
    .select("id, key, category, title, mandatory, due_at, urgent, status, owner_id, file_path, file_name, note, done_at, sworn_at, owner:profiles!event_requirements_owner_id_fkey (full_name), signer:profiles!event_requirements_done_by_fkey (full_name)")
    .eq("event_id", eventId)
    .order("sort_order", { ascending: true });
  if (error) throw new Error(`No se pudo leer el expediente: ${error.message}`);
  const rows = data ?? [];
  const paths = rows.map((r) => r.file_path as string | null).filter((p): p is string => Boolean(p));
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrls(paths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return rows.map((r) => ({
    id: r.id as string,
    key: (r.key as string | null) ?? null,
    category: r.category as string,
    title: r.title as string,
    mandatory: Boolean(r.mandatory),
    dueAt: (r.due_at as string | null) ?? null,
    urgent: Boolean(r.urgent),
    status: r.status as Requirement["status"],
    ownerId: (r.owner_id as string | null) ?? null,
    ownerName: (first(r.owner) as { full_name: string | null } | null)?.full_name ?? null,
    fileName: (r.file_name as string | null) ?? null,
    fileUrl: r.file_path ? (urls.get(r.file_path as string) ?? null) : null,
    note: (r.note as string | null) ?? null,
    doneAt: (r.done_at as string | null) ?? null,
    doneByName: (first(r.signer) as { full_name: string | null } | null)?.full_name ?? null,
    swornAt: (r.sworn_at as string | null) ?? null,
  }));
}

export type EventLocation = {
  meetingPoint: string | null;
  mapUrl: string | null;
  coordinator: string | null;
  coordinatorPhone: string | null;
  transportPlate: string | null;
  transportDetail: string | null;
  antecedents: string[];
  killerZones: string | null;
  blindSpots: string | null;
  updatedAt: string | null;
};

export const EMPTY_LOCATION: EventLocation = {
  meetingPoint: null,
  mapUrl: null,
  coordinator: null,
  coordinatorPhone: null,
  transportPlate: null,
  transportDetail: null,
  antecedents: [],
  killerZones: null,
  blindSpots: null,
  updatedAt: null,
};

export async function fetchLocation(client: SupabaseClient, eventId: string): Promise<EventLocation> {
  const { data, error } = await client.from("event_locations").select("*").eq("event_id", eventId).maybeSingle();
  if (error) throw new Error(`No se pudo leer la locación: ${error.message}`);
  if (!data) return EMPTY_LOCATION;
  return {
    meetingPoint: data.meeting_point ?? null,
    mapUrl: data.map_url ?? null,
    coordinator: data.coordinator ?? null,
    coordinatorPhone: data.coordinator_phone ?? null,
    transportPlate: data.transport_plate ?? null,
    transportDetail: data.transport_detail ?? null,
    antecedents: Array.isArray(data.antecedents) ? data.antecedents.map(String) : [],
    killerZones: data.killer_zones ?? null,
    blindSpots: data.blind_spots ?? null,
    updatedAt: data.updated_at ?? null,
  };
}

// ---- Aprobaciones del cliente ----

export type Approval = {
  id: string;
  group: string;
  code: string;
  name: string;
  detail: string | null;
  fileUrl: string | null;
  version: number;
  status: "pending" | "approved" | "changes_requested" | "backup" | "rejected";
  decisionNote: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  /** Mini ficha (decisión 51): edad, talla, habilidad... según config/ficha-casting.json. */
  profile: Record<string, string>;
};

/** Elementos que el cliente aprueba, con enlace firmado de corta duración para la foto. */
export async function fetchApprovals(client: SupabaseClient, eventId: string): Promise<Approval[]> {
  const { data, error } = await client
    .from("event_approvals")
    .select("id, group_key, code, name, detail, file_path, version, status, decision_note, decided_at, profile, decider:profiles!event_approvals_decided_by_fkey (full_name)")
    .eq("event_id", eventId)
    .is("removed_at", null)
    .order("code", { ascending: true });
  if (error) throw new Error(`No se pudieron leer las aprobaciones: ${error.message}`);
  const rows = data ?? [];
  const paths = rows.map((r) => r.file_path as string | null).filter((p): p is string => Boolean(p));
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrls(paths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return rows.map((r) => ({
    id: r.id as string,
    group: r.group_key as string,
    code: r.code as string,
    name: r.name as string,
    detail: (r.detail as string | null) ?? null,
    fileUrl: r.file_path ? (urls.get(r.file_path as string) ?? null) : null,
    version: Number(r.version),
    status: r.status as Approval["status"],
    decisionNote: (r.decision_note as string | null) ?? null,
    decidedAt: (r.decided_at as string | null) ?? null,
    decidedByName: (first(r.decider) as { full_name: string | null } | null)?.full_name ?? null,
    profile: cleanProfile(r.profile),
  }));
}

function cleanProfile(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([, v]) => v !== null && v !== "").map(([k, v]) => [k, String(v)]));
}

/** Grupos que este evento pide aprobar antes de empezar. */
export async function fetchApprovalGroups(client: SupabaseClient, eventId: string): Promise<string[]> {
  const { data, error } = await client.from("events").select("approval_groups").eq("id", eventId).maybeSingle();
  if (error) throw new Error(`No se pudieron leer las aprobaciones: ${error.message}`);
  return Array.isArray(data?.approval_groups) ? data.approval_groups.map(String) : [];
}

// ---- Planificación: los 5 elementos ----


/** `designMode`: el backend pausó candados y alertas automáticas para recorrer el evento (decisión 93). */
export type Planning = { gate: boolean; designMode: boolean; elements: ElementStatus[] };

export async function fetchPlanning(client: SupabaseClient, eventId: string): Promise<Planning> {
  const { data, error } = await client.rpc("planning_status", { p_event: eventId });
  if (error) throw new Error(`No se pudo leer la planificación: ${error.message}`);
  const raw = (data ?? {}) as { gate?: boolean; design_mode?: boolean; elements?: ElementStatus[] };
  return { gate: Boolean(raw.gate), designMode: raw.design_mode === true, elements: Array.isArray(raw.elements) ? raw.elements : [] };
}

export type CrewPerson = {
  id: string;
  fullName: string;
  defaultRole: string | null;
  role: string | null;
  assigned: boolean;
  photoUrl: string | null;
  docState: DocState;
  docNumber: string | null;
  docExpiresOn: string | null;
  docUrl: string | null;
  phone: string | null;
  docType: string | null;
};

/** Personal del evento y, para los niveles 1 y 2, toda la base de personas de la organización. */
export async function fetchPeopleBoard(client: SupabaseClient, eventId: string): Promise<CrewPerson[]> {
  const { data, error } = await client.rpc("event_people_board", { p_event: eventId });
  if (error) throw new Error(`No se pudo leer el personal: ${error.message}`);
  const rows = (data ?? []) as Record<string, unknown>[];
  const paths = rows.flatMap((r) => [r.photo_path, r.doc_path]).filter((p): p is string => typeof p === "string" && p.length > 0);
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrls(paths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return rows.map((r) => ({
    id: r.person_id as string,
    fullName: r.full_name as string,
    defaultRole: (r.default_role as string | null) ?? null,
    role: (r.role as string | null) ?? null,
    assigned: Boolean(r.assigned),
    photoUrl: r.photo_path ? (urls.get(r.photo_path as string) ?? null) : null,
    docState: r.doc_state as DocState,
    docNumber: (r.doc_number as string | null) ?? null,
    docExpiresOn: (r.doc_expires_on as string | null) ?? null,
    docUrl: r.doc_path ? (urls.get(r.doc_path as string) ?? null) : null,
    phone: (r.phone as string | null) ?? null,
    docType: (r.doc_type as string | null) ?? null,
  }));
}

export type TechItem = {
  id: string;
  category: string;
  title: string;
  detail: string | null;
  quantity: number;
  mandatory: boolean;
  dueHours: number | null;
  status: "pending" | "confirmed" | "not_applicable";
  /** Nombre del documento adjunto (decisión 42). */
  docName: string | null;
  /** «No aplica» pedido y esperando la revisión del backend. */
  naRequested: boolean;
  /** El backend revisó y dijo que sí aplica. */
  naRejected: boolean;
};

export async function fetchTechItems(client: SupabaseClient, eventId: string): Promise<TechItem[]> {
  const { data, error } = await client
    .from("event_tech_items")
    .select("id, category, title, detail, quantity, mandatory, due_hours, status, doc_name, na_requested_at, na_rejected_at")
    .eq("event_id", eventId)
    .order("sort_order", { ascending: true });
  if (error) throw new Error(`No se pudo leer la lista técnica: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    category: r.category as string,
    title: r.title as string,
    detail: (r.detail as string | null) ?? null,
    quantity: Number(r.quantity),
    mandatory: Boolean(r.mandatory),
    dueHours: (r.due_hours as number | null) ?? null,
    status: r.status as TechItem["status"],
    docName: (r.doc_name as string | null) ?? null,
    naRequested: Boolean(r.na_requested_at),
    naRejected: Boolean(r.na_rejected_at),
  }));
}

export type Budget = {
  total: number;
  currency: string;
  breakdownVisible: boolean;
  status: "sent" | "approved" | "changes_requested";
  decisionNote: string | null;
  decidedAt: string | null;
  lines: { id: string; title: string; conceptKey: string | null; quantity: number; unitCost: number }[];
  /** El backend abrió la opción de adicionales (decisión 43). */
  extrasOpen: boolean;
  extras: { id: string; kind: BudgetExtraKind; note: string | null; status: "requested" | "approved" | "rejected" }[];
};

export type BudgetExtraKind = "personal" | "tecnico" | "locacion" | "otro";
export const BUDGET_EXTRA_LABEL: Record<BudgetExtraKind, string> = {
  personal: "Incluye adicionales de personal",
  tecnico: "Incluye adicionales técnicos",
  locacion: "Incluye horas extra de locación",
  otro: "Otro adicional",
};

/** El presupuesto tal como la base deja verlo: null si no hay o si a esta persona no le toca ver montos. */
export async function fetchBudget(client: SupabaseClient, eventId: string): Promise<Budget | null> {
  const { data, error } = await client.from("event_budgets").select("total, currency, breakdown_visible, status, decision_note, decided_at, extras_open").eq("event_id", eventId).maybeSingle();
  if (error) throw new Error(`No se pudo leer el presupuesto: ${error.message}`);
  if (!data) return null;
  const { data: extras } = await client.from("event_budget_extras").select("id, kind, note, status").eq("event_id", eventId).order("requested_at", { ascending: true });
  const { data: lines } = await client.from("event_budget_lines").select("id, title, concept_key, quantity, unit_cost").eq("event_id", eventId).order("created_at", { ascending: true });
  return {
    total: Number(data.total),
    currency: data.currency as string,
    breakdownVisible: Boolean(data.breakdown_visible),
    status: data.status as Budget["status"],
    decisionNote: (data.decision_note as string | null) ?? null,
    decidedAt: (data.decided_at as string | null) ?? null,
    lines: (lines ?? []).map((l) => ({ id: l.id as string, title: l.title as string, conceptKey: (l.concept_key as string | null) ?? null, quantity: Number(l.quantity), unitCost: Number(l.unit_cost) })),
    extrasOpen: Boolean(data.extras_open),
    extras: (extras ?? []).map((x) => ({ id: x.id as string, kind: x.kind as BudgetExtraKind, note: (x.note as string | null) ?? null, status: x.status as "requested" | "approved" | "rejected" })),
  };
}

// ---- Encuesta de cierre (decisión 36) ----

export type MyFeedback = { kind: "learnings" | "satisfaction"; stars: number | null; items: string[]; extra: string | null };

export async function fetchMyFeedback(client: SupabaseClient, eventId: string, userId: string): Promise<MyFeedback | null> {
  const { data, error } = await client.from("event_feedback").select("kind, stars, items, extra").eq("event_id", eventId).eq("profile_id", userId).maybeSingle();
  if (error) throw new Error(`No se pudo leer tu encuesta: ${error.message}`);
  if (!data) return null;
  return { kind: data.kind as MyFeedback["kind"], stars: (data.stars as number | null) ?? null, items: (data.items as string[] | null) ?? [], extra: (data.extra as string | null) ?? null };
}

export type FeedbackRow = MyFeedback & { name: string; title: string | null };

/** Lo que dejó cada persona. Solo devuelve filas a los niveles 1 y 2. */
export async function fetchFeedbackBoard(client: SupabaseClient, eventId: string): Promise<FeedbackRow[]> {
  const { data, error } = await client.rpc("event_feedback_board", { p_event: eventId });
  if (error) throw new Error(`No se pudo leer la encuesta de cierre: ${error.message}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((data ?? []) as any[]).map((r) => ({ name: r.name, title: r.title ?? null, kind: r.kind, stars: r.stars ?? null, items: r.items ?? [], extra: r.extra ?? null }));
}


/** Brief del evento (decisión 41): el guion que carga el backend, con lo que respondió esta persona. */
export type EventBrief = {
  version: number;
  summary: string;
  objective: string | null;
  attendees: string | null;
  /** Sinopsis: lo esencial en pocas líneas, lo primero que lee cada persona. */
  synopsis: string | null;
  /** Documento adjunto del brief, con enlace firmado de corta duración. */
  documentName: string | null;
  documentUrl: string | null;
  /** Esta persona ya confirmó que está enterada de la versión vigente. */
  acked: boolean;
  /** Su última duda, si dejó alguna. */
  doubt: { id: string; question: string; status: "open" | "answered"; answer: string | null; corrected: boolean } | null;
};

export async function fetchBrief(client: SupabaseClient, eventId: string, userId: string): Promise<EventBrief | null> {
  const { data: brief } = await client.from("event_briefs").select("version, summary, objective, attendees, synopsis, document_path, document_name").eq("event_id", eventId).maybeSingle();
  if (!brief) return null;
  const documentPath = (brief.document_path as string | null) ?? null;
  const signed = documentPath ? (await client.storage.from("evidences").createSignedUrl(documentPath, 60 * 60)).data : null;
  const [{ data: ack }, { data: doubts }] = await Promise.all([
    client.from("brief_acks").select("version").eq("event_id", eventId).eq("profile_id", userId).eq("version", brief.version).maybeSingle(),
    client.from("brief_doubts").select("id, question, status, answer, corrected").eq("event_id", eventId).eq("profile_id", userId).order("created_at", { ascending: false }).limit(1),
  ]);
  const d = doubts?.[0];
  return {
    version: brief.version as number,
    summary: brief.summary as string,
    objective: (brief.objective as string | null) ?? null,
    attendees: (brief.attendees as string | null) ?? null,
    synopsis: (brief.synopsis as string | null) ?? null,
    documentName: documentPath ? ((brief.document_name as string | null) ?? "Documento del brief") : null,
    documentUrl: signed?.signedUrl ?? null,
    acked: !!ack,
    doubt: d ? { id: d.id as string, question: d.question as string, status: d.status as "open" | "answered", answer: (d.answer as string | null) ?? null, corrected: !!d.corrected } : null,
  };
}

/** Documentos complementarios del brief (decisión 89). Sin la migración 22, la lista sale vacía. Las referencias traen su nota (pieza 35). */
export type BriefDocument = { id: string; path: string; name: string; url: string | null; createdAt: string; note: string | null };

export async function fetchBriefDocuments(client: SupabaseClient, eventId: string): Promise<BriefDocument[]> {
  type Row = { id: string; path: string; name: string; created_at: string; note?: string | null };
  const withNote = await client.from("brief_documents").select("id, path, name, created_at, note").eq("event_id", eventId).order("created_at");
  const res = withNote.error ? await client.from("brief_documents").select("id, path, name, created_at").eq("event_id", eventId).order("created_at") : withNote;
  if (res.error || !res.data?.length) return [];
  const rows = res.data as Row[];
  const { data: signed } = await client.storage.from("evidences").createSignedUrls(rows.map((d) => d.path), 60 * 60);
  const urls = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  return rows.map((d) => ({ id: d.id, path: d.path, name: d.name, url: urls.get(d.path) ?? null, createdAt: d.created_at, note: d.note ?? null }));
}

/** Ficha del evento (decisiones 121 a 126). Sin la pieza 35, sale con lo que ya existía y installed = false. */
export type EventSheet = {
  installed: boolean;
  serviceCode: string | null;
  createdAt: string | null;
  address: string | null;
  point: { lat: number; lng: number } | null;
  clientTimezone: string | null;
  social: Partial<Record<"instagram" | "facebook" | "tiktok" | "linkedin", string>>;
};

/** Decisión 133: la ficha de zona que armó la IA (cruda; la pantalla la limpia con normalizeZoneSheet). */
export type EventZone = { installed: boolean; sheet: unknown; savedAt: string | null };

export async function fetchEventZone(client: SupabaseClient, eventId: string): Promise<EventZone> {
  const { data, error } = await client.from("events").select("zone_sheet, zone_sheet_at").eq("id", eventId).maybeSingle();
  if (error) return { installed: false, sheet: null, savedAt: null };
  const d = (data ?? {}) as Record<string, unknown>;
  return { installed: true, sheet: d.zone_sheet ?? null, savedAt: (d.zone_sheet_at as string | null) ?? null };
}

export async function fetchEventSheet(client: SupabaseClient, eventId: string): Promise<EventSheet> {
  const full = await client
    .from("events")
    .select("service_code, created_at, venue_address, latitude, longitude, client_timezone, social_accounts")
    .eq("id", eventId)
    .maybeSingle();
  if (!full.error && full.data) {
    const d = full.data as Record<string, unknown>;
    const lat = d.latitude as number | null;
    const lng = d.longitude as number | null;
    const social = (d.social_accounts && typeof d.social_accounts === "object" ? d.social_accounts : {}) as EventSheet["social"];
    return {
      installed: true,
      serviceCode: (d.service_code as string | null) ?? null,
      createdAt: (d.created_at as string | null) ?? null,
      address: (d.venue_address as string | null) ?? null,
      point: lat !== null && lng !== null && lat !== undefined && lng !== undefined ? { lat: Number(lat), lng: Number(lng) } : null,
      clientTimezone: (d.client_timezone as string | null) ?? null,
      social,
    };
  }
  const { data } = await client.from("events").select("created_at, venue_address").eq("id", eventId).maybeSingle();
  return {
    installed: false,
    serviceCode: null,
    createdAt: (data?.created_at as string | null) ?? null,
    address: (data?.venue_address as string | null) ?? null,
    point: null,
    clientTimezone: null,
    social: {},
  };
}

/** Dudas del brief de todo el evento, para el backend. La base solo se las muestra a él. */
export type BriefDoubt = { id: string; who: string; question: string; status: "open" | "answered"; answer: string | null; createdAt: string };

export async function fetchBriefDoubts(client: SupabaseClient, eventId: string): Promise<BriefDoubt[]> {
  const { data } = await client
    .from("brief_doubts")
    .select("id, question, status, answer, created_at, profiles!brief_doubts_profile_id_fkey (full_name)")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false });
  return (data ?? []).map((r) => {
    const p = (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as { full_name: string | null } | null;
    return { id: r.id as string, who: p?.full_name ?? "Alguien del equipo", question: r.question as string, status: r.status as "open" | "answered", answer: (r.answer as string | null) ?? null, createdAt: r.created_at as string };
  });
}


// ---- Backend y MANDO Express (decisiones 46 a 48) ----

export type ClientNotice = { id: string; kind: "ok" | "observation" | "unconfirmed"; body: string; source: "system" | "backend"; createdAt: string };
export const NOTICE_LABEL: Record<ClientNotice["kind"], string> = { ok: "Todo OK", observation: "Observación", unconfirmed: "Sin confirmación" };

/** Avisos al cliente, del más reciente al más antiguo. */
export async function fetchClientNotices(client: SupabaseClient, eventId: string): Promise<ClientNotice[]> {
  const { data, error } = await client.from("client_notices").select("id, kind, body, source, created_at").eq("event_id", eventId).order("created_at", { ascending: false });
  if (error) throw new Error(`No se pudieron leer los avisos: ${error.message}`);
  return (data ?? []).map((r) => ({ id: r.id as string, kind: r.kind as ClientNotice["kind"], body: r.body as string, source: r.source as ClientNotice["source"], createdAt: r.created_at as string }));
}

/** Horas antes del evento en que vence la planificación. Lo fija el backend. */
export async function fetchPlanningDeadline(client: SupabaseClient, eventId: string): Promise<number> {
  const { data } = await client.from("events").select("planning_deadline_hours").eq("id", eventId).maybeSingle();
  return Number(data?.planning_deadline_hours ?? 5);
}


// ---- Catálogo de cargos (decisión 53) ----

export type CatalogRole = { id: string; name: string; status: "pending" | "approved" | "rejected"; proposedByName: string | null };

/** Cargos que la organización sumó al catálogo: los aprobados y los que esperan al backend. */
export async function fetchRoleCatalog(client: SupabaseClient, organizationId: string): Promise<CatalogRole[]> {
  const { data, error } = await client
    .from("role_catalog")
    .select("id, name, status, proposer:profiles!role_catalog_proposed_by_fkey (full_name)")
    .eq("organization_id", organizationId)
    .order("name", { ascending: true });
  if (error) throw new Error(`No se pudo leer el catálogo de cargos: ${error.message}`);
  return (data ?? []).map((r) => {
    const p = (Array.isArray(r.proposer) ? r.proposer[0] : r.proposer) as { full_name: string | null } | null;
    return { id: r.id as string, name: r.name as string, status: r.status as CatalogRole["status"], proposedByName: p?.full_name ?? null };
  });
}


// ---- Banco de talentos (decisiones 55 a 58) ----

/** El banco de la organización, con datos personales: solo responde a quienes manejan la base (niveles 1 y 2). */
export async function fetchTalentBank(client: SupabaseClient, eventId: string): Promise<Talent[]> {
  const { data, error } = await client.rpc("talent_bank", { p_event: eventId });
  if (error) throw new Error(`No se pudo leer el banco de talentos: ${error.message}`);
  const rows = (data ?? []) as Record<string, unknown>[];
  const paths = rows.map((r) => r.photo_path).filter((p): p is string => typeof p === "string" && p.length > 0);
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrls(paths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return rows.map((r) => ({
    id: r.person_id as string,
    fullName: r.full_name as string,
    docType: (r.doc_type as string | null) ?? null,
    docNumber: (r.doc_number as string | null) ?? null,
    phone: (r.phone as string | null) ?? null,
    photoUrl: r.photo_path ? (urls.get(r.photo_path as string) ?? null) : null,
    categories: Array.isArray(r.categories) ? r.categories.map(String) : [],
    profile: cleanProfile(r.profile),
    defaultRole: (r.default_role as string | null) ?? null,
    consent: Boolean(r.consent),
    events: Number(r.events ?? 0),
    inCasting: Boolean(r.in_casting),
  }));
}

// ---- Cadena de mando, marcas y cambios de emergencia (decisiones 59 a 64) ----

/** La cadena de mando tal como la base deja verla: todo el equipo, o solo el mando y los submandos propios. */
export async function fetchCommandChain(client: SupabaseClient, eventId: string): Promise<ChainMember[]> {
  const { data, error } = await client.rpc("command_chain", { p_event: eventId });
  if (error) throw new Error(`No se pudo leer la cadena de mando: ${error.message}`);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    profileId: r.profile_id as string,
    fullName: (r.full_name as string | null) ?? "Sin nombre",
    title: r.title as string | null,
    role: r.role as string,
    level: r.level as number | null,
    areaId: r.area_id as string | null,
    areaName: r.area_name as string | null,
    reportsTo: r.reports_to as string | null,
    reportsToName: r.reports_to_name as string | null,
    visibility: isVisibility(String(r.visibility)) ? (r.visibility as Visibility) : "completa",
    subordinates: Number(r.subordinates ?? 0),
    active: r.active === true,
  }));
}

export type EventArea = { id: string; name: string };

export async function fetchAreas(client: SupabaseClient, eventId: string): Promise<EventArea[]> {
  const { data, error } = await client.from("areas").select("id, name").eq("event_id", eventId).order("sort_order", { ascending: true });
  if (error) throw new Error(`No se pudieron leer las áreas: ${error.message}`);
  return (data ?? []).map((r) => ({ id: r.id as string, name: r.name as string }));
}

export type EventBrand = { id: string; kind: BrandKind; name: string; logoUrl: string | null };

/** Marcas del evento con el enlace firmado de su logo (los archivos son privados). */
export async function fetchBrands(client: SupabaseClient, eventId: string): Promise<EventBrand[]> {
  const { data, error } = await client.from("event_brands").select("id, kind, name, file_path").eq("event_id", eventId).order("sort_order", { ascending: true });
  if (error) throw new Error(`No se pudieron leer las marcas: ${error.message}`);
  const rows = data ?? [];
  const paths = rows.map((r) => r.file_path as string | null).filter((p): p is string => Boolean(p));
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrls(paths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return rows.map((r) => ({
    id: r.id as string,
    kind: r.kind as BrandKind,
    name: r.name as string,
    logoUrl: r.file_path ? (urls.get(r.file_path as string) ?? null) : null,
  }));
}

/** Logo de la marca del cliente para la tarjeta de cada evento: la primera marca «cliente» con logo. */
export async function fetchCardBrands(client: SupabaseClient, eventIds: string[]): Promise<Record<string, { name: string; logoUrl: string | null }>> {
  if (eventIds.length === 0) return {};
  const { data, error } = await client
    .from("event_brands")
    .select("event_id, name, file_path, sort_order")
    .in("event_id", eventIds)
    .eq("kind", "cliente")
    .order("sort_order", { ascending: true });
  if (error) return {};
  const pick = new Map<string, { name: string; path: string | null }>();
  for (const r of data ?? []) {
    const cur = pick.get(r.event_id as string);
    // Gana la primera con logo; si ninguna tiene, la primera por orden.
    if (!cur || (!cur.path && r.file_path)) pick.set(r.event_id as string, { name: r.name as string, path: (r.file_path as string | null) ?? null });
  }
  const paths = [...pick.values()].map((v) => v.path).filter((p): p is string => Boolean(p));
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrls(paths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  const out: Record<string, { name: string; logoUrl: string | null }> = {};
  for (const [id, v] of pick) out[id] = { name: v.name, logoUrl: v.path ? (urls.get(v.path) ?? null) : null };
  return out;
}

export type OrgBrand = {
  id: string;
  name: string;
  brandName: string | null;
  parentName: string | null;
  logoPath: string | null;
  logoUrl: string | null;
  isAdmin: boolean;
};

/** El mando de marca de la persona: «MANDO Momentum». La primera organización donde administra, o donde es miembro. */
export async function fetchMyOrgBrand(client: SupabaseClient, userId: string): Promise<OrgBrand | null> {
  const { data, error } = await client
    .from("organization_members")
    .select("organization_id, is_admin, organizations (name, brand_name, parent_name, logo_path)")
    .eq("profile_id", userId);
  if (error || !data || data.length === 0) return null;
  const row = [...data].sort((a, b) => Number(b.is_admin) - Number(a.is_admin))[0];
  const org = first(row.organizations) as { name: string; brand_name: string | null; parent_name: string | null; logo_path: string | null } | null;
  if (!org) return null;
  let logoUrl: string | null = null;
  if (org.logo_path) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrl(org.logo_path, 60 * 60);
    logoUrl = signed?.signedUrl ?? null;
  }
  return {
    id: row.organization_id as string,
    name: org.name,
    brandName: org.brand_name,
    parentName: org.parent_name,
    logoPath: org.logo_path,
    logoUrl,
    isAdmin: Boolean(row.is_admin),
  };
}

export type OrgRequest = {
  id: string;
  title: string;
  detail: string | null;
  status: RequestStatus;
  billable: boolean;
  quoteNote: string | null;
  createdAt: string;
};

/** Pedidos especiales del mando. Solo los ve quien administra la organización. */
export async function fetchOrgRequests(client: SupabaseClient, orgId: string): Promise<OrgRequest[]> {
  const { data, error } = await client
    .from("organization_requests")
    .select("id, title, detail, status, billable, quote_note, created_at")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false });
  if (error) return [];
  return (data ?? []).map((r) => ({
    id: r.id as string,
    title: r.title as string,
    detail: (r.detail as string | null) ?? null,
    status: r.status as RequestStatus,
    billable: Boolean(r.billable),
    quoteNote: (r.quote_note as string | null) ?? null,
    createdAt: r.created_at as string,
  }));
}

export type DisplayMode = "neon" | "sol" | "sobrio";
export const DISPLAY_MODES: { clave: DisplayMode; nombre: string; detalle: string }[] = [
  { clave: "neon", nombre: "Neón", detalle: "Oscuro con brillos de colores. De noche y en interiores." },
  { clave: "sol", nombre: "Sol", detalle: "Fondo claro, contraste máximo y sin brillos. Para exteriores." },
  { clave: "sobrio", nombre: "Sobrio", detalle: "Oscuro, sin brillos ni parpadeos fuertes. Más conservador." },
];
export const isDisplayMode = (v: string): v is DisplayMode => v === "neon" || v === "sol" || v === "sobrio";

export type MyLook = {
  photoPath: string | null;
  avatarPath: string | null;
  photoUrl: string | null;
  avatarUrl: string | null;
  showAvatar: boolean;
  mode: DisplayMode;
  /** Lo que se muestra de la persona: el avatar si lo eligió, si no la foto. */
  faceUrl: string | null;
};

async function signMany(client: SupabaseClient, paths: (string | null)[]): Promise<Map<string, string>> {
  const list = [...new Set(paths.filter((p): p is string => Boolean(p)))];
  const urls = new Map<string, string>();
  if (list.length === 0) return urls;
  const { data } = await client.storage.from("evidences").createSignedUrls(list, 60 * 60);
  for (const s of data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  return urls;
}

/** Foto, avatar y modo de pantalla de la persona (decisión 96). */
export async function fetchMyLook(client: SupabaseClient, userId: string): Promise<MyLook> {
  const { data } = await client.from("profiles").select("photo_path, avatar_path, show_avatar, display_mode").eq("id", userId).maybeSingle();
  const photoPath = (data?.photo_path as string | null) ?? null;
  const avatarPath = (data?.avatar_path as string | null) ?? null;
  const urls = await signMany(client, [photoPath, avatarPath]);
  const photoUrl = photoPath ? (urls.get(photoPath) ?? null) : null;
  const avatarUrl = avatarPath ? (urls.get(avatarPath) ?? null) : null;
  const showAvatar = Boolean(data?.show_avatar) && Boolean(avatarUrl);
  const mode = isDisplayMode(String(data?.display_mode ?? "")) ? (data!.display_mode as DisplayMode) : "neon";
  return { photoPath, avatarPath, photoUrl, avatarUrl, showAvatar, mode, faceUrl: showAvatar ? avatarUrl : photoUrl };
}

/** Caras del equipo: por persona, el avatar si lo eligió o la foto. Sin permiso o sin foto, no aparece. */
export async function fetchFaces(client: SupabaseClient, profileIds: string[]): Promise<Record<string, string>> {
  const ids = [...new Set(profileIds.filter(Boolean))];
  if (ids.length === 0) return {};
  const { data } = await client.from("profiles").select("id, photo_path, avatar_path, show_avatar").in("id", ids);
  const rows = (data ?? []).map((r) => ({
    id: r.id as string,
    path: ((r.show_avatar && r.avatar_path) || r.photo_path || null) as string | null,
  }));
  const urls = await signMany(client, rows.map((r) => r.path));
  const out: Record<string, string> = {};
  for (const r of rows) if (r.path && urls.get(r.path)) out[r.id] = urls.get(r.path)!;
  return out;
}

export type EmergencyChange = {
  id: string;
  kind: EmergencyKind;
  window: EmergencyWindow;
  title: string;
  detail: string | null;
  createdAt: string;
  createdByName: string | null;
};

export async function fetchEmergencyChanges(client: SupabaseClient, eventId: string): Promise<EmergencyChange[]> {
  const { data, error } = await client
    .from("emergency_changes")
    .select("id, kind, time_window, title, detail, created_at, profiles!emergency_changes_created_by_fkey (full_name)")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`No se pudieron leer los cambios de emergencia: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    kind: r.kind as EmergencyKind,
    window: r.time_window as EmergencyWindow,
    title: r.title as string,
    detail: r.detail as string | null,
    createdAt: r.created_at as string,
    createdByName: (first(r.profiles) as { full_name: string | null } | null)?.full_name ?? null,
  }));
}

/** Lista de ingreso para el local. Falla si la persona no es de producción: lleva documentos. */
export async function fetchAccessList(client: SupabaseClient, eventId: string): Promise<AccessRow[]> {
  const { data, error } = await client.rpc("access_list", { p_event: eventId });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    fullName: r.full_name as string,
    docType: r.doc_type as string | null,
    docNumber: r.doc_number as string | null,
    role: r.role as string,
    docState: r.doc_state as string,
  }));
}

// ---------------------------------------------------------------------------
// Minuto a minuto y People Experience (decisiones 65 a 69)
// ---------------------------------------------------------------------------

export type RouteVersion = {
  id: string;
  version: number;
  origin: ChangeOrigin | null;
  reason: string | null;
  createdAt: string;
  rows: MinuteRow[];
};

/** Versiones guardadas del minuto a minuto, de la más nueva a la más vieja. Solo las lee quien ve todo el evento. */
export async function fetchRouteVersions(client: SupabaseClient, eventId: string): Promise<RouteVersion[]> {
  const { data, error } = await client
    .from("route_versions")
    .select("id, version, origin, reason, created_at, snapshot")
    .eq("event_id", eventId)
    .order("version", { ascending: false });
  if (error) throw new Error(`No se pudieron leer las versiones: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    version: r.version as number,
    origin: (r.origin as ChangeOrigin | null) ?? null,
    reason: (r.reason as string | null) ?? null,
    createdAt: r.created_at as string,
    rows: ((r.snapshot ?? []) as Record<string, unknown>[]).map((i) => ({
      title: i.title as string,
      start: i.start as string,
      end: i.end as string,
      area: (i.area as string | null) ?? null,
      milestone: Boolean(i.milestone),
      status: i.status as string,
    })),
  }));
}

/** Los números del evento para el índice. Devuelve null si la persona no es de producción (niveles 1 y 2). */
export async function fetchExperience(client: SupabaseClient, eventId: string): Promise<ExperienceData | null> {
  const { data, error } = await client.rpc("people_experience", { p_event: eventId, p_tolerance_min: EXPERIENCE_TOLERANCE_MIN });
  if (error || !data) return null;
  const d = data as Record<string, unknown>;
  const n = (key: string) => Number(d[key] ?? 0);
  return {
    changes: (d.changes ?? {}) as Record<string, number>,
    versions: n("versions") || 1,
    emergencies: (d.emergencies ?? {}) as Record<string, number>,
    wow: n("wow"),
    eventualidades: n("eventualidades"),
    itemsTotal: n("items_total"),
    itemsDone: n("items_done"),
    itemsStarted: n("items_started"),
    itemsOnTime: n("items_on_time"),
    alertsTotal: n("alerts_total"),
    alertsResolved: n("alerts_resolved"),
    mandos: n("mandos"),
    fieldPeople: n("field_people"),
    clientStars: d.client_stars === null || d.client_stars === undefined ? null : Number(d.client_stars),
    learnings: n("learnings"),
  };
}
