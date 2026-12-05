import "server-only";

// Documentos máster (decisión 144): lecturas para las pantallas, el papel y el Word.

import { createClient } from "@/lib/supabase/server";
import { mergeTemplates, type MasterItem, type MasterSigner, type MasterTemplate, type OrgTemplateRow } from "@mando/core/master-docs";

async function client() {
  const supabase = await createClient();
  if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
  return supabase;
}

export type DocEventInfo = {
  id: string;
  name: string;
  orgId: string;
  orgName: string;
  orgLogoUrl: string | null;
  serviceCode: string | null;
  venue: string | null;
  timezone: string;
  isOrgAdmin: boolean;
};

/** Datos del evento que van en la cabecera de cada documento. null si la persona no lo ve. */
export async function getDocEvent(eventId: string): Promise<DocEventInfo | null> {
  const supabase = await client();
  const { data: e } = await supabase
    .from("events")
    .select("id, name, organization_id, service_code, venue_name, venue_address, timezone, organizations (name, brand_name, logo_path)")
    .eq("id", eventId)
    .maybeSingle();
  if (!e) return null;
  const orgRaw = (Array.isArray(e.organizations) ? e.organizations[0] : e.organizations) as
    | { name: string; brand_name: string | null; logo_path: string | null }
    | null;
  let orgLogoUrl: string | null = null;
  if (orgRaw?.logo_path) {
    const { data: signed } = await supabase.storage.from("evidences").createSignedUrl(orgRaw.logo_path, 60 * 60);
    orgLogoUrl = signed?.signedUrl ?? null;
  }
  const { data: admin } = await supabase.rpc("is_org_admin", { p_org: e.organization_id });
  return {
    id: String(e.id),
    name: String(e.name),
    orgId: String(e.organization_id),
    orgName: orgRaw?.brand_name || orgRaw?.name || "Productora",
    orgLogoUrl,
    serviceCode: (e.service_code as string | null) ?? null,
    venue: [e.venue_name, e.venue_address].filter(Boolean).join(" · ") || null,
    timezone: String(e.timezone ?? "America/Lima"),
    isOrgAdmin: admin === true,
  };
}

/** Los moldes de la organización: los de MANDO con sus ajustes y los propios. */
export async function getTemplates(orgId: string, includeInactive = false): Promise<{ templates: MasterTemplate[]; rows: OrgTemplateRow[] }> {
  const supabase = await client();
  const { data, error } = await supabase
    .from("doc_templates")
    .select("key, title, prefix, summary, clauses, active, file_path, file_name")
    .eq("organization_id", orgId);
  const rows = (error ? [] : (data ?? [])) as OrgTemplateRow[];
  return { templates: mergeTemplates(includeInactive ? rows.map((r) => ({ ...r, active: true })) : rows), rows };
}

export type DocSignature = { name: string; image: string; signed_at: string; sha256: string };

export type EventDocument = {
  id: string;
  eventId: string;
  templateKey: string;
  templateTitle: string;
  number: string;
  data: Record<string, string>;
  items: MasterItem[];
  body: string;
  purpose: string | null;
  validUntil: string | null;
  signers: MasterSigner[];
  signatures: Record<string, DocSignature>;
  sha256: string;
  status: "vigente" | "anulado";
  annulledAt: string | null;
  annulReason: string | null;
  createdAt: string;
  createdBy: string | null;
  createdByName: string | null;
};

const DOC_COLUMNS =
  "id, event_id, template_key, template_title, number, data, items, body, purpose, valid_until, signers, signatures, sha256, status, annulled_at, annul_reason, created_at, created_by, profiles:created_by (full_name)";

function toDoc(r: Record<string, unknown>): EventDocument {
  const p = (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as { full_name?: string } | null;
  return {
    id: String(r.id),
    eventId: String(r.event_id),
    templateKey: String(r.template_key),
    templateTitle: String(r.template_title),
    number: String(r.number),
    data: (r.data as Record<string, string>) ?? {},
    items: (r.items as MasterItem[]) ?? [],
    body: String(r.body ?? ""),
    purpose: (r.purpose as string | null) ?? null,
    validUntil: (r.valid_until as string | null) ?? null,
    signers: (r.signers as MasterSigner[]) ?? [],
    signatures: (r.signatures as Record<string, DocSignature>) ?? {},
    sha256: String(r.sha256 ?? ""),
    status: r.status === "anulado" ? "anulado" : "vigente",
    annulledAt: (r.annulled_at as string | null) ?? null,
    annulReason: (r.annul_reason as string | null) ?? null,
    createdAt: String(r.created_at),
    createdBy: (r.created_by as string | null) ?? null,
    createdByName: p?.full_name ?? null,
  };
}

export async function getDocuments(eventId: string): Promise<EventDocument[]> {
  const supabase = await client();
  const { data, error } = await supabase.from("event_documents").select(DOC_COLUMNS).eq("event_id", eventId).order("created_at", { ascending: false });
  if (error || !data) return [];
  return data.map((r) => toDoc(r as Record<string, unknown>));
}

export async function getDocument(docId: string): Promise<EventDocument | null> {
  const supabase = await client();
  const { data } = await supabase.from("event_documents").select(DOC_COLUMNS).eq("id", docId).maybeSingle();
  return data ? toDoc(data as Record<string, unknown>) : null;
}

export type EventFile = {
  id: string;
  category: string;
  title: string;
  mime: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  uploadedAt: string;
  uploadedBy: string | null;
  uploadedByName: string | null;
  url: string | null;
};

/** El archivo del evento, con enlaces firmados por una hora. */
export async function getEventFiles(eventId: string): Promise<EventFile[]> {
  const supabase = await client();
  const { data, error } = await supabase
    .from("event_files")
    .select("id, category, title, file_path, mime, size_bytes, sha256, uploaded_at, uploaded_by, profiles:uploaded_by (full_name)")
    .eq("event_id", eventId)
    .is("removed_at", null)
    .order("uploaded_at", { ascending: false });
  if (error || !data) return [];
  const paths = data.map((r) => String(r.file_path));
  const { data: signed } = paths.length ? await supabase.storage.from("documentos").createSignedUrls(paths, 60 * 60) : { data: [] };
  const urlOf = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  return data.map((r) => {
    const p = (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as { full_name?: string } | null;
    return {
      id: String(r.id),
      category: String(r.category),
      title: String(r.title),
      mime: (r.mime as string | null) ?? null,
      sizeBytes: r.size_bytes == null ? null : Number(r.size_bytes),
      sha256: (r.sha256 as string | null) ?? null,
      uploadedAt: String(r.uploaded_at),
      uploadedBy: (r.uploaded_by as string | null) ?? null,
      uploadedByName: p?.full_name ?? null,
      url: urlOf.get(String(r.file_path)) ?? null,
    };
  });
}

/** Enlace firmado para bajar el archivo propio de un molde. */
export async function templateFileUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const supabase = await client();
  const { data } = await supabase.storage.from("documentos").createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}

/** Bytes del logo de la productora para el Word (se lee del almacenamiento, no por un enlace). */
export async function orgLogoBytes(orgId: string): Promise<{ data: Buffer; type: "png" | "jpg" } | null> {
  const supabase = await client();
  const { data: org } = await supabase.from("organizations").select("logo_path").eq("id", orgId).maybeSingle();
  const path = org?.logo_path as string | null | undefined;
  if (!path || !/\.(png|jpe?g)$/i.test(path)) return null;
  const { data } = await supabase.storage.from("evidences").download(path);
  if (!data) return null;
  return { data: Buffer.from(await data.arrayBuffer()), type: /\.png$/i.test(path) ? "png" : "jpg" };
}
