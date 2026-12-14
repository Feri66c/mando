// Biblioteca de costos (decisión 136): el know-how de costos de la productora.
// El productor general carga presupuestos pasados; la IA los separa en partidas con una clave común
// («anfitriona», «flete», «pantalla-led-m2»…) y MANDO saca el mínimo, el promedio y el máximo por partida.
// Todo se guarda en dólares ya ajustados al mercado propio (por ejemplo, un presupuesto de EE.UU. al 50 %),
// y se muestra en la moneda del presupuesto con el tipo de cambio del día.
// Son datos privados: solo el productor general (administrador de la organización) los ve.

import costs from "../../../config/costos-referencia.json";
import { RUBROS } from "./breakdown";

/** Una partida de la biblioteca con su rango, en dólares ajustados. */
export type CostStat = {
  conceptKey: string;
  concept: string;
  rubro: string;
  unit: string;
  samples: number;
  sources: number;
  minUsd: number;
  avgUsd: number;
  maxUsd: number;
  lastYear: number | null;
};

/** Una partida leída de un presupuesto, como la revisa el productor antes de guardarla. */
export type CostDraftItem = {
  rubro: string;
  conceptKey: string;
  concept: string;
  original: string;
  unit: string;
  quantity: number;
  days: number;
  unitCost: number;
  include: boolean;
};

export const ORIGINS = {
  propio: "Presupuesto propio (ya cotizado o ejecutado)",
  referencia: "Referencia de mercado (otra productora, otro país, tarifario)",
} as const;
export type Origin = keyof typeof ORIGINS;

/** Margen del techo del rango de inversión sobre el promedio de mercado (imprevistos). */
export const CEILING_MARGIN: number = costs.techo_margen;

const RUBRO_CODES = new Set(RUBROS.map((r) => r.codigo));

/** «Pantalla LED (m²)» → «pantalla-led-m2». La clave junta la misma partida de presupuestos distintos. */
export function conceptKey(text: string): string {
  const slug = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/²/g, "2")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return slug || "partida";
}

const num = (v: unknown, fallback: number): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : fallback;
  const digits = String(v ?? "").replace(/[^\d.,-]/g, "").replace(/,(?=\d{3}\b)/g, "").replace(",", ".");
  if (!/\d/.test(digits)) return fallback;
  const n = Number(digits);
  return Number.isFinite(n) ? n : fallback;
};

/** Limpia lo que devolvió la IA (o lo que editó el productor) para que la base lo acepte. */
export function cleanDraftItems(raw: readonly Partial<Record<keyof CostDraftItem, unknown>>[]): CostDraftItem[] {
  const out: CostDraftItem[] = [];
  for (const r of raw.slice(0, 600)) {
    const concept = String(r.concept ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!concept) continue;
    const unitCost = Math.round(num(r.unitCost, -1) * 100) / 100;
    if (!(unitCost >= 0)) continue;
    const quantity = num(r.quantity, 1);
    const days = num(r.days, 1);
    const rubro = String(r.rubro ?? "").toUpperCase();
    out.push({
      rubro: RUBRO_CODES.has(rubro) ? rubro : "PRD",
      conceptKey: conceptKey(String(r.conceptKey ?? "") || concept),
      concept,
      original: String(r.original ?? "").replace(/\s+/g, " ").trim().slice(0, 300),
      unit: String(r.unit ?? "").trim().slice(0, 40) || "unidad",
      quantity: quantity > 0 ? Math.round(quantity * 100) / 100 : 1,
      days: days > 0 ? Math.round(days * 100) / 100 : 1,
      unitCost,
      include: r.include === undefined ? unitCost > 0 : Boolean(r.include),
    });
  }
  return out;
}

/** Lee un CSV (coma o punto y coma, con comillas) y lo deja como filas de texto. */
export function parseCsv(text: string, maxRows = 800): string[][] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length && rows.length < maxRows; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some(Boolean) && rows.length < maxRows) rows.push(row);
  return rows;
}

/** Filas a texto para la IA: una línea por fila, celdas separadas por « | ». */
export function rowsToText(rows: readonly (readonly string[])[], maxChars = 120_000): string {
  let out = "";
  for (const r of rows) {
    const line = r.map((c) => c.replace(/\s+/g, " ")).join(" | ").replace(/( \| )+$/, "");
    if (!line.trim()) continue;
    if (out.length + line.length + 1 > maxChars) break;
    out += line + "\n";
  }
  return out;
}

/** Una partida en la moneda del presupuesto (rate = unidades de esa moneda por 1 dólar). */
export function statInCurrency(s: CostStat, rate: number): { min: number; avg: number; max: number } {
  const r = (v: number) => Math.round(v * rate * 100) / 100;
  return { min: r(s.minUsd), avg: r(s.avgUsd), max: r(s.maxUsd) };
}

/** La partida de la biblioteca que corresponde a una línea del presupuesto: por su clave o por su nombre. */
export function matchStat(line: { title: string; conceptKey: string | null }, stats: readonly CostStat[]): CostStat | null {
  if (line.conceptKey) {
    const byKey = stats.find((s) => s.conceptKey === line.conceptKey);
    if (byKey) return byKey;
  }
  const key = conceptKey(line.title);
  return stats.find((s) => s.conceptKey === key) ?? null;
}

export type MarketCheck = { title: string; stat: CostStat; min: number; avg: number; max: number; unitCost: number; below: boolean };

/** Cada partida del presupuesto frente al mercado de la biblioteca. «below» = por debajo del mínimo visto. */
export function marketChecks(
  lines: readonly { title: string; conceptKey: string | null; unitCost: number }[],
  stats: readonly CostStat[],
  rate: number,
): MarketCheck[] {
  const out: MarketCheck[] = [];
  for (const l of lines) {
    const stat = matchStat(l, stats);
    if (!stat) continue;
    const { min, avg, max } = statInCurrency(stat, rate);
    out.push({ title: l.title, stat, min, avg, max, unitCost: l.unitCost, below: l.unitCost > 0 && l.unitCost < min });
  }
  return out;
}

/**
 * Valoración de cada costo (pedido de Fer, decisión 137):
 * *** know-how: sale de la biblioteca (presupuestos cargados).
 * **  mercado: la IA lo estima con datos de mercado internacionales.
 * *   sui generis: algo poco común; la IA da un valor de referencia sin confirmar: hace falta un estudio de mercado.
 * (sin asterisco) 0: no se sabe nada; va en 0 para que el resto sume y hay que preparar un estudio previo del costo.
 */
export type Stars = 3 | 2 | 1 | 0;
export const STAR_LABELS: Record<Stars, { mark: string; name: string; note: string }> = {
  3: { mark: "***", name: "Know-how", note: "Costo referencial de tu biblioteca de presupuestos." },
  2: { mark: "**", name: "Mercado internacional", note: "Estimado por la IA de MANDO con datos de mercado; confírmalo con una cotización." },
  1: { mark: "*", name: "Sui generis", note: "Valor de referencia sin confirmar: hace falta un estudio de mercado." },
  0: { mark: "", name: "Por estudiar (0)", note: "Sin dato: va en 0 y hay que preparar un estudio previo del costo." },
};
export function starMark(stars: Stars): string {
  return STAR_LABELS[stars].mark || "0";
}

export type AiConfidence = "mercado" | "sui_generis" | "desconocido";
export type EstimateLine = {
  conceptKey: string;
  concept: string;
  rubro: string;
  unit: string;
  quantity: number;
  days: number;
  aiUnitUsd: number;
  confidence: AiConfidence;
  reason: string;
};
export type EstimatedLine = EstimateLine & { unitUsd: number; stars: Stars; fromLibrary: boolean; samples: number; subtotalUsd: number };
export type InvestmentEstimate = {
  lines: EstimatedLine[];
  floorUsd: number;
  ceilingUsd: number;
  libraryShare: number;
  byStars: Record<Stars, { count: number; subtotalUsd: number }>;
};

/**
 * El rango de inversión de un brief: la IA propone partidas y cantidades; MANDO pone el precio.
 * Si la partida está en la biblioteca usa su promedio (***); si no, el precio de mercado de la IA (**),
 * su referencia sin confirmar (*) o 0 si nadie sabe (por estudiar).
 * Piso = suma a precio promedio. Techo = piso + margen de imprevistos (15 %).
 */
export function estimateInvestment(lines: readonly EstimateLine[], stats: readonly CostStat[], margin = CEILING_MARGIN): InvestmentEstimate {
  const out: EstimatedLine[] = lines.map((l) => {
    const stat = stats.find((s) => s.conceptKey === l.conceptKey) ?? null;
    const stars: Stars = stat ? 3 : l.confidence === "mercado" && l.aiUnitUsd > 0 ? 2 : l.confidence === "sui_generis" && l.aiUnitUsd > 0 ? 1 : 0;
    const unitUsd = stat ? stat.avgUsd : stars === 0 ? 0 : l.aiUnitUsd;
    const subtotalUsd = Math.round(unitUsd * l.quantity * l.days * 100) / 100;
    return { ...l, unitUsd, stars, fromLibrary: Boolean(stat), samples: stat?.samples ?? 0, subtotalUsd };
  });
  const byStars = { 3: { count: 0, subtotalUsd: 0 }, 2: { count: 0, subtotalUsd: 0 }, 1: { count: 0, subtotalUsd: 0 }, 0: { count: 0, subtotalUsd: 0 } } as Record<Stars, { count: number; subtotalUsd: number }>;
  for (const l of out) {
    byStars[l.stars].count++;
    byStars[l.stars].subtotalUsd = Math.round((byStars[l.stars].subtotalUsd + l.subtotalUsd) * 100) / 100;
  }
  const floorUsd = Math.round(out.reduce((s, l) => s + l.subtotalUsd, 0) * 100) / 100;
  return {
    lines: out,
    floorUsd,
    ceilingUsd: Math.round(floorUsd * (1 + margin) * 100) / 100,
    libraryShare: floorUsd > 0 ? Math.round((byStars[3].subtotalUsd / floorUsd) * 100) / 100 : 0,
    byStars,
  };
}

// ---- Carga masiva (decisión 137) ----

/** Archivos que la cola sabe leer. Un ZIP se abre en el navegador antes de subir. */
export const BULK_EXTENSIONS = ["xlsx", "csv", "txt", "pdf", "png", "jpg", "jpeg", "webp", "docx"] as const;
export const BULK_MAX_BYTES = 20 * 1024 * 1024;

export function fileExtension(name: string): string {
  return name.toLowerCase().split(".").pop() ?? "";
}

/** ¿La cola lee este archivo? Deja fuera los archivos ocultos del Mac (__MACOSX, .DS_Store, «~$» de Excel). */
export function isBulkReadable(path: string): boolean {
  const parts = path.split("/");
  const name = parts[parts.length - 1] ?? "";
  if (!name || name.startsWith(".") || name.startsWith("~$") || parts.some((p) => p === "__MACOSX")) return false;
  return (BULK_EXTENSIONS as readonly string[]).includes(fileExtension(name));
}

/** «Conciertos/2024/Lima/ppto.xlsx» → carpeta «Conciertos/2024/Lima» y pistas: año 2024. */
export function folderHints(path: string): { folder: string; name: string; year: number | null } {
  const parts = path.split("/").filter(Boolean);
  const name = parts.pop() ?? path;
  const folder = parts.join("/");
  const years = [...`${folder}/${name}`.matchAll(/(?:^|[^\d])((?:19|20)\d{2})(?!\d)/g)].map((m) => Number(m[1]));
  return { folder, name, year: years.length ? years[years.length - 1] : null };
}

export type BulkOptions = { origin: Origin; foreignAdjustPct: number };

export type AiBudgetRead = {
  title: string;
  eventType: string;
  country: string;
  city: string;
  currency: string;
  year: number | null;
  notes: string;
  doubts: string[];
  items: CostDraftItem[];
};

/**
 * ¿Entra solo a la biblioteca o va a la bandeja de dudas? Entra solo si tiene partidas con precio,
 * una moneda clara y la IA no dejó dudas. Un presupuesto de otro país se ajusta con el porcentaje de la carga.
 */
export function classifyRead(read: AiBudgetRead, options: BulkOptions, folderYear: number | null) {
  const doubts = [...read.doubts.map((d) => d.trim()).filter(Boolean)].slice(0, 6);
  const items = read.items.filter((i) => i.include && i.unitCost > 0);
  if (!items.length) doubts.unshift("No encontré partidas con precio. Revísalo a mano o descártalo.");
  const currency = /^[A-Z]{3}$/.test(read.currency) ? read.currency : "";
  if (!currency) doubts.push("No está clara la moneda del presupuesto.");
  const foreign = Boolean(read.country) && !/per[uú]/i.test(read.country);
  return {
    status: doubts.length ? ("review" as const) : ("done" as const),
    doubts,
    items,
    source: {
      title: read.title,
      origin: foreign ? ("referencia" as const) : options.origin,
      event_type: read.eventType,
      country: read.country || "Perú",
      city: read.city,
      currency: currency || "PEN",
      budget_year: read.year ?? folderYear,
      adjust_pct: foreign ? options.foreignAdjustPct : 100,
      notes: read.notes,
    },
  };
}
