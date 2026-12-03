"use server";

// Acciones de operación del evento (Etapa 1). Cada una llama a una función de la base de datos, que es la
// que valida el rol, aplica el cambio en una transacción, escribe la bitácora y evalúa la criticidad.
// Aquí solo se leen los formularios y se traduce el resultado para la pantalla.

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { LAST_MINUTE_KINDS } from "@mando/core/evidence";
import { templateByKey } from "@mando/core/templates";

export type ActionState = { ok: boolean; error: string | null; message?: string | null; momentId?: string };
const OK: ActionState = { ok: true, error: null };

export type AffectedItem = {
  item_id: string;
  title: string;
  is_target: boolean;
  is_milestone: boolean;
  visible_to_viewer: boolean;
  planned_start: string;
  old_start: string;
  old_end: string;
  new_start: string;
  new_end: string;
};

export type ChangePreview = ActionState & { requestId: string | null; affected: AffectedItem[] };

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();

async function db() {
  const supabase = await createClient();
  if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Tu sesión terminó. Vuelve a ingresar.");
  return supabase;
}

/** Mensaje claro en español. Las funciones de la base ya devuelven sus errores en español. */
function friendly(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  if (/row-level security|permission denied/i.test(message)) return "No tienes permiso para hacer eso en este evento.";
  if (/fetch failed|network/i.test(message)) return "Sin conexión con el servidor. Revisa la señal e intenta de nuevo.";
  return message || "Algo falló. Intenta de nuevo.";
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const supabase = await db();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data;
}

async function run(fn: string, args: Record<string, unknown>, message?: string): Promise<ActionState> {
  try {
    await rpc(fn, args);
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ...OK, message: message ?? null };
}

// ---------------------------------------------------------------- Hoja de ruta

/** Pide el cambio y devuelve la vista previa (qué se arrastra). No mueve nada todavía. */
export async function requestChangeAction(_prev: ChangePreview, fd: FormData): Promise<ChangePreview> {
  const empty = { requestId: null, affected: [] };
  const kind = text(fd, "kind") === "move" ? "move" : "extend";
  const minutes = Number(text(fd, "minutes"));
  const sign = text(fd, "sign") === "-" ? -1 : 1;
  const newStart = text(fd, "new_start") || null; // ISO en UTC, lo arma la pantalla con la zona del evento
  if (!newStart && (!Number.isFinite(minutes) || minutes === 0)) {
    return { ok: false, error: "Elige cuántos minutos.", ...empty };
  }
  try {
    const data = (await rpc("request_change", {
      p_item: text(fd, "item_id"),
      p_kind: kind,
      p_delta_minutes: newStart ? null : Math.round(minutes) * sign,
      p_new_start: newStart,
      p_reason: text(fd, "reason") || null,
      p_raw_input: text(fd, "raw_input") || null,
      p_channel: "tap",
    })) as { request_id: string; affected: AffectedItem[] };
    // De dónde viene el cambio (decisión 65): queda en el pedido y en la versión del minuto a minuto.
    const origin = text(fd, "origin");
    if (origin) await rpc("set_change_origin", { p_request: data.request_id, p_origin: origin });
    return { ok: true, error: null, requestId: data.request_id, affected: data.affected };
  } catch (e) {
    return { ok: false, error: friendly(e), ...empty };
  }
}

export async function confirmChangeAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run("confirm_change", { p_request: text(fd, "request_id") }, "Cambio aplicado. Ya lo ve todo el equipo.");
}

export async function markItemAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const action = text(fd, "action");
  const message = action === "start" ? "Marcado: empezó." : action === "finish" ? "Marcado: terminó." : "Marcado en riesgo.";
  return run("mark_item", { p_item: text(fd, "item_id"), p_action: action }, message);
}

// ---------------------------------------------------------------- Momentos críticos

export async function createMomentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  // «Otro»: momento propio (decisión 97). Nombre, preguntas y compromisos los escribe la persona (o la IA los sugiere).
  const custom = text(fd, "template_key") === "otro";
  const template = custom ? null : templateByKey(text(fd, "template_key"));
  const lines = (key: string, max: number) =>
    text(fd, key)
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-•*\d.)\s]+/, "").trim())
      .filter(Boolean)
      .slice(0, max)
      .map((l) => l.slice(0, 200));
  const title = text(fd, "title") || template?.nombre || "";
  if (custom && title.length < 3) return { ok: false, error: "Ponle un nombre a tu momento crítico." };
  const questions = custom ? lines("questions", 12) : (template?.preguntas ?? []);
  if (custom && questions.length === 0) return { ok: false, error: "Escribe al menos una pregunta, una por línea." };
  const commitmentLabels = custom ? lines("commitment_labels", 6).map((l) => l.split(":")[0].trim()).filter(Boolean) : (template?.compromisos_tipicos ?? []);
  try {
    const supabase = await db();
    const { data, error } = await supabase.rpc("create_moment", {
      p_event: text(fd, "event_id"),
      p_route_item: text(fd, "route_item_id") || null,
      p_template_key: custom ? "otro" : (template?.clave ?? null),
      p_title: title,
      p_questions: questions,
    });
    if (error) throw error;
    const momentId = data as string;
    // Compromisos típicos de la plantilla: quedan listos para escribir lo prometido.
    for (const label of commitmentLabels) {
      const promised = text(fd, `promised:${label}`);
      if (promised) {
        const r = await supabase.rpc("add_commitment", { p_moment: momentId, p_label: label, p_promised: promised });
        if (r.error) throw r.error;
      }
    }
    refresh();
    return { ...OK, momentId };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function openMomentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run("open_moment", { p_moment: text(fd, "moment_id") });
}

export async function answerCheckAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run("answer_check", { p_check: text(fd, "check_id"), p_answer: text(fd, "answer") }, "Respuesta guardada.");
}

export async function addCommitmentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run("add_commitment", {
    p_moment: text(fd, "moment_id"),
    p_label: text(fd, "label"),
    p_promised: text(fd, "promised"),
  });
}

export async function checkCommitmentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const outcome = text(fd, "outcome");
  if (!["met", "partial", "unmet"].includes(outcome)) return { ok: false, error: "Marca cumplido, parcial o incumplido." };
  return run("check_commitment", { p_commitment: text(fd, "commitment_id"), p_found: text(fd, "found"), p_outcome: outcome });
}

export async function resolveMomentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run("resolve_moment", { p_moment: text(fd, "moment_id"), p_resolution: text(fd, "resolution") }, "Momento resuelto.");
}

// ---------------------------------------------------------------- Evidencias

/** Registra una evidencia. Si es archivo, el teléfono ya lo subió al cubo privado y calculó su huella. */
export async function addEvidenceAction(input: {
  eventId: string;
  kind: "photo" | "audio" | "video" | "document" | "note";
  filePath?: string | null;
  note?: string | null;
  sha256?: string | null;
  capturedAt?: string | null;
  routeItemId?: string | null;
  momentId?: string | null;
  alertId?: string | null;
  visible?: boolean;
}): Promise<ActionState> {
  return run(
    "add_evidence",
    {
      p_event: input.eventId,
      p_kind: input.kind,
      p_file_path: input.filePath ?? null,
      p_note: input.note?.trim() || null,
      p_sha256: input.sha256 ?? null,
      p_captured_at: input.capturedAt ?? null,
      p_route_item: input.routeItemId ?? null,
      p_moment: input.momentId ?? null,
      p_alert: input.alertId ?? null,
      p_visible: input.visible ?? true,
    },
    "Evidencia guardada con hora del servidor.",
  );
}

/** Momento wow o eventualidad, de un toque (decisión 67). El wow lo ve el cliente; la eventualidad, solo el equipo. */
export async function markMomentAction(input: {
  eventId: string;
  tag: "wow" | "eventualidad";
  note?: string | null;
  filePath?: string | null;
  sha256?: string | null;
  capturedAt?: string | null;
}): Promise<ActionState> {
  return run(
    "mark_moment",
    {
      p_event: input.eventId,
      p_tag: input.tag,
      p_note: input.note?.trim() || null,
      p_file_path: input.filePath ?? null,
      p_sha256: input.sha256 ?? null,
      p_captured_at: input.capturedAt ?? null,
    },
    input.tag === "wow" ? "Momento wow guardado. Ya lo ve el cliente." : "Eventualidad anotada. Queda para el cierre.",
  );
}

/** Último minuto: lo que llegó a última hora, con su comprobante si lo hay. Queda en la bitácora. */
export type ChangeState = ActionState & { window?: string | null };

const WINDOW_TEXT: Record<string, string> = {
  con_tiempo: "Cambio registrado en la bitácora.",
  "48h": "Cambio registrado: quedó marcado como de 48 horas antes y avisado a la cadena de mando.",
  "24h": "Cambio registrado: quedó marcado como de 24 horas antes y avisado a la cadena de mando.",
  ultimo_minuto: "Cambio registrado como de último minuto, con aviso a la cadena de mando.",
};

/** «Registrar un cambio» (decisión 108): una sola entrada. El servidor pone la urgencia y avisa. */
export async function lastMinuteAction(input: {
  eventId: string;
  kind: string;
  note: string;
  filePath?: string | null;
  sha256?: string | null;
  capturedAt?: string | null;
}): Promise<ChangeState> {
  const kind = LAST_MINUTE_KINDS.find((k) => k.clave === input.kind);
  if (!kind) return { ok: false, error: "Elige qué cambia." };
  try {
    const supabase = await createClient();
    if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
    const { data, error } = await supabase.rpc("register_change", {
      p_event: input.eventId,
      p_type: kind.clave,
      p_label: kind.nombre,
      p_change_kind: kind.cambia,
      p_note: input.note.trim(),
      p_file_path: input.filePath ?? null,
      p_sha256: input.sha256 ?? null,
      p_captured_at: input.capturedAt ?? null,
    });
    if (error) throw error;
    const window = (data as { window?: string } | null)?.window ?? null;
    refresh();
    return { ok: true, error: null, message: WINDOW_TEXT[window ?? "con_tiempo"] ?? WINDOW_TEXT.con_tiempo, window };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

/** Actividades que todavía se pueden mover, para «Cambio de horario» (decisión 114). */
export type MovableItem = { id: string; title: string; start: string };

export async function movableItemsAction(eventId: string): Promise<MovableItem[]> {
  try {
    const supabase = await db();
    const { data, error } = await supabase
      .from("route_items")
      .select("id, title, current_start, status")
      .eq("event_id", eventId)
      .in("status", ["pending", "moved", "at_risk", "in_progress"])
      .order("current_start");
    if (error) throw error;
    return (data ?? []).map((r) => ({ id: r.id as string, title: r.title as string, start: r.current_start as string }));
  } catch {
    return [];
  }
}

/**
 * «Cambio de horario» en un solo paso (decisión 114): mueve la actividad (y arrastra las siguientes, como «Mover hora»)
 * y deja el cambio registrado con su urgencia y aviso a la cadena de mando. Si mover falla, no se registra nada.
 */
export async function scheduleChangeAction(input: {
  eventId: string;
  itemId: string;
  minutes: number;
  note?: string | null;
  filePath?: string | null;
  sha256?: string | null;
  capturedAt?: string | null;
}): Promise<ChangeState> {
  const kind = LAST_MINUTE_KINDS.find((k) => k.clave === "horario");
  const minutes = Math.round(Number(input.minutes));
  if (!kind) return { ok: false, error: "Elige qué cambia." };
  if (!input.itemId) return { ok: false, error: "Elige qué actividad se mueve." };
  if (!Number.isFinite(minutes) || minutes === 0 || Math.abs(minutes) > 24 * 60) return { ok: false, error: "Elige cuántos minutos." };
  const extra = (input.note ?? "").trim();
  try {
    const req = (await rpc("request_change", {
      p_item: input.itemId,
      p_kind: "move",
      p_delta_minutes: minutes,
      p_new_start: null,
      p_reason: extra || null,
      p_raw_input: null,
      p_channel: "tap",
    })) as { request_id: string; affected: AffectedItem[] };
    await rpc("confirm_change", { p_request: req.request_id });
    const target = req.affected.find((a) => a.is_target);
    const dragged = req.affected.length - 1;
    const what = `«${target?.title ?? "La actividad"}» se ${minutes > 0 ? "corre" : "adelanta"} ${Math.abs(minutes)} min`;
    const note = [what + (dragged > 0 ? ` y arrastra ${dragged} ${dragged === 1 ? "actividad" : "actividades"}` : ""), extra].filter(Boolean).join(". ");
    const supabase = await db();
    const { data, error } = await supabase.rpc("register_change", {
      p_event: input.eventId,
      p_type: kind.clave,
      p_label: kind.nombre,
      p_change_kind: kind.cambia,
      p_note: note.slice(0, 500),
      p_file_path: input.filePath ?? null,
      p_sha256: input.sha256 ?? null,
      p_captured_at: input.capturedAt ?? null,
    });
    if (error) throw error;
    const window = (data as { window?: string } | null)?.window ?? null;
    refresh();
    const moved = `Listo: ${what}${dragged > 0 ? ` y ${dragged === 1 ? "se movió 1 actividad más" : `se movieron ${dragged} actividades más`}` : ""}. `;
    return { ok: true, error: null, message: moved + (WINDOW_TEXT[window ?? "con_tiempo"] ?? WINDOW_TEXT.con_tiempo), window };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

// ---------------------------------------------------------------- Alertas

export async function raiseAlertAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const level = Number(text(fd, "level"));
  return run(
    "raise_alert",
    {
      p_event: text(fd, "event_id"),
      p_level: Number.isInteger(level) ? level : 2,
      p_title: text(fd, "title"),
      p_detail: text(fd, "detail") || null,
      p_entity_type: text(fd, "route_item_id") ? "route_item" : null,
      p_entity_id: text(fd, "route_item_id") || null,
    },
    "Alerta levantada.",
  );
}

export async function ackAlertAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run("ack_alert", { p_alert: text(fd, "alert_id") });
}

export async function resolveAlertAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run("resolve_alert", { p_alert: text(fd, "alert_id"), p_note: text(fd, "note") || null });
}

/** Reglas por reloj (retrasos, momentos sin resolver, permisos). La pantalla del equipo la llama cada minuto. */
export async function evaluateClockRulesAction(eventId: string): Promise<number> {
  try {
    const n = Number(await rpc("evaluate_clock_rules", { p_event: eventId }));
    if (n > 0) refresh();
    return n;
  } catch {
    return 0; // sin señal o sin permiso: se reintenta en el siguiente minuto
  }
}
