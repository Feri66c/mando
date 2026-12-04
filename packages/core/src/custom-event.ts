// Evento personalizado (decisión 83). El productor general le pone nombre y marca componentes;
// cada componente deriva documentos al Legal, cargos al Personal, ítems al Técnico, grupos a Aprobaciones,
// partidas al Presupuesto y piezas al timeline. El catálogo vive en datos: config/personalizado.json.
import config from "../../../config/personalizado.json";
import type { EventTemplate, TemplateCargo, TemplatePiece, TierKey } from "./event-types";
import { approvalGroup } from "./approvals";
import { withDocuments, type RequirementCategory } from "./requirements";

export const CUSTOM_KIND = "personalizado";

export type CustomDocument = { clave: string; titulo: string; categoria: RequirementCategory; plazo_dias: number; no_negociable: boolean };
export type CustomTech = { categoria: string; titulo: string; obligatorio: boolean; plazo_horas?: number };

export type CustomModule = {
  clave: string;
  nombre: string;
  descripcion: string;
  /** Áreas a las que deriva este componente (config: areas). */
  deriva: string[];
  /** Un componente pesado vuelve el evento «Mayor». */
  pesado: boolean;
  documentos: CustomDocument[];
  tecnica: CustomTech[];
  aprobaciones: string[];
  cargos: TemplateCargo[];
  piezas: TemplatePiece[];
  no_negociables: string[];
  partidas: string[];
  /** Palabras del brief que sugieren este componente. */
  palabras?: string[];
};

export type CustomBlock = { clave: string; nombre: string; modulos: CustomModule[] };
export type CustomArea = { clave: string; nombre: string };

type Config = {
  clave: string;
  nombre: string;
  descripcion: string;
  hora_clave: string;
  areas: CustomArea[];
  base: { piezas: TemplatePiece[]; cargos: TemplateCargo[]; no_negociables: string[]; hitos_estrella: string[] };
  bloques: CustomBlock[];
};

const CONFIG = config as unknown as Config;

export const CUSTOM_BLOCKS: readonly CustomBlock[] = CONFIG.bloques;
export const CUSTOM_AREAS: readonly CustomArea[] = CONFIG.areas;
export const CUSTOM_INFO = { nombre: CONFIG.nombre, descripcion: CONFIG.descripcion, hora_clave: CONFIG.hora_clave };
const MODULES: readonly CustomModule[] = CONFIG.bloques.flatMap((b) => b.modulos);

export function customModule(key: string): CustomModule | null {
  return MODULES.find((m) => m.clave === key) ?? null;
}

/** Solo los componentes que existen, sin repetir y en el orden del catálogo. */
export function pickModules(keys: readonly string[]): CustomModule[] {
  const wanted = new Set(keys);
  return MODULES.filter((m) => wanted.has(m.clave));
}

/** Tamaño: un componente pesado o 8 componentes es «Mayor»; 3 o más, «Medio». */
export function customTier(modules: readonly CustomModule[]): TierKey {
  if (modules.some((m) => m.pesado) || modules.length >= 8) return "mayor";
  if (modules.length >= 3) return "medio";
  return "ligero";
}

function uniqueBy<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((t) => {
    const k = key(t).toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export const CUSTOM_NAME_MIN = 3;
export const CUSTOM_NAME_MAX = 60;

/** Revisa lo que el productor general marcó. Devuelve el primer problema o null. */
export function checkCustom(name: string, keys: readonly string[]): string | null {
  const n = name.trim();
  if (n.length < CUSTOM_NAME_MIN) return "Escribe el nombre del evento.";
  if (n.length > CUSTOM_NAME_MAX) return `El nombre del evento no puede pasar de ${CUSTOM_NAME_MAX} letras.`;
  if (pickModules(keys).length === 0) return "Marca al menos un componente de tu evento personalizado.";
  return null;
}

/** Lo que cada área recibe: cuántos componentes derivan a ella. */
export function areaLoad(modules: readonly CustomModule[]): { area: CustomArea; count: number }[] {
  return CUSTOM_AREAS.map((area) => ({ area, count: modules.filter((m) => m.deriva.includes(area.clave)).length }));
}

/**
 * Arma la plantilla del evento personalizado, lista para crear el evento:
 * la base (piezas, cargos y documentos de todo evento) más lo que trae cada componente marcado.
 */
export function composeCustomTemplate(name: string, keys: readonly string[], printable: readonly string[] = []) {
  const modules = pickModules(keys);
  const tier = customTier(modules);
  const base: EventTemplate = {
    clave: CONFIG.clave,
    nombre: name.trim(),
    tamano: tier,
    descripcion: modules.map((m) => m.nombre).join(" · "),
    hora_clave: CONFIG.hora_clave,
    datos: modules.slice(0, 6).map((m) => m.nombre),
    piezas: uniqueBy([...CONFIG.base.piezas, ...modules.flatMap((m) => m.piezas)], (p) => p.titulo).sort(
      (a, b) => a.inicio_min - b.inicio_min,
    ),
    no_negociables: uniqueBy([...CONFIG.base.no_negociables, ...modules.flatMap((m) => m.no_negociables)], (t) => t),
    hitos_estrella: [...CONFIG.base.hitos_estrella],
    cargos: uniqueBy([...CONFIG.base.cargos, ...modules.flatMap((m) => m.cargos)], (c) => c.cargo),
  };
  // Lo de todo evento (SCTR, EPP, contratos, facturas…) viene del expediente y de la lista técnica.
  const withBase = withDocuments(base);
  return {
    ...withBase,
    modulos: modules.map((m) => m.clave),
    /** Decisión 128: los componentes que otros pueden imprimir o exportar. El resto, solo el backend. */
    imprimibles: pickPrintable(modules.map((m) => m.clave), printable),
    partidas: uniqueBy(modules.flatMap((m) => m.partidas), (t) => t),
    documentos: uniqueBy([...withBase.documentos, ...modules.flatMap((m) => m.documentos)], (d) => d.clave),
    tecnica: uniqueBy([...withBase.tecnica, ...modules.flatMap((m) => m.tecnica)], (t) => t.titulo),
    aprobaciones: uniqueBy(
      [...withBase.aprobaciones, ...modules.flatMap((m) => m.aprobaciones).map((clave) => ({ clave, prefijo: approvalPrefix(clave) }))],
      (a) => a.clave,
    ),
  };
}

function approvalPrefix(key: string): string {
  return approvalGroup(key)?.prefijo ?? "X";
}

/** Resumen de lo que deriva el armado: para mostrarlo antes de crear. */
export function customSummary(template: ReturnType<typeof composeCustomTemplate>) {
  return {
    documentos: template.documentos.length,
    noNegociables: template.no_negociables.length,
    cargos: template.cargos.length,
    tecnica: template.tecnica.length,
    aprobaciones: template.aprobaciones.length,
    piezas: template.piezas.length,
    partidas: template.partidas.length,
  };
}

function fold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * Sugerencia de componentes leyendo el brief, por palabras clave del catálogo (config: palabras).
 * Es la base sin IA: cuando la IA esté conectada, sus sugerencias llegan con la misma forma.
 * Devuelve cada componente sugerido con la palabra que lo disparó.
 */
export function suggestModules(brief: string): { clave: string; palabra: string }[] {
  const text = ` ${fold(brief)} `;
  if (text.trim().length === 0) return [];
  const out: { clave: string; palabra: string }[] = [];
  for (const m of MODULES) {
    const hit = (m.palabras ?? []).find((w) => {
      const f = fold(w);
      // palabra completa al inicio; admite plurales y derivados al final («estructuras», «importado»)
      return new RegExp(`(^|[^a-z0-9])${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(text);
    });
    if (hit) out.push({ clave: m.clave, palabra: hit });
  }
  return out;
}

// ---- Qué se imprime (decisión 128) ----
// Cada componente lleva un botón «Imprimir» que el backend decide antes de dar el mando. Apagado (así nace),
// solo el backend imprime o exporta lo de ese componente. Encendido, quien lo vea tiene el botón de imprimir.

/** El componente que guarda los montos: sin él encendido, nadie fuera del backend imprime el presupuesto. */
export const BUDGET_MODULE = "presupuesto-desglosado";

/** Solo los componentes marcados que además están en el evento, sin repetir y en el orden del catálogo. */
export function pickPrintable(modules: readonly string[], printable: readonly string[]): string[] {
  const inEvent = new Set(modules);
  const wanted = new Set(printable.filter((k) => inEvent.has(k)));
  return MODULES.filter((m) => wanted.has(m.clave)).map((m) => m.clave);
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String).filter(Boolean) : [];
}

/** Lo que dice la plantilla guardada del evento: sus componentes y cuáles se pueden imprimir. */
export function printSettings(template: unknown): { modules: string[]; printable: string[] } {
  const t = (template && typeof template === "object" ? template : {}) as Record<string, unknown>;
  const modules = stringList(t.modulos);
  return { modules, printable: pickPrintable(modules, stringList(t.imprimibles)) };
}

/** ¿Esta persona puede imprimir o exportar lo de este componente? El backend siempre. */
export function canPrintModule(template: unknown, role: string | null | undefined, key: string): boolean {
  if (role === "backend") return true;
  return printSettings(template).printable.includes(key);
}

/** El presupuesto (montos y partidas) solo se imprime fuera del backend si «Presupuesto desglosado» está encendido. */
export function canPrintBudget(template: unknown, role: string | null | undefined): boolean {
  return canPrintModule(template, role, BUDGET_MODULE);
}

/** Cada partida del armado con el componente que la pide y si esta persona la puede imprimir. */
export function budgetPartsWithPrint(template: unknown, role: string | null | undefined): { part: string; printable: boolean }[] {
  const { modules } = printSettings(template);
  const seen = new Set<string>();
  const out: { part: string; printable: boolean }[] = [];
  for (const m of pickModules(modules)) {
    const ok = canPrintModule(template, role, m.clave);
    for (const part of m.partidas) {
      const k = part.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ part, printable: ok });
    }
  }
  return out;
}
