"use server";

// After Party (decisión 151). Cada acción llama a una función de la base, que valida el papel, escribe el historial
// y la bitácora interna. Aquí solo se leen los formularios.

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type ApState = { ok: boolean; error: string | null; message?: string | null; id?: string | null };

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const num = (fd: FormData, key: string) => {
  const v = text(fd, key).replace(/,/g, "");
  return v === "" ? null : Number(v);
};

function friendly(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  if (/row-level security|permission denied/i.test(message)) return "No tienes permiso para hacer eso en este After Party.";
  if (/fetch failed|network/i.test(message)) return "Sin conexión con el servidor. Revisa la señal e intenta de nuevo.";
  if (/does not exist/i.test(message)) return "Falta instalar la pieza 48 (After Party) en la base de datos.";
  return message || "Algo falló. Intenta de nuevo.";
}

async function run(fn: string, args: Record<string, unknown>, message?: string): Promise<ApState> {
  let id: string | null = null;
  try {
    const supabase = await createClient();
    if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Tu sesión terminó. Vuelve a ingresar.");
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw error;
    id = typeof data === "string" ? data : null;
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message: message ?? null, id };
}

/** Datos del gasto tal como los espera la base (ap_add_expense / ap_edit_expense). */
export type ExpenseInput = {
  amount: number;
  currency: "PEN" | "USD";
  fx_rate?: number | null;
  category: string;
  payment_method: string;
  doc_type: string;
  doc_number?: string | null;
  ruc?: string | null;
  igv_amount?: number | null;
  declaration?: boolean;
  provider_id?: string | null;
  provider_name?: string | null;
  paid_by?: string | null;
  responsible_id?: string | null;
  receipt_path?: string | null;
  receipt_sha256?: string | null;
  comment?: string | null;
  split_method: "igual" | "monto" | "porcentaje";
  shares: { member: string; value: number }[];
  client_request_id?: string | null;
};

export async function addExpenseAction(eventId: string, input: ExpenseInput): Promise<ApState> {
  return run("ap_add_expense", { p_event: eventId, p: input }, "Gasto guardado.");
}

export async function editExpenseAction(expenseId: string, input: ExpenseInput, reason: string): Promise<ApState> {
  return run("ap_edit_expense", { p_expense: expenseId, p: input, p_reason: reason }, "Cambio guardado. Queda en el historial.");
}

export async function reviewExpenseAction(_prev: ApState, fd: FormData): Promise<ApState> {
  const approve = text(fd, "decision") === "aprobar";
  return run("ap_review_expense", { p_expense: text(fd, "expense_id"), p_approve: approve, p_note: text(fd, "note") || null }, approve ? "Aprobado." : "Observado: vuelve a quien lo registró.");
}

export async function voidExpenseAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_void_expense", { p_expense: text(fd, "expense_id"), p_reason: text(fd, "reason") }, "Gasto anulado. Queda tachado con su motivo.");
}

export async function recordPaymentAction(input: {
  eventId: string;
  kind: "pago" | "adelanto";
  from: string;
  to: string;
  amount: number;
  method: string;
  proofPath: string | null;
  proofSha: string | null;
  note: string | null;
}): Promise<ApState> {
  return run(
    "ap_record_payment",
    {
      p_event: input.eventId,
      p_kind: input.kind,
      p_from: input.from,
      p_to: input.to,
      p_amount: input.amount,
      p_method: input.method,
      p_proof_path: input.proofPath,
      p_proof_sha256: input.proofSha,
      p_note: input.note,
    },
    input.kind === "adelanto" ? "Adelanto registrado." : "Pago registrado con su constancia.",
  );
}

export async function confirmPaymentAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_confirm_payment", { p_payment: text(fd, "payment_id") }, "Confirmado: lo recibiste.");
}

export async function voidPaymentAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_void_payment", { p_payment: text(fd, "payment_id"), p_reason: text(fd, "reason") }, "Pago anulado.");
}

export async function addMemberAction(_prev: ApState, fd: FormData): Promise<ApState> {
  const profile = text(fd, "profile_id");
  return run(
    "ap_add_member",
    { p_event: text(fd, "event_id"), p_profile: profile || null, p_name: text(fd, "name") || null, p_phone: text(fd, "phone") || null, p_role: text(fd, "role") || "registra" },
    profile ? "Listo, ya está en el After Party." : "Listo. Copia su enlace privado y envíaselo por WhatsApp.",
  );
}

export async function setMemberAction(_prev: ApState, fd: FormData): Promise<ApState> {
  const active = text(fd, "active");
  return run(
    "ap_set_member",
    { p_member: text(fd, "member_id"), p_role: text(fd, "role") || null, p_active: active === "" ? null : active === "si" },
    "Guardado.",
  );
}

export async function openAfterPartyAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_open", { p_event: text(fd, "event_id") }, "After Party abierto.");
}

export async function setCommitmentAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run(
    "ap_set_commitment",
    {
      p_event: text(fd, "event_id"),
      p_provider: text(fd, "provider_id"),
      p_promised: text(fd, "promised") || null,
      p_agreed: num(fd, "agreed"),
      p_delivered: text(fd, "delivered") || "pendiente",
      p_note: text(fd, "note") || null,
    },
    "Guardado.",
  );
}

export async function rateProviderAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run(
    "ap_rate_provider",
    { p_event: text(fd, "event_id"), p_provider: text(fd, "provider_id"), p_stars: Number(text(fd, "stars")), p_comment: text(fd, "comment") || null, p_rehire: text(fd, "rehire") || "si" },
    "Calificación guardada para el próximo evento.",
  );
}

export async function setBudgetCategoryAction(_prev: ApState, fd: FormData): Promise<ApState> {
  return run("ap_set_budget_category", { p_line: text(fd, "line_id"), p_category: text(fd, "category") || null }, "Rubro asignado.");
}

export async function answerRetroAction(_prev: ApState, fd: FormData): Promise<ApState> {
  const links = fd.getAll("link").map(String);
  return run(
    "ap_answer_retro",
    {
      p_event: text(fd, "event_id"),
      p_question: Number(text(fd, "question")),
      p_answer: text(fd, "answer"),
      p_moments: links.filter((l) => l.startsWith("m:")).map((l) => l.slice(2)),
      p_alerts: links.filter((l) => l.startsWith("a:")).map((l) => l.slice(2)),
    },
    "Respuesta guardada.",
  );
}

export async function sendReportAction(_prev: ApState, fd: FormData): Promise<ApState> {
  if (text(fd, "confirm") !== "si") return { ok: false, error: "Marca la casilla para confirmar el envío." };
  return run("ap_send_report", { p_event: text(fd, "event_id") }, "Informe enviado. El After Party quedó cerrado.");
}

export async function saveApSettingsAction(_prev: ApState, fd: FormData): Promise<ApState> {
  const lines = (key: string) =>
    text(fd, key)
      .split(/\n|,/)
      .map((s) => s.trim())
      .filter(Boolean);
  return run(
    "ap_save_settings",
    {
      p_org: text(fd, "org_id"),
      p: {
        enabled: text(fd, "enabled") === "si",
        mode: text(fd, "mode") === "cierre" ? "cierre" : "fiesta",
        currency: text(fd, "currency") || "PEN",
        igv_rate: (num(fd, "igv") ?? 18) / 100,
        auto_approve_below: num(fd, "auto_approve_below") ?? 100,
        no_receipt_max: num(fd, "no_receipt_max") ?? 50,
        close_hours: num(fd, "close_hours") ?? 72,
        categories: lines("categories"),
        payment_methods: lines("payment_methods"),
      },
    },
    "Configuración guardada. Rige para los After Party que se abran desde ahora.",
  );
}
