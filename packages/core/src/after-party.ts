// MANDO After Party (decisión 151): lógica común del cierre de cuentas. La base decide y valida; aquí solo se
// arma lo que ve el teléfono antes de guardar (vista previa del reparto), las etiquetas, el semáforo y el CSV.

export type ApRole = "registra" | "aprueba" | "paga";
export type ApMemberKind = "persona" | "empresa" | "cliente";
export type SplitMethod = "igual" | "monto" | "porcentaje";
export type DocType = "factura" | "boleta" | "recibo_honorarios" | "ticket" | "sin_comprobante";
export type ExpenseStatus = "por_aprobar" | "aprobado" | "observado" | "anulado";

export const AP_ROLE_LABEL: Record<ApRole, string> = { registra: "Registra", aprueba: "Aprueba", paga: "Paga" };
export const AP_ROLE_HINT: Record<ApRole, string> = {
  registra: "Ve lo suyo y lo repartido con él",
  aprueba: "Ve todo y aprueba los gastos",
  paga: "Ve lo aprobado y registra los pagos",
};
export const DOC_TYPE_LABEL: Record<DocType, string> = {
  factura: "Factura",
  boleta: "Boleta",
  recibo_honorarios: "Recibo por honorarios",
  ticket: "Ticket",
  sin_comprobante: "Sin comprobante",
};
export const STATUS_LABEL: Record<ExpenseStatus, string> = {
  por_aprobar: "por aprobar",
  aprobado: "aprobado",
  observado: "observado",
  anulado: "anulado",
};
export const SPLIT_LABEL: Record<SplitMethod, string> = { igual: "Partes iguales", monto: "Montos exactos", porcentaje: "Porcentajes" };
export const RETRO_QUESTIONS = ["¿Qué funcionó?", "¿Qué falló?", "¿Qué cambiamos para el próximo?"] as const;
export const DELIVERED_LABEL: Record<string, string> = { pendiente: "Por revisar", completo: "Completo", parcial: "Parcial", no: "No entregó" };
export const REHIRE_LABEL: Record<string, string> = { si: "Sí", con_reparos: "Con reparos", no: "No" };

/** «S/ 1,180.00» (siempre en soles, que es como se cuadra). */
export function soles(amount: number | string | null | undefined): string {
  const n = Number(amount ?? 0);
  return `S/ ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export type ShareInput = { member: string; value: number };
export type ShareResult = { member: string; amount: number };

/**
 * La misma cuenta que hace la base (_ap_compute_shares), para mostrar el reparto antes de guardar.
 * Devuelve las partes o un error en palabras. Los céntimos sobrantes van a la empresa si participa.
 */
export function previewShares(
  total: number,
  method: SplitMethod,
  shares: ShareInput[],
  empresaId: string | null,
): { ok: true; shares: ShareResult[] } | { ok: false; error: string } {
  const cents = Math.round(total * 100);
  const list = shares.filter((s) => s.value > 0);
  if (cents <= 0) return { ok: false, error: "Escribe el monto del gasto." };
  if (list.length === 0) return { ok: false, error: "Elige entre quiénes se reparte el gasto." };
  const sum = list.reduce((a, s) => a + s.value, 0);
  let parts: number[];
  if (method === "igual") {
    parts = list.map(() => Math.floor(cents / list.length));
  } else if (method === "porcentaje") {
    if (Math.abs(sum - 100) > 0.01) return { ok: false, error: `Los porcentajes suman ${round2(sum)} y deben sumar 100.` };
    parts = list.map((s) => Math.floor((cents * s.value) / 100));
  } else {
    if (Math.abs(sum * 100 - cents) > 0.9) return { ok: false, error: `Los montos suman ${round2(sum)} y el gasto es ${round2(total)}.` };
    parts = list.map((s) => Math.round(s.value * 100));
  }
  const rest = cents - parts.reduce((a, b) => a + b, 0);
  if (rest !== 0) {
    let target = list.findIndex((s) => s.member === empresaId);
    if (target < 0) target = parts.indexOf(Math.max(...parts));
    parts[target] += rest;
  }
  return { ok: true, shares: list.map((s, i) => ({ member: s.member, amount: parts[i] / 100 })) };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** IGV dentro de un monto que ya lo incluye (factura). */
export function igvIncluded(amount: number, rate = 0.18): number {
  return round2((amount * rate) / (1 + rate));
}

/** Desvío de un rubro: rojo pasa de 10 %, naranja de 5 %, verde lo demás. Sin presupuesto: «sin_presupuesto». */
export function deviation(planned: number, real: number): { pct: number | null; level: "rojo" | "naranja" | "verde" | "sin_presupuesto" } {
  if (!planned || planned <= 0) return { pct: null, level: real > 0 ? "sin_presupuesto" : "verde" };
  const pct = ((real - planned) / planned) * 100;
  return { pct: round2(pct), level: pct > 10 ? "rojo" : pct > 5 ? "naranja" : "verde" };
}

/** «65:12:08» de lo que falta para el plazo; «vencido» si pasó. */
export function countdown(deadlineIso: string, now = Date.now()): { text: string; expired: boolean } {
  const ms = new Date(deadlineIso).getTime() - now;
  if (ms <= 0) return { text: "Plazo vencido", expired: true };
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return { text: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`, expired: false };
}

export type Lights = {
  saldos_en_cero: boolean;
  nada_por_aprobar: boolean;
  pagos_con_constancia: boolean;
  retro_completa: boolean;
  hay_gastos: boolean;
};

export const LIGHT_LABEL: Record<Exclude<keyof Lights, "hay_gastos">, string> = {
  saldos_en_cero: "Saldos en cero",
  nada_por_aprobar: "Nada por aprobar",
  pagos_con_constancia: "Pagos con constancia",
  retro_completa: "Retro de quien aprueba",
};

/** Se puede enviar el informe y cerrar cuando todo está en verde. */
export function readyToClose(l: Lights | null | undefined): boolean {
  return Boolean(l && l.saldos_en_cero && l.nada_por_aprobar && l.pagos_con_constancia && l.retro_completa);
}

/** Texto del saldo de una persona: «Te deben S/ …», «Debes S/ …» o «Estás en cero». */
export function balanceWords(balance: number, self = true): string {
  if (Math.abs(balance) < 0.01) return self ? "Estás en cero" : "En cero";
  return balance > 0 ? `${self ? "Te deben" : "Le deben"} ${soles(balance)}` : `${self ? "Debes" : "Debe"} ${soles(-balance)}`;
}

export type ReportRow = {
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
};

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  // Evita que una hoja de cálculo ejecute fórmulas: una celda que empieza con = + - @ va con apóstrofo.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV del informe al cliente: solo los gastos reembolsables, con su comprobante. */
export function reportCsv(rows: ReportRow[], formatDate: (iso: string) => string): string {
  const head = ["N.°", "Fecha", "Rubro", "Proveedor", "Comprobante", "Número", "RUC", "Monto (S/)", "IGV (S/)", "Motivo"];
  const body = rows.map((r) =>
    [r.number, formatDate(r.date), r.category, r.provider, DOC_TYPE_LABEL[r.doc_type], r.doc_number, r.ruc, Number(r.amount).toFixed(2), Number(r.igv).toFixed(2), r.reason]
      .map(csvCell)
      .join(","),
  );
  const total = rows.reduce((a, r) => a + Number(r.amount), 0);
  return [head.join(","), ...body, ["", "", "", "", "", "", "Total", total.toFixed(2), "", ""].map(csvCell).join(",")].join("\n");
}

/** Ruta del archivo en el cubo privado «after-party»: <evento>/<id>.<ext>. */
export function apFilePath(eventId: string, fileId: string, fileName: string): string {
  const ext = (fileName.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
  return `${eventId}/${fileId}.${ext}`;
}

export const MAX_AP_FILE_BYTES = 15 * 1024 * 1024;
