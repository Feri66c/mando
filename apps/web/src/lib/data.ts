import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { EventStatus } from "@mando/core/labels";
import type { ExportLogo } from "@mando/core/brief-export";
import type { CostStat } from "@mando/core/cost-library";
import { brandKindLabel } from "@mando/core/command";
import { fetchEventLook, DEFAULT_ACCENT, type EventLook } from "@mando/core/look";
import { fetchClientView } from "@mando/core/client-view";
import {
  fetchAccessList,
  fetchAdminOrgs,
  fetchCardBrands,
  fetchMyOrgBrand,
  fetchMyLook,
  fetchFaces,
  fetchOrgRequests,
  fetchAreas,
  fetchBrands,
  fetchCommandChain,
  fetchEmergencyChanges,
  fetchAlerts,
  fetchBudget,
  fetchPeopleBoard,
  fetchRoleCatalog,
  fetchTalentBank,
  fetchPlanning,
  fetchTechItems,
  fetchApprovalGroups,
  fetchApprovals,
  fetchClosing,
  fetchCriteria,
  fetchGuests,
  fetchLocation,
  fetchRequirements,
  fetchMyRating,
  fetchMyFeedback,
  fetchFeedbackBoard,
  fetchScoreInputs,
  fetchCriticality,
  fetchEventTemplate,
  fetchPendingInvitations,
  fetchTeam,
  fetchEvidences,
  fetchLog,
  fetchMomentDetail,
  fetchMoments,
  fetchMyEvents,
  fetchBrief,
  fetchClientNotices,
  fetchPlanningDeadline,
  fetchBriefDoubts,
  fetchBriefDocuments,
  fetchEventSheet,
  fetchEventZone,
  fetchProfileName,
  fetchRouteItems,
  fetchRouteVersions,
  fetchExperience,
  type CurrentUser,
  type MyEvent,
  type RouteItem,
} from "@mando/core/data";
import { parseTemplate } from "@mando/core/event-types";
import { printSettings } from "@mando/core/custom-event";
import { MERIT_CONFIG, scoreEvent } from "@mando/core/merits";

// Capa de acceso a datos de la web: las consultas viven en @mando/core/data (las comparte la app móvil);
// aquí solo se obtiene el cliente con la sesión de la cookie y se manda a ingresar si no hay sesión.
export type { Alert, Approval, Budget, CrewPerson, Planning, TechItem, Closing, EventLocation, Requirement, Commitment, Criterion, Guest, CurrentUser, Evidence, Invitation, LogEntry, Moment, MomentCheck, MyEvent, RouteItem, TeamMember } from "@mando/core/data";

/** Devuelve el cliente o manda a la pantalla de ingreso si falta conectar Supabase. */
async function requireClient() {
  const supabase = await createClient();
  if (!supabase) redirect("/ingresar");
  return supabase;
}

export async function getCurrentUser(): Promise<CurrentUser> {
  const supabase = await requireClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) redirect("/ingresar");
  const fullName = await fetchProfileName(supabase, data.user.id, data.user.email ?? "Usuario");
  return { id: data.user.id, email: data.user.email ?? null, fullName };
}

/** «Mis eventos»: los eventos donde la persona es miembro, con su rol en cada uno. */
export async function getMyEvents(userId: string): Promise<MyEvent[]> {
  return fetchMyEvents(await requireClient(), userId);
}

export async function getMyEvent(eventId: string, userId: string): Promise<MyEvent | null> {
  const events = await getMyEvents(userId);
  return events.find((e) => e.id === eventId) ?? null;
}

/** Hoja de ruta del evento, tal como la base de datos permite verla a esta persona. */
export async function getRouteItems(eventId: string): Promise<RouteItem[]> {
  return fetchRouteItems(await requireClient(), eventId);
}

export async function getRouteItem(eventId: string, itemId: string): Promise<RouteItem | null> {
  const items = await getRouteItems(eventId);
  return items.find((i) => i.id === itemId) ?? null;
}

/** Evento + rol + escala de criticidad. Devuelve null si la persona no es miembro. Una vez por pedido. */
export const getEventContext = cache(async function getEventContext(eventId: string) {
  const user = await getCurrentUser();
  const event = await getMyEvent(eventId, user.id);
  if (!event) return null;
  const criticality = await fetchCriticality(await requireClient(), eventId);
  return { user, event, criticality, isTeam: event.role !== "viewer" };
});

/** Bitácora, de la más reciente a la más antigua. */
export async function getLog(eventId: string, limit = 100) {
  return fetchLog(await requireClient(), eventId, limit);
}

export const getAlerts = cache(async function getAlerts(eventId: string) {
  return fetchAlerts(await requireClient(), eventId);
});

/** Momentos críticos del evento (solo el equipo los ve; para el cliente la lista llega vacía). */
export async function getMoments(eventId: string) {
  return fetchMoments(await requireClient(), eventId);
}

export async function getMomentDetail(eventId: string, momentId: string) {
  return fetchMomentDetail(await requireClient(), eventId, momentId);
}

/** Evidencias con enlaces firmados de corta duración (los archivos son privados). */
export async function getEvidences(eventId: string, filter: { routeItemId?: string; momentId?: string; tagged?: boolean } = {}) {
  return fetchEvidences(await requireClient(), eventId, filter);
}

// ---- Panel del productor general ----

/** Organizaciones donde la persona puede crear eventos. Vacío = no es productor general. */
export const getAdminOrgs = cache(async function getAdminOrgs(userId: string) {
  return fetchAdminOrgs(await requireClient(), userId);
});

/** «MANDO Momentum»: la marca de la organización de la persona, con su logo firmado por una hora. */
export const getMyOrgBrand = cache(async function getMyOrgBrand(userId: string) {
  return fetchMyOrgBrand(await requireClient(), userId);
});

/** Foto, avatar y modo de pantalla de la persona. Una vez por pedido. */
export const getMyLook = cache(async function getMyLook(userId: string) {
  return fetchMyLook(await requireClient(), userId);
});

/** Caras (avatar o foto) de varias personas, con enlaces firmados por una hora. */
export async function getFaces(profileIds: string[]) {
  return fetchFaces(await requireClient(), profileIds);
}

/** Logo de la marca del cliente para cada tarjeta de «Mis eventos». */
export async function getCardBrands(eventIds: string[]) {
  return fetchCardBrands(await requireClient(), eventIds);
}

export async function getOrgRequests(orgId: string) {
  return fetchOrgRequests(await requireClient(), orgId);
}

export async function getTeam(eventId: string) {
  return fetchTeam(await requireClient(), eventId);
}

export async function getPendingInvitations(eventId: string) {
  return fetchPendingInvitations(await requireClient(), eventId);
}

/** Plantilla del tipo de evento copiada en el evento, ya revisada. */
export async function getEventTemplate(eventId: string) {
  const { template, createdByName } = await fetchEventTemplate(await requireClient(), eventId);
  return { template: parseTemplate(template), createdByName };
}

/** Decisión 128: los componentes del evento y cuáles se pueden imprimir fuera del backend. */
export async function getPrintSettings(eventId: string) {
  const { template } = await fetchEventTemplate(await requireClient(), eventId);
  return { template, ...printSettings(template) };
}

export type SavedCustomType = { id: string; name: string; modules: string[] };

/** Tipos personalizados guardados por la organización (decisión 84). Si la base aún no los tiene, lista vacía. */
export async function getCustomTypes(organizationId: string): Promise<SavedCustomType[]> {
  const supabase = await requireClient();
  const { data, error } = await supabase
    .from("custom_event_types")
    .select("id, name, modules")
    .eq("organization_id", organizationId)
    .order("name");
  if (error || !data) return [];
  return data.map((r) => ({ id: String(r.id), name: String(r.name), modules: (r.modules as string[]) ?? [] }));
}

// ---- Méritos, cierre y citados ----

/** Estrellas del evento: la base da los números y la cuenta se hace con config/meritos.json. */
export const getEventScore = cache(async function getEventScore(eventId: string) {
  const minLevel = MERIT_CONFIG.criterios.find((c) => c.clave === "respuesta")?.nivel_minimo ?? 3;
  const inputs = await fetchScoreInputs(await requireClient(), eventId, minLevel);
  return { score: scoreEvent(inputs), summary: inputs.summary };
});

export async function getCriteria(eventId: string) {
  return fetchCriteria(await requireClient(), eventId);
}

export async function getClosing(eventId: string) {
  return fetchClosing(await requireClient(), eventId);
}

export async function getMyRating(eventId: string, userId: string) {
  return fetchMyRating(await requireClient(), eventId, userId);
}

export async function getGuests(eventId: string) {
  return fetchGuests(await requireClient(), eventId);
}

// ---- Expediente y locación ----

export async function getRequirements(eventId: string) {
  return fetchRequirements(await requireClient(), eventId);
}

export async function getLocation(eventId: string) {
  return fetchLocation(await requireClient(), eventId);
}

// ---- Aprobaciones del cliente ----

export const getApprovals = cache(async function getApprovals(eventId: string) {
  return fetchApprovals(await requireClient(), eventId);
});

export const getApprovalGroups = cache(async function getApprovalGroups(eventId: string) {
  return fetchApprovalGroups(await requireClient(), eventId);
});

// ---- Planificación ----

export const getPlanning = cache(async function getPlanning(eventId: string) {
  return fetchPlanning(await requireClient(), eventId);
});

export async function getPeopleBoard(eventId: string) {
  return fetchPeopleBoard(await requireClient(), eventId);
}

/** Cargos del catálogo de la organización: aprobados y por aprobar. Vacío si no le toca verlos. */
export async function getRoleCatalog(organizationId: string) {
  try {
    return await fetchRoleCatalog(await requireClient(), organizationId);
  } catch {
    return [];
  }
}

export async function getTalentBank(eventId: string) {
  return fetchTalentBank(await requireClient(), eventId);
}

export async function getTechItems(eventId: string) {
  return fetchTechItems(await requireClient(), eventId);
}

export async function getBudget(eventId: string) {
  return fetchBudget(await requireClient(), eventId);
}

/** Organización dueña del evento: las fotos y copias de DNI se guardan por organización. */
export async function getEventOrganization(eventId: string): Promise<string | null> {
  const { data } = await (await requireClient()).from("events").select("organization_id").eq("id", eventId).maybeSingle();
  return (data?.organization_id as string | undefined) ?? null;
}

export async function getMyFeedback(eventId: string, userId: string) {
  return fetchMyFeedback(await requireClient(), eventId, userId);
}

export async function getFeedbackBoard(eventId: string) {
  return fetchFeedbackBoard(await requireClient(), eventId);
}

/** Brief del evento con lo que respondió esta persona (decisión 41). */
export async function getBrief(eventId: string, userId: string) {
  return fetchBrief(await requireClient(), eventId, userId);
}

/** Documentos complementarios del brief. */
export async function getBriefDocuments(eventId: string) {
  return fetchBriefDocuments(await requireClient(), eventId);
}

/** Ficha del evento: código interno, dirección y mapa, hora del cliente y cuentas oficiales. */
export async function getEventSheet(eventId: string) {
  return fetchEventSheet(await requireClient(), eventId);
}

export async function getEventZone(eventId: string) {
  return fetchEventZone(await requireClient(), eventId);
}

/** Dudas sobre el brief, para el backend. */
export async function getBriefDoubts(eventId: string) {
  return fetchBriefDoubts(await requireClient(), eventId);
}

/** Avisos al cliente (MANDO Express). */
export async function getClientNotices(eventId: string) {
  return fetchClientNotices(await requireClient(), eventId);
}

export async function getPlanningDeadline(eventId: string) {
  return fetchPlanningDeadline(await requireClient(), eventId);
}

// ---- Cadena de mando, marcas y cambios de emergencia ----

export const getCommandChain = cache(async function getCommandChain(eventId: string) {
  return fetchCommandChain(await requireClient(), eventId);
});

export async function getAreas(eventId: string) {
  return fetchAreas(await requireClient(), eventId);
}

/** Marcas del evento. Si algo falla (p. ej. la base aún no tiene la tabla), el evento se ve igual, sin logos. */
export const getBrands = cache(async function getBrands(eventId: string) {
  try {
    return await fetchBrands(await requireClient(), eventId);
  } catch {
    return [];
  }
});

/** Color y portada del evento (decisión 144). Si algo falla, el evento se ve como siempre. */
export const getEventLook = cache(async function getEventLook(eventId: string): Promise<EventLook> {
  try {
    return await fetchEventLook(await requireClient(), eventId);
  } catch {
    return { installed: false, accent: DEFAULT_ACCENT, coverUrl: null };
  }
});

/** Logos que se pueden poner en el brief exportado (decisión 135): el de la productora y los de las marcas del evento. */
export async function getExportLogos(eventId: string, userId: string): Promise<ExportLogo[]> {
  const [org, brands] = await Promise.all([getMyOrgBrand(userId).catch(() => null), getBrands(eventId)]);
  const out: ExportLogo[] = [];
  if (org?.logoUrl) out.push({ key: "org", label: `${org.brandName ? `MANDO ${org.brandName}` : org.name} (tu productora)`, url: org.logoUrl });
  for (const b of brands) if (b.logoUrl) out.push({ key: `marca:${b.id}`, label: `${b.name} (${brandKindLabel(b.kind).toLowerCase()})`, url: b.logoUrl });
  return out;
}

export async function getEmergencyChanges(eventId: string) {
  return fetchEmergencyChanges(await requireClient(), eventId);
}

export async function getAccessList(eventId: string) {
  return fetchAccessList(await requireClient(), eventId);
}

/** Versiones del minuto a minuto. Quien no ve todo el evento recibe una lista vacía. */
export async function getRouteVersions(eventId: string) {
  try {
    return await fetchRouteVersions(await requireClient(), eventId);
  } catch {
    return []; // la base todavía no tiene la tabla: la pantalla sigue funcionando
  }
}
/** Números del evento para People Experience. null si la persona no es de producción. */
export async function getExperience(eventId: string) {
  return fetchExperience(await requireClient(), eventId);
}

/** «Backends» de la organización: quienes ya administran y las invitaciones pendientes. Solo para administradores. */
export async function getOrgBackends(orgId: string): Promise<{
  admins: { profileId: string; fullName: string; email: string; isMe: boolean }[];
  pending: { id: string; fullName: string; email: string; createdAt: string }[];
}> {
  const client = await requireClient();
  const { data: admins } = await client.rpc("org_admins", { p_org: orgId });
  const { data: pending } = await client
    .from("org_invitations")
    .select("id, full_name, email, created_at")
    .eq("organization_id", orgId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .order("created_at", { ascending: true });
  return {
    admins: ((admins ?? []) as { profile_id: string; full_name: string; email: string; is_me: boolean }[]).map((a) => ({
      profileId: a.profile_id,
      fullName: a.full_name,
      email: a.email,
      isMe: a.is_me,
    })),
    pending: (pending ?? []).map((p) => ({
      id: String(p.id),
      fullName: String(p.full_name),
      email: String(p.email),
      createdAt: String(p.created_at),
    })),
  };
}

/**
 * Las piezas de la base que faltan instalar (decisión 101). Si la base no tiene ni el chequeo, falta
 * la pieza 30 entera. Devuelve una lista vacía cuando todo está en su sitio.
 */
export async function getMissingPieces(): Promise<{ piece: number; name: string }[]> {
  const client = await requireClient();
  const { data, error } = await client.rpc("mando_check");
  if (error) return [{ piece: 30, name: "Lógica única (incluye este chequeo)" }];
  return ((data ?? []) as { piece: number; name: string; installed: boolean }[])
    .filter((p) => !p.installed)
    .map((p) => ({ piece: p.piece, name: p.name }));
}

/** El último desglose para cotizar guardado en el evento (decisión 106), con enlace al Excel. */
export async function getLatestBreakdown(eventId: string): Promise<{
  id: string;
  itemCount: number;
  createdAt: string;
  appliedAt: string | null;
  fileName: string | null;
  fileUrl: string | null;
} | null> {
  const client = await requireClient();
  const { data, error } = await client
    .from("event_breakdowns")
    .select("id, item_count, created_at, applied_at, file_path, file_name")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  let fileUrl: string | null = null;
  if (data.file_path) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrl(data.file_path as string, 60 * 60);
    fileUrl = signed?.signedUrl ?? null;
  }
  return {
    id: data.id as string,
    itemCount: Number(data.item_count ?? 0),
    createdAt: data.created_at as string,
    appliedAt: (data.applied_at as string | null) ?? null,
    fileName: (data.file_name as string | null) ?? null,
    fileUrl,
  };
}

// ---- Delegar (decisión 119) ----

export type DelegationItem = {
  id: string;
  kind: "requirement" | "alert";
  entityId: string;
  title: string;
  dueAt: string | null;
  status: "pending" | "submitted" | "approved" | "rejected";
  fileName: string | null;
  fileUrl: string | null;
  helperNote: string | null;
  submittedAt: string | null;
  reviewNote: string | null;
};

export type Delegation = {
  id: string;
  helper: string;
  expiresAt: string;
  createdAt: string;
  createdByName: string | null;
  revoked: boolean;
  /** El enlace todavía abre y recibe archivos. */
  live: boolean;
  items: DelegationItem[];
};

/** Las delegaciones del evento, las vivas primero; los archivos «Por aprobar» con enlace firmado por una hora. */
export async function getDelegations(eventId: string): Promise<Delegation[]> {
  const client = await requireClient();
  const { data, error } = await client
    .from("delegations")
    .select(
      "id, helper_name, expires_at, created_at, revoked_at, creator:profiles!delegations_created_by_fkey (full_name), delegation_items (id, kind, requirement_id, alert_id, title, due_at, status, file_path, file_name, helper_note, submitted_at, review_note, sort_order)",
    )
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) return []; // sin la pieza 34 instalada, la pantalla sigue funcionando
  const rows = data ?? [];
  const paths = rows
    .flatMap((d) => (d.delegation_items as { file_path: string | null; status: string }[]) ?? [])
    .filter((i) => i.file_path && i.status === "submitted")
    .map((i) => i.file_path as string);
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await client.storage.from("evidences").createSignedUrls(paths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  const now = Date.now();
  const list = rows.map((d) => {
    const revoked = Boolean(d.revoked_at);
    const items = ((d.delegation_items ?? []) as Record<string, unknown>[])
      .sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
      .map((i) => ({
        id: i.id as string,
        kind: i.kind as DelegationItem["kind"],
        entityId: (i.requirement_id ?? i.alert_id) as string,
        title: i.title as string,
        dueAt: (i.due_at as string | null) ?? null,
        status: i.status as DelegationItem["status"],
        fileName: (i.file_name as string | null) ?? null,
        fileUrl: i.file_path && i.status === "submitted" ? (urls.get(i.file_path as string) ?? null) : null,
        helperNote: (i.helper_note as string | null) ?? null,
        submittedAt: (i.submitted_at as string | null) ?? null,
        reviewNote: (i.review_note as string | null) ?? null,
      }));
    const creator = Array.isArray(d.creator) ? d.creator[0] : d.creator;
    return {
      id: d.id as string,
      helper: d.helper_name as string,
      expiresAt: d.expires_at as string,
      createdAt: d.created_at as string,
      createdByName: (creator as { full_name: string | null } | null)?.full_name ?? null,
      revoked,
      live: !revoked && new Date(d.expires_at as string).getTime() > now,
      items,
    };
  });
  return list.sort((a, b) => Number(b.live) - Number(a.live));
}

export type DelegationMark = { helper: string; expiresAt: string; status: DelegationItem["status"] };

/** «Delegado a Rosa, vence 18:00»: por documento o alerta, la delegación viva o con algo por aprobar. */
export function delegationMarks(delegations: Delegation[]): Map<string, DelegationMark> {
  const marks = new Map<string, DelegationMark>();
  for (const d of delegations) {
    for (const i of d.items) {
      if (i.status === "approved" || marks.has(i.entityId)) continue;
      if (!d.live && i.status !== "submitted") continue;
      marks.set(i.entityId, { helper: d.helper, expiresAt: d.expiresAt, status: i.status });
    }
  }
  return marks;
}

// ---- Campañas con varias fechas (decisión 131) ----

export type CampaignTag = { id: string; name: string };

/** A qué campaña pertenece cada evento. Sin la pieza 38 instalada, vuelve vacío y todo sigue igual. */
export async function getCampaignTags(eventIds: string[]): Promise<Record<string, CampaignTag>> {
  if (eventIds.length === 0) return {};
  const supabase = await requireClient();
  const { data, error } = await supabase.from("events").select("id, campaign_id, campaigns(id, name)").in("id", eventIds);
  if (error || !data) return {};
  const out: Record<string, CampaignTag> = {};
  for (const row of data as unknown as { id: string; campaigns: CampaignTag | CampaignTag[] | null }[]) {
    const c = Array.isArray(row.campaigns) ? row.campaigns[0] : row.campaigns;
    if (c) out[row.id] = { id: c.id, name: c.name };
  }
  return out;
}

export type CampaignDate = {
  id: string;
  name: string;
  status: EventStatus;
  startsAt: string | null;
  endsAt: string | null;
  timezone: string;
  venueName: string | null;
  serviceCode: string | null;
  archived: boolean;
  openAlerts: number;
  /** Decisión 132: la acción a la que pertenece este punto y sus datos. */
  actionId: string | null;
  pointPosition: number | null;
  city: string | null;
  lead: string | null;
};

export type CampaignAction = {
  id: string;
  position: number;
  name: string;
  startsOn: string;
  endsOn: string;
  centralAt: string;
};

export type CampaignDetail = {
  id: string;
  organizationId: string;
  name: string;
  /** Código madre (CP-…), si la pieza 39 está instalada. */
  code: string | null;
  actions: CampaignAction[];
  clientName: string | null;
  brief: string | null;
  createdAt: string;
  dates: CampaignDate[];
};

/** La campaña con sus fechas (las que esta persona puede ver) y las alertas abiertas de cada una. */
export async function getCampaign(campaignId: string): Promise<CampaignDetail | null> {
  const supabase = await requireClient();
  const { data: c, error } = await supabase
    .from("campaigns")
    .select("*")
    .eq("id", campaignId)
    .maybeSingle();
  if (error || !c) return null;
  // Sin la pieza 39 no hay acciones ni columnas de punto: la campaña se ve igual, como lista de fechas.
  const withPoints = await supabase
    .from("events")
    .select("id, name, status, starts_at, ends_at, timezone, venue_name, service_code, archived_at, campaign_action_id, point_position, point_city, point_lead")
    .eq("campaign_id", campaignId)
    .order("starts_at", { ascending: true });
  const rows = withPoints.error
    ? (
        await supabase
          .from("events")
          .select("id, name, status, starts_at, ends_at, timezone, venue_name, service_code, archived_at")
          .eq("campaign_id", campaignId)
          .order("starts_at", { ascending: true })
      ).data
    : withPoints.data;
  const { data: acts } = await supabase
    .from("campaign_actions")
    .select("id, position, name, starts_on, ends_on, central_at")
    .eq("campaign_id", campaignId)
    .order("position", { ascending: true });
  const ids = (rows ?? []).map((r) => r.id as string);
  const alerts: Record<string, number> = {};
  if (ids.length) {
    const { data: open } = await supabase.from("alerts").select("event_id").in("event_id", ids).eq("status", "open");
    for (const a of open ?? []) alerts[a.event_id as string] = (alerts[a.event_id as string] ?? 0) + 1;
  }
  return {
    id: c.id as string,
    organizationId: c.organization_id as string,
    name: c.name as string,
    clientName: (c.client_name as string | null) ?? null,
    brief: (c.brief as string | null) ?? null,
    createdAt: c.created_at as string,
    code: (c.code as string | null | undefined) ?? null,
    actions: (acts ?? []).map((a) => ({
      id: a.id as string,
      position: a.position as number,
      name: a.name as string,
      startsOn: a.starts_on as string,
      endsOn: a.ends_on as string,
      centralAt: a.central_at as string,
    })),
    dates: ((rows ?? []) as Record<string, unknown>[]).map((r) => ({
      id: r.id as string,
      name: r.name as string,
      status: r.status as EventStatus,
      startsAt: (r.starts_at as string | null) ?? null,
      endsAt: (r.ends_at as string | null) ?? null,
      timezone: r.timezone as string,
      venueName: (r.venue_name as string | null) ?? null,
      serviceCode: (r.service_code as string | null) ?? null,
      archived: Boolean(r.archived_at),
      openAlerts: alerts[r.id as string] ?? 0,
      actionId: (r.campaign_action_id as string | null | undefined) ?? null,
      pointPosition: (r.point_position as number | null | undefined) ?? null,
      city: (r.point_city as string | null | undefined) ?? null,
      lead: (r.point_lead as string | null | undefined) ?? null,
    })),
  };
}

// ---- Biblioteca de costos (decisión 136): solo el productor general. La base lo exige. ----

export type CostSource = {
  id: string;
  title: string;
  fileName: string | null;
  origin: "propio" | "referencia";
  eventType: string | null;
  country: string | null;
  city: string | null;
  folder: string | null;
  currency: string;
  budgetYear: number | null;
  adjustPct: number;
  itemCount: number;
  createdAt: string;
};

export async function getCostSources(orgId: string): Promise<CostSource[]> {
  const { data, error } = await (await requireClient())
    .from("cost_sources")
    .select("id, title, file_name, origin, event_type, country, city, folder, currency, budget_year, adjust_pct, item_count, created_at")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw new Error(`No se pudo leer la biblioteca de costos: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    title: r.title as string,
    fileName: (r.file_name as string | null) ?? null,
    origin: r.origin as "propio" | "referencia",
    eventType: (r.event_type as string | null) ?? null,
    country: (r.country as string | null) ?? null,
    city: (r.city as string | null) ?? null,
    folder: (r.folder as string | null) ?? null,
    currency: r.currency as string,
    budgetYear: (r.budget_year as number | null) ?? null,
    adjustPct: Number(r.adjust_pct),
    itemCount: Number(r.item_count),
    createdAt: r.created_at as string,
  }));
}

/** Mínimo, promedio y máximo por partida (dólares ajustados). Vacío si no es productor general o falta la pieza 41. */
export async function getCostStats(orgId: string, eventType?: string | null): Promise<CostStat[]> {
  const { data, error } = await (await requireClient()).rpc("cost_library_stats", { p_org: orgId, p_event_type: eventType ?? null });
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    conceptKey: r.concept_key as string,
    concept: r.concept as string,
    rubro: r.rubro as string,
    unit: r.unit as string,
    samples: Number(r.samples),
    sources: Number(r.sources),
    minUsd: Number(r.min_usd),
    avgUsd: Number(r.avg_usd),
    maxUsd: Number(r.max_usd),
    lastYear: r.last_year == null ? null : Number(r.last_year),
  }));
}

/** Para un evento: las partidas de su tipo si hay al menos 5; si no, toda la biblioteca. */
export async function getCostStatsForEvent(orgId: string, eventType: string | null): Promise<{ stats: CostStat[]; byType: boolean }> {
  if (eventType) {
    const typed = await getCostStats(orgId, eventType);
    if (typed.length >= 5) return { stats: typed, byType: true };
  }
  return { stats: await getCostStats(orgId, null), byType: false };
}

// ---- Carga masiva de costos (decisión 137). Nunca se lee la URL firmada del archivo. ----

export type CostMarketRow = CostStat & { outliers: number };

/** Tablero de cruces: partida con filtros de tipo de evento, ciudad y año (sin precios raros). */
export async function getCostMarket(orgId: string, f: { eventType?: string | null; city?: string | null; year?: number | null }): Promise<CostMarketRow[]> {
  const { data, error } = await (await requireClient()).rpc("cost_market", {
    p_org: orgId,
    p_event_type: f.eventType ?? null,
    p_city: f.city ?? null,
    p_year: f.year ?? null,
  });
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    conceptKey: r.concept_key as string,
    concept: r.concept as string,
    rubro: r.rubro as string,
    unit: r.unit as string,
    samples: Number(r.samples),
    sources: Number(r.sources),
    minUsd: Number(r.min_usd),
    avgUsd: Number(r.avg_usd),
    maxUsd: Number(r.max_usd),
    lastYear: r.last_year == null ? null : Number(r.last_year),
    outliers: Number(r.outliers ?? 0),
  }));
}

export type CostBreakdownRow = { eventType: string; city: string; year: number | null; samples: number; minUsd: number; avgUsd: number; maxUsd: number };

/** Una partida abierta por tipo de evento × ciudad × año. */
export async function getCostBreakdown(orgId: string, conceptKey: string): Promise<CostBreakdownRow[]> {
  const { data, error } = await (await requireClient()).rpc("cost_concept_breakdown", { p_org: orgId, p_key: conceptKey });
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    eventType: r.event_type as string,
    city: r.city as string,
    year: r.budget_year == null ? null : Number(r.budget_year),
    samples: Number(r.samples),
    minUsd: Number(r.min_usd),
    avgUsd: Number(r.avg_usd),
    maxUsd: Number(r.max_usd),
  }));
}

export type CostReviewFile = { id: string; name: string; folder: string | null; doubts: string[]; draft: unknown; createdAt: string };

/** Bandeja de dudas: lo que la IA leyó pero necesita tu ojo. */
export async function getCostReviewFiles(orgId: string): Promise<CostReviewFile[]> {
  const { data, error } = await (await requireClient())
    .from("cost_import_files")
    .select("id, name, folder, doubts, draft, created_at")
    .eq("organization_id", orgId)
    .eq("status", "review")
    .order("created_at", { ascending: true })
    .limit(30);
  if (error) return [];
  return (data ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    folder: (r.folder as string | null) ?? null,
    doubts: Array.isArray(r.doubts) ? (r.doubts as unknown[]).map(String) : [],
    draft: r.draft ?? null,
    createdAt: r.created_at as string,
  }));
}

export async function countCostReviewFiles(orgId: string): Promise<number> {
  const { count, error } = await (await requireClient())
    .from("cost_import_files")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId)
    .eq("status", "review");
  return error ? 0 : (count ?? 0);
}

export type CostSuggestion = { id: string; fromKeys: string[]; toKey: string; toName: string; reason: string | null };

export async function getCostSuggestions(orgId: string): Promise<CostSuggestion[]> {
  const { data, error } = await (await requireClient())
    .from("cost_suggestions")
    .select("id, from_keys, to_key, to_name, reason")
    .eq("organization_id", orgId)
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) return [];
  return (data ?? []).map((r) => ({
    id: r.id as string,
    fromKeys: (r.from_keys as string[]) ?? [],
    toKey: r.to_key as string,
    toName: r.to_name as string,
    reason: (r.reason as string | null) ?? null,
  }));
}

export type CostOutlier = {
  id: string;
  concept: string;
  conceptKey: string;
  unit: string;
  quantity: number;
  days: number;
  unitCost: number;
  unitCostUsd: number;
  currency: string;
  counts: boolean;
  sourceTitle: string;
};

/** Precios raros: no entran al promedio salvo que digas «Sí cuenta» o los corrijas con «Editar». */
export async function getCostOutliers(orgId: string): Promise<CostOutlier[]> {
  const { data, error } = await (await requireClient())
    .from("cost_items")
    .select("id, concept, concept_key, unit, quantity, days, unit_cost, unit_cost_usd, outlier_override, cost_sources(title, currency)")
    .eq("organization_id", orgId)
    .eq("outlier", true)
    .order("concept_key")
    .limit(200);
  if (error) return [];
  return (data ?? []).map((r) => {
    type Src = { title: string; currency: string };
    const raw = r.cost_sources as unknown as Src | Src[] | null;
    const src = Array.isArray(raw) ? raw[0] : raw;
    return {
      id: r.id as string,
      concept: r.concept as string,
      conceptKey: r.concept_key as string,
      unit: r.unit as string,
      quantity: Number(r.quantity),
      days: Number(r.days),
      unitCost: Number(r.unit_cost),
      unitCostUsd: Number(r.unit_cost_usd),
      currency: src?.currency ?? "USD",
      counts: Boolean(r.outlier_override),
      sourceTitle: src?.title ?? "",
    };
  });
}

export type CostLeftOut = { id: string; name: string; folder: string | null; status: "discarded" | "error"; reason: string; at: string };

/**
 * Archivos que no entraron a la biblioteca: descartados desde la bandeja de dudas o con error. Se omiten los que
 * ya se volvieron a leer (el mismo archivo está en la cola, en dudas o en la biblioteca).
 */
export async function getCostLeftOut(orgId: string): Promise<CostLeftOut[]> {
  const supabase = await requireClient();
  const { data, error } = await supabase
    .from("cost_import_files")
    .select("id, name, folder, status, error, doubts, sha256, updated_at")
    .eq("organization_id", orgId)
    .in("status", ["discarded", "error"])
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error || !data?.length) return [];
  const { data: live } = await supabase
    .from("cost_import_files")
    .select("sha256")
    .eq("organization_id", orgId)
    .in("sha256", [...new Set(data.map((r) => r.sha256 as string))])
    .not("status", "in", "(discarded,error)");
  const back = new Set((live ?? []).map((r) => r.sha256 as string));
  const seen = new Set<string>();
  const out: CostLeftOut[] = [];
  for (const r of data) {
    const sha = r.sha256 as string;
    if (back.has(sha) || seen.has(sha)) continue;
    seen.add(sha);
    const doubts = Array.isArray(r.doubts) ? (r.doubts as unknown[]).map(String) : [];
    const status = r.status as "discarded" | "error";
    out.push({
      id: r.id as string,
      name: r.name as string,
      folder: (r.folder as string | null) ?? null,
      status,
      reason: (status === "error" ? (r.error as string | null) : doubts[0]) ?? (status === "error" ? "No se pudo leer." : "Lo descartaste en la bandeja de dudas."),
      at: r.updated_at as string,
    });
  }
  return out;
}

/** El rango de inversión guardado de un evento (decisión 140). Null si no hay o si no es productor general. */
export async function getSavedEstimate(eventId: string): Promise<{ data: Record<string, unknown>; updatedAt: string } | null> {
  const { data, error } = await (await requireClient()).from("cost_estimates").select("data, updated_at").eq("event_id", eventId).maybeSingle();
  if (error || !data) return null;
  return { data: data.data as Record<string, unknown>, updatedAt: data.updated_at as string };
}

/** Mando Cliente (decisión 147): lo que ve el cliente. Null si la persona no es el cliente ni el backend, o falta la pieza 46. */
export async function getClientView(eventId: string) {
  return fetchClientView(await requireClient(), eventId);
}

/** Marcas «Para el cliente» del evento (solo el productor general las lee). Clave «evidence:<id>» o «log:<id>». */
export async function getClientPicks(eventId: string): Promise<Map<string, { shown: boolean; stage: "antes" | "despues" | null }>> {
  const client = await requireClient();
  const { data, error } = await client.from("client_picks").select("kind, ref, shown, stage").eq("event_id", eventId);
  const map = new Map<string, { shown: boolean; stage: "antes" | "despues" | null }>();
  if (error) return map; // sin la pieza 46 no hay marcas
  for (const r of data ?? []) map.set(`${r.kind}:${r.ref}`, { shown: Boolean(r.shown), stage: (r.stage as "antes" | "despues" | null) ?? null });
  return map;
}
