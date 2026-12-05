"use server";

// Documentos máster (decisión 144). Cada acción llama a una función de la base, que valida el rol, numera,
// guarda la huella y escribe la bitácora. El texto del documento se arma aquí, en el servidor, con el molde
// de la organización: lo que llega del teléfono son solo los valores llenados y las firmas.

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getDocEvent, getTemplates } from "@/lib/documentos";
import {
  cleanItems,
  cleanPrefix,
  formatDateEs,
  missingFields,
  renderClauses,
  FILE_CATEGORIES,
  MAX_SIGNATURE_CHARS,
  type MasterItem,
} from "@mando/core/master-docs";
import { formatTime, zonedDate, zoneLabel } from "@mando/core/time";

export type DocResult = { ok: boolean; error: string | null; id?: string; number?: string; key?: string };

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Tu sesión terminó. Vuelve a ingresar.");
  return supabase;
}

function friendly(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  if (/row-level security|permission denied/i.test(message)) return "No tienes permiso para hacer eso en este evento.";
  if (/fetch failed|network/i.test(message)) return "Sin conexión con el servidor. Revisa la señal e intenta de nuevo.";
  if (/event_documents|doc_templates|event_files|create_event_document|does not exist/i.test(message))
    return "Falta instalar la pieza 44 de la base de datos (Documentos máster).";
  return message || "Algo falló. Intenta de nuevo.";
}

type SignatureInput = { name: string; image: string };

function cleanSignature(s: SignatureInput | undefined | null): SignatureInput | null {
  if (!s || typeof s.image !== "string" || typeof s.name !== "string") return null;
  if (!s.image.startsWith("data:image/png;base64,") || s.image.length > MAX_SIGNATURE_CHARS) return null;
  return { name: s.name.trim().slice(0, 120), image: s.image };
}

/** Fecha y hora del servidor, en la zona del evento: «5 de diciembre de 2026, 10:42 (hora de Lima)». */
function serverStamp(timeZone: string): string {
  const now = new Date().toISOString();
  return `${formatDateEs(zonedDate(now, timeZone))}, ${formatTime(now, timeZone)} (hora de ${zoneLabel(timeZone)})`;
}

export async function createDocumentAction(input: {
  eventId: string;
  templateKey: string;
  values: Record<string, string>;
  items: MasterItem[];
  signatures: Record<string, SignatureInput>;
}): Promise<DocResult> {
  try {
    const supabase = await db();
    const event = await getDocEvent(input.eventId);
    if (!event) return { ok: false, error: "No encontré el evento." };
    const { templates } = await getTemplates(event.orgId);
    const t = templates.find((x) => x.key === input.templateKey);
    if (!t) return { ok: false, error: "Ese molde ya no está disponible." };

    // Solo los campos del molde, recortados.
    const values: Record<string, string> = {};
    for (const f of t.fields) {
      const v = String(input.values?.[f.key] ?? "").trim();
      values[f.key] = v.slice(0, f.type === "textarea" ? 3000 : 300);
    }
    const missing = missingFields(t, values);
    if (missing.length) return { ok: false, error: `Falta llenar: ${missing.join(", ")}.` };
    const items = t.items ? cleanItems(input.items ?? []) : [];
    if (t.items && !items.length) return { ok: false, error: "Agrega al menos un ítem en el detalle." };

    const signatures: Record<string, SignatureInput> = {};
    for (const s of t.signers) {
      const sig = cleanSignature(input.signatures?.[s.role]);
      if (sig) signatures[s.role] = sig;
    }

    const body = renderClauses(t.clauses, values, {
      evento: event.name,
      numero: "{{numero}}",
      fecha: serverStamp(event.timezone),
      lugar_evento: event.venue ?? "",
    });
    const { data, error } = await supabase.rpc("create_event_document", {
      p_event: input.eventId,
      p_doc: {
        template_key: t.key,
        template_title: t.title,
        prefix: t.prefix,
        body,
        data: values,
        items,
        signers: t.signers,
        signatures,
        purpose: t.expires ? values.proposito : null,
        valid_until: t.expires ? values.vigente_hasta : null,
      },
    });
    if (error) throw error;
    const r = data as { id: string; number: string };
    refresh();
    return { ok: true, error: null, id: r.id, number: r.number };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function signDocumentAction(docId: string, role: string, signature: SignatureInput): Promise<DocResult> {
  try {
    const sig = cleanSignature(signature);
    if (!sig) return { ok: false, error: "La firma no es válida. Firma de nuevo con el dedo." };
    if (!sig.name) return { ok: false, error: "Escribe el nombre de quien firma." };
    const supabase = await db();
    const { error } = await supabase.rpc("sign_event_document", { p_doc: docId, p_role: role, p_signature: sig });
    if (error) throw error;
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function annulDocumentAction(docId: string, reason: string): Promise<DocResult> {
  try {
    const supabase = await db();
    const { error } = await supabase.rpc("annul_event_document", { p_doc: docId, p_reason: reason });
    if (error) throw error;
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function saveTemplateAction(input: {
  orgId: string;
  key: string | null;
  title: string;
  prefix: string;
  summary: string;
  clauses: string;
  active: boolean;
  file?: { path: string; name: string } | null;
}): Promise<DocResult> {
  try {
    const supabase = await db();
    const patch: Record<string, unknown> = {
      title: input.title,
      prefix: cleanPrefix(input.prefix),
      summary: input.summary,
      clauses: input.clauses,
      active: input.active,
    };
    if (input.file !== undefined) {
      patch.file_path = input.file?.path ?? null;
      patch.file_name = input.file?.name ?? null;
    }
    const { data, error } = await supabase.rpc("save_doc_template", { p_org: input.orgId, p_key: input.key, p_patch: patch });
    if (error) throw error;
    refresh();
    return { ok: true, error: null, key: String(data) };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function resetTemplateAction(orgId: string, key: string): Promise<DocResult> {
  try {
    const supabase = await db();
    const { error } = await supabase.rpc("reset_doc_template", { p_org: orgId, p_key: key });
    if (error) throw error;
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

const CATEGORY_KEYS = new Set<string>(FILE_CATEGORIES.map((c) => c.key));

export async function addEventFileAction(input: {
  eventId: string;
  path: string;
  title: string;
  category: string;
  mime: string;
  size: number;
  sha256: string;
}): Promise<DocResult> {
  try {
    const supabase = await db();
    const { error } = await supabase.rpc("add_event_file", {
      p_event: input.eventId,
      p_file: {
        file_path: input.path,
        title: input.title.trim().slice(0, 200),
        category: CATEGORY_KEYS.has(input.category) ? input.category : "otros",
        mime: input.mime,
        size_bytes: input.size,
        sha256: input.sha256,
      },
    });
    if (error) throw error;
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function moveEventFileAction(fileId: string, category: string): Promise<DocResult> {
  try {
    const supabase = await db();
    const { error } = await supabase.rpc("move_event_file", { p_file: fileId, p_category: category });
    if (error) throw error;
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function removeEventFileAction(fileId: string): Promise<DocResult> {
  try {
    const supabase = await db();
    const { error } = await supabase.rpc("remove_event_file", { p_file: fileId });
    if (error) throw error;
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}
