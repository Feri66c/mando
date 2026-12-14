import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { ApMemberKind, ApRole, DocType, ExpenseStatus, Lights, SplitMethod } from "@mando/core/after-party";

// After Party (decisión 151). Todo pasa por la seguridad de la base: cada persona recibe solo lo que su papel le deja ver.

async function client() {
  const supabase = await createClient();
  if (!supabase) redirect("/ingresar");
  return supabase;
}

export type ApMember = {
  id: string;
  kind: ApMemberKind;
  name: string;
  role: ApRole | null;
  profile: string | null;
  active: boolean;
  phone: string | null;
  token: string | null;
};
export type ApSettings = {
  currency: string;
  igv_rate: number;
  auto_approve_below: number;
  no_receipt_max: number;
  close_hours: number;
  categories: string[];
  payment_methods: string[];
};
export type ApSummary =
  | { open: false; role: null; enabled: boolean }
  | {
      open: true;
      role: ApRole;
      me: string | null;
      status: "abierto" | "cerrado";
      opened_at: string;
      deadline_at: string;
      closed_at: string | null;
      settings: ApSettings;
      members: ApMember[];
      balances: { member: string; balance: number }[];
      suggestions: { from: string; to: string; amount: number }[];
      total: number | null;
      pending: number | null;
      lights: Lights | null;
    };

/** Lo que ve la persona en el After Party del evento (una lectura). Null en «role» = no está invitada. */
export const getApSummary = cache(async function getApSummary(eventId: string): Promise<ApSummary> {
  const supabase = await client();
  const { data, error } = await supabase.rpc("ap_summary", { p_event: eventId });
  if (error) {
    // Si la pieza 48 aún no está instalada, la pantalla lo dice en vez de romperse.
    if (/ap_summary|function .* does not exist/i.test(error.message)) return { open: false, role: null, enabled: false };
    throw error;
  }
  const s = data as ApSummary;
  if (s.open) {
    s.balances = s.balances.map((b) => ({ ...b, balance: Number(b.balance) }));
    s.suggestions = s.suggestions.map((x) => ({ ...x, amount: Number(x.amount) }));
  }
  return s;
});

export type Expense = {
  id: string;
  number: number;
  amount: number;
  currency: string;
  fx_rate: number;
  amount_pen: number;
  igv_amount: number;
  doc_type: DocType;
  doc_number: string | null;
  ruc: string | null;
  category: string;
  provider_id: string | null;
  provider_name: string | null;
  paid_by: string;
  payment_method: string;
  responsible_id: string | null;
  receipt_path: string | null;
  receipt_sha256: string | null;
  comment: string | null;
  spent_at: string;
  split_method: SplitMethod;
  reimbursable: boolean;
  client_request_id: string | null;
  status: ExpenseStatus;
  review_note: string | null;
  void_reason: string | null;
  created_by: string;
  created_at: string;
  shares: { member_id: string; value: number; amount: number }[];
};

const EXPENSE_COLUMNS =
  "id, number, amount, currency, fx_rate, amount_pen, igv_amount, doc_type, doc_number, ruc, category, provider_id, provider_name, paid_by, payment_method, responsible_id, receipt_path, receipt_sha256, comment, spent_at, split_method, reimbursable, client_request_id, status, review_note, void_reason, created_by, created_at, shares:expense_shares(member_id, value, amount)";

function normalize(row: Record<string, unknown>): Expense {
  const e = row as unknown as Expense;
  return {
    ...e,
    amount: Number(e.amount),
    amount_pen: Number(e.amount_pen),
    igv_amount: Number(e.igv_amount),
    fx_rate: Number(e.fx_rate),
    shares: (e.shares ?? []).map((s) => ({ ...s, value: Number(s.value), amount: Number(s.amount) })),
  };
}

export async function getExpenses(eventId: string): Promise<Expense[]> {
  const supabase = await client();
  const { data, error } = await supabase.from("expenses").select(EXPENSE_COLUMNS).eq("event_id", eventId).order("number", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => normalize(r as Record<string, unknown>));
}

export async function getExpense(eventId: string, expenseId: string) {
  const supabase = await client();
  const { data, error } = await supabase.from("expenses").select(EXPENSE_COLUMNS).eq("event_id", eventId).eq("id", expenseId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const expense = normalize(data as Record<string, unknown>);
  const [{ data: history }, receipt] = await Promise.all([
    supabase.from("expense_history").select("id, at, actor_id, action, before, after, reason").eq("expense_id", expenseId).order("id"),
    signed(expense.receipt_path),
  ]);
  return { expense, history: (history ?? []) as HistoryRow[], receiptUrl: receipt };
}

export type HistoryRow = {
  id: number;
  at: string;
  actor_id: string | null;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
};

export type Payment = {
  id: string;
  kind: "pago" | "adelanto";
  from_member: string;
  to_member: string;
  amount: number;
  method: string;
  proof_path: string | null;
  note: string | null;
  paid_at: string;
  created_by: string;
  confirmed_at: string | null;
  void_reason: string | null;
};

export async function getPayments(eventId: string): Promise<Payment[]> {
  const supabase = await client();
  const { data, error } = await supabase
    .from("ap_payments")
    .select("id, kind, from_member, to_member, amount, method, proof_path, note, paid_at, created_by, confirmed_at, void_reason")
    .eq("event_id", eventId)
    .order("paid_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((p) => ({ ...(p as Payment), amount: Number(p.amount) }));
}

/** Enlace firmado por una hora a un archivo del cubo privado (solo si la base deja leerlo). */
export async function signed(path: string | null): Promise<string | null> {
  if (!path) return null;
  const supabase = await client();
  const { data } = await supabase.storage.from("after-party").createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}

export async function getNames(profileIds: string[]): Promise<Record<string, string>> {
  const ids = [...new Set(profileIds.filter(Boolean))];
  if (ids.length === 0) return {};
  const supabase = await client();
  const { data } = await supabase.from("profiles").select("id, full_name").in("id", ids);
  return Object.fromEntries((data ?? []).map((p) => [p.id as string, (p.full_name as string) ?? "Sin nombre"]));
}

export async function getProviders(eventId: string, organizationId: string | null) {
  const supabase = await client();
  const { data } = organizationId
    ? await supabase.from("providers").select("id, name, service").eq("organization_id", organizationId).order("name")
    : { data: [] };
  const list = (data ?? []) as { id: string; name: string; service: string | null }[];
  void eventId;
  return list;
}

export async function getClientRequests(eventId: string) {
  const supabase = await client();
  const { data } = await supabase.from("client_requests").select("id, body, created_at").eq("event_id", eventId).order("created_at", { ascending: false }).limit(30);
  return (data ?? []) as { id: string; body: string; created_at: string }[];
}

export type BudgetVsReal = {
  budget_total: number | null;
  real_total: number;
  reimbursable_total: number;
  rows: { category: string; planned: number; real: number; reimbursable: number }[];
  unassigned: { id: string; title: string; amount: number }[];
};

export async function getBudgetVsReal(eventId: string): Promise<BudgetVsReal> {
  const supabase = await client();
  const { data, error } = await supabase.rpc("ap_budget_vs_real", { p_event: eventId });
  if (error) throw error;
  const v = data as BudgetVsReal;
  return {
    budget_total: v.budget_total === null ? null : Number(v.budget_total),
    real_total: Number(v.real_total),
    reimbursable_total: Number(v.reimbursable_total),
    rows: v.rows.map((r) => ({ ...r, planned: Number(r.planned), real: Number(r.real), reimbursable: Number(r.reimbursable) })),
    unassigned: v.unassigned.map((u) => ({ ...u, amount: Number(u.amount) })),
  };
}

export type ApProvider = {
  id: string;
  name: string;
  service: string | null;
  paid: number | null;
  agreed: number | null;
  promised: string | null;
  delivered: string;
  note: string | null;
  my_stars: number | null;
  my_rehire: string | null;
  avg_stars: number | null;
};

export async function getApProviders(eventId: string): Promise<ApProvider[]> {
  const supabase = await client();
  const { data, error } = await supabase.rpc("ap_providers", { p_event: eventId });
  if (error) throw error;
  return ((data ?? []) as ApProvider[]).map((p) => ({
    ...p,
    paid: p.paid === null ? null : Number(p.paid),
    agreed: p.agreed === null ? null : Number(p.agreed),
    avg_stars: p.avg_stars === null ? null : Number(p.avg_stars),
  }));
}

export async function getRetro(eventId: string, userId: string) {
  const supabase = await client();
  const [{ data: answers }, { data: moments }, { data: alerts }] = await Promise.all([
    supabase.from("retro_answers").select("profile_id, question, answer, moment_ids, alert_ids").eq("event_id", eventId),
    supabase.from("critical_moments").select("id, title, status, opened_at").eq("event_id", eventId).order("opened_at", { ascending: true }),
    supabase.from("alerts").select("id, title, level, raised_at").eq("event_id", eventId).gte("level", 3).order("raised_at", { ascending: true }).limit(40),
  ]);
  const all = (answers ?? []) as { profile_id: string; question: number; answer: string; moment_ids: string[]; alert_ids: string[] }[];
  return {
    mine: all.filter((a) => a.profile_id === userId),
    others: all.filter((a) => a.profile_id !== userId),
    moments: (moments ?? []) as { id: string; title: string; status: string; opened_at: string | null }[],
    alerts: (alerts ?? []) as { id: string; title: string; level: number; raised_at: string }[],
  };
}

export type ReportContent = {
  event: { name: string; client: string | null; venue: string | null; starts_at: string | null; ends_at: string | null; closed_at: string | null; timezone: string; code: string | null };
  company: string | null;
  moments: { total: number; done: number };
  alerts: { total: number; resolved: number };
  evidences: number;
  reimbursables: {
    number: number;
    date: string;
    category: string;
    provider: string | null;
    doc_type: DocType;
    doc_number: string | null;
    ruc: string | null;
    amount: number;
    igv: number;
    reason: string | null;
    receipt: string | null;
    receipt_sha256: string | null;
  }[];
  reimbursable_total: number;
  lights?: Lights;
  version?: number;
  sent_at?: string;
  sha256?: string;
};

export async function getReportPreview(eventId: string): Promise<ReportContent> {
  const supabase = await client();
  const { data, error } = await supabase.rpc("ap_report_preview", { p_event: eventId });
  if (error) throw error;
  return data as ReportContent;
}

export async function getClientReport(eventId: string): Promise<ReportContent | null> {
  const supabase = await client();
  const { data, error } = await supabase.rpc("ap_client_report", { p_event: eventId });
  if (error) return null;
  return (data as ReportContent | null) ?? null;
}

export async function getApSettings(organizationId: string) {
  const supabase = await client();
  const { data } = await supabase.from("after_party_settings").select("*").eq("organization_id", organizationId).maybeSingle();
  return data as (ApSettings & { enabled: boolean; mode?: "fiesta" | "cierre" }) | null;
}

export async function getEventOrg(eventId: string): Promise<string | null> {
  const supabase = await client();
  const { data } = await supabase.from("events").select("organization_id").eq("id", eventId).maybeSingle();
  return (data?.organization_id as string) ?? null;
}

export async function getOrgPeople(organizationId: string) {
  const supabase = await client();
  const { data } = await supabase.from("organization_members").select("profile_id, profiles(full_name)").eq("organization_id", organizationId);
  return ((data ?? []) as unknown as { profile_id: string; profiles: { full_name: string | null } | null }[]).map((r) => ({
    id: r.profile_id,
    name: r.profiles?.full_name ?? "Sin nombre",
  }));
}

// --------------------------------------------------------------------------- Modo fiesta (decisión 160, pieza 50)

export type PartyMember = { id: string; name: string; profile: string | null; rsvp: "voy" | "no_voy" | null; organizer: boolean; token: string | null };
export type PartyView = {
  mode: "fiesta";
  role: ApRole;
  me: string | null;
  status: "abierto" | "cerrado";
  closed_at: string | null;
  party_at: string | null;
  party_place: string | null;
  party_note: string | null;
  /** Qué se arma (decisión 161). Sin valor mientras la pieza 51 no esté instalada o nadie lo haya definido. */
  style?: string | null;
  vote_open?: boolean;
  invite_text?: string | null;
  /** Plantilla con foto elegida ('' = ninguna). Sin valor mientras la pieza 52 no esté instalada. */
  invite_template?: string;
  votes?: { style: string; n: number }[];
  my_vote?: string | null;
  facts?: { event: string; days: number; activities: number; team: number };
  categories: string[];
  payment_methods: string[];
  members: PartyMember[];
  items: { id: string; title: string; qty?: string | null; serves?: number | null; taken_by: string | null; expense: string | null; mine: boolean }[];
  rides: { id: string; driver: string; rider: string; pickup: string | null }[];
  expenses: { id: string; number: number; what: string | null; amount: number; category: string; paid_by: string; method: string; mine: boolean; shares: string[] }[];
  payments: { id: string; from: string; to: string; amount: number; method: string; note: string | null; confirmed: boolean }[];
  balances: { member: string; balance: number }[];
  suggestions: { from: string; to: string; amount: number }[];
  total: number;
};

/** La fiesta del equipo, en una lectura. Null si no hay After Party en modo fiesta o la persona no está invitada. */
export const getPartyView = cache(async function getPartyView(eventId: string): Promise<PartyView | null> {
  const supabase = await client();
  const { data, error } = await supabase.rpc("ap_party_view", { p_event: eventId });
  if (error) {
    // Sin la pieza 50 instalada no hay modo fiesta: la pantalla sigue con el cierre de cuentas.
    if (/ap_party_view|function .* does not exist/i.test(error.message)) return null;
    throw error;
  }
  const v = data as PartyView | { mode: "cierre" } | null;
  if (!v || v.mode !== "fiesta") return null;
  v.expenses = v.expenses.map((e) => ({ ...e, amount: Number(e.amount) }));
  v.payments = v.payments.map((p) => ({ ...p, amount: Number(p.amount) }));
  v.balances = v.balances.map((b) => ({ ...b, balance: Number(b.balance) }));
  v.suggestions = v.suggestions.map((x) => ({ ...x, amount: Number(x.amount) }));
  v.total = Number(v.total);
  return v;
});

/** ¿Está instalada la pieza 50? Sin ella la app sigue como antes: solo el cierre de cuentas. */
export const isFiestaInstalled = cache(async function isFiestaInstalled(): Promise<boolean> {
  const supabase = await client();
  const { error } = await supabase.from("after_party_settings").select("mode").limit(1);
  return !error;
});
