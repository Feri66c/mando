// Equipo y créditos del evento (decisión 145): el organigrama por área y los créditos de cierre, como el final
// de una película. Todo sale de la cadena de mando que la base ya filtró por visibilidad: un submando solo
// recibe su línea, así que sus créditos son solo los de su línea.
import type { ChainMember } from "./command";
import { LEVEL_LABEL } from "./event-types";

export type CreditPerson = { profileId: string; fullName: string; cargo: string };
export type CreditSection = { key: string; title: string; area: string | null; people: CreditPerson[] };

const byLevelThenName = (a: ChainMember, b: ChainMember) =>
  (a.level ?? 9) - (b.level ?? 9) || a.fullName.localeCompare(b.fullName, "es");

/** El cargo que se lee en pantalla: el que le pusieron, o el de su nivel. */
export function cargoOf(m: Pick<ChainMember, "title" | "level" | "role">): string {
  const title = m.title?.trim();
  if (title) return title;
  if (m.level && LEVEL_LABEL[m.level]) return LEVEL_LABEL[m.level];
  return m.role === "backend" ? LEVEL_LABEL[1] : "Equipo";
}

/**
 * Los créditos en orden de jerarquía: primero la producción general (nivel 1), después la producción de campo
 * (nivel 2) y luego cada área con su coordinación arriba y su gente debajo. Quien no tiene área cierra en «Equipo».
 */
export function creditSections(members: ChainMember[]): CreditSection[] {
  const person = (m: ChainMember): CreditPerson => ({ profileId: m.profileId, fullName: m.fullName, cargo: cargoOf(m) });
  const sorted = [...members].sort(byLevelThenName);
  const top = (lvl: number) => sorted.filter((m) => (m.level ?? (m.role === "backend" ? 1 : 9)) === lvl);
  const sections: CreditSection[] = [];
  const general = top(1);
  if (general.length) sections.push({ key: "general", title: "Producción general", area: null, people: general.map(person) });
  const field = top(2);
  if (field.length) sections.push({ key: "campo", title: "Producción de campo", area: null, people: field.map(person) });

  const rest = sorted.filter((m) => !general.includes(m) && !field.includes(m));
  const areas = new Map<string, ChainMember[]>();
  const noArea: ChainMember[] = [];
  for (const m of rest) {
    const area = m.areaName?.trim();
    if (area) areas.set(area, [...(areas.get(area) ?? []), m]);
    else noArea.push(m);
  }
  for (const area of [...areas.keys()].sort((a, b) => a.localeCompare(b, "es"))) {
    sections.push({ key: `area:${area}`, title: area, area, people: areas.get(area)!.map(person) });
  }
  if (noArea.length) sections.push({ key: "equipo", title: "Equipo", area: null, people: noArea.map(person) });
  return sections;
}

/** Cuántas personas entran en los créditos. */
export const creditCount = (sections: CreditSection[]) => sections.reduce((n, s) => n + s.people.length, 0);

/** Los créditos en texto, listos para WhatsApp: el nombre en negrita, el cargo al lado. */
export function creditsText(eventName: string, when: string, sections: CreditSection[], brands: string[] = []): string {
  const lines = [`🎬 *Créditos · ${eventName}*`];
  if (when) lines.push(when);
  for (const s of sections) {
    lines.push("", `*${s.title.toUpperCase()}*`);
    for (const p of s.people) lines.push(`${p.fullName} · ${p.cargo}`);
  }
  if (brands.length) lines.push("", `Para ${brands.join(", ")}`);
  lines.push("", "Gracias, equipo. Hecho con MANDO.");
  return lines.join("\n");
}

/** Cuánto dura la rueda de créditos: lenta, para leer cada nombre (unos 2,2 s por línea), entre 20 s y 3 min. */
export function rollSeconds(sections: CreditSection[]): number {
  const lines = sections.length * 2 + creditCount(sections) + 6;
  return Math.max(20, Math.min(180, Math.round(lines * 2.2)));
}
