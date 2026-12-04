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

export type EstimateLine = { conceptKey: string; concept: string; rubro: string; unit: string; quantity: number; days: number; aiUnitUsd: number; reason: string };
export type EstimatedLine = EstimateLine & { unitUsd: number; fromLibrary: boolean; samples: number; subtotalUsd: number };
export type InvestmentEstimate = { lines: EstimatedLine[]; floorUsd: number; ceilingUsd: number; libraryShare: number };

/**
 * El rango de inversión de un brief: la IA propone partidas y cantidades; MANDO pone el precio.
 * Si la partida está en la biblioteca usa su promedio; si no, el precio que estimó la IA (y lo marca).
 * Piso = suma a precio promedio. Techo = piso + margen de imprevistos (15 %).
 */
export function estimateInvestment(lines: readonly EstimateLine[], stats: readonly CostStat[], margin = CEILING_MARGIN): InvestmentEstimate {
  const out: EstimatedLine[] = lines.map((l) => {
    const stat = stats.find((s) => s.conceptKey === l.conceptKey) ?? null;
    const unitUsd = stat ? stat.avgUsd : Math.max(0, l.aiUnitUsd);
    const subtotalUsd = Math.round(unitUsd * l.quantity * l.days * 100) / 100;
    return { ...l, unitUsd, fromLibrary: Boolean(stat), samples: stat?.samples ?? 0, subtotalUsd };
  });
  const floorUsd = Math.round(out.reduce((s, l) => s + l.subtotalUsd, 0) * 100) / 100;
  const libUsd = out.filter((l) => l.fromLibrary).reduce((s, l) => s + l.subtotalUsd, 0);
  return {
    lines: out,
    floorUsd,
    ceilingUsd: Math.round(floorUsd * (1 + margin) * 100) / 100,
    libraryShare: floorUsd > 0 ? Math.round((libUsd / floorUsd) * 100) / 100 : 0,
  };
}
