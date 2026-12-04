// Brief que se aprueba antes de crear el evento (decisión 130).
// La IA ordena el brief en secciones fijas; el productor las edita en una vista previa y lo aprueba.
// Recién con el brief aprobado se crea el evento: si el brief cambia después, hay que aprobarlo de nuevo.

export type BriefSection = { clave: string; titulo: string; texto: string };

/** Las secciones del brief ordenado, en el orden en que se leen. */
export const BRIEF_SECTIONS: readonly { clave: string; titulo: string; pista: string }[] = [
  { clave: "que", titulo: "Qué es", pista: "El evento en una o dos frases." },
  { clave: "objetivo", titulo: "Objetivo", pista: "Qué se quiere lograr." },
  { clave: "donde", titulo: "Dónde y cuándo", pista: "Lugar, fecha, horarios." },
  { clave: "publico", titulo: "Público y aforo", pista: "A quién va y cuántos." },
  { clave: "necesita", titulo: "Qué se necesita", pista: "Montaje, técnica, talento, producto, transporte, importaciones." },
  { clave: "no_falla", titulo: "Lo que no puede fallar", pista: "Los no negociables." },
] as const;

const TITLE_BY_KEY = new Map(BRIEF_SECTIONS.map((s) => [s.clave, s.titulo]));

/** Deja las secciones en el orden fijo, con su título, y sin las que no traen texto. */
export function normalizeSections(input: readonly { clave: string; texto: string }[]): BriefSection[] {
  const byKey = new Map<string, string>();
  for (const s of input) {
    const t = String(s.texto ?? "").trim();
    if (!TITLE_BY_KEY.has(s.clave) || !t) continue;
    byKey.set(s.clave, byKey.has(s.clave) ? `${byKey.get(s.clave)}\n${t}` : t);
  }
  return BRIEF_SECTIONS.filter((s) => byKey.has(s.clave)).map((s) => ({ clave: s.clave, titulo: s.titulo, texto: byKey.get(s.clave)! }));
}

/** El brief aprobado como texto: cada sección con su título en mayúsculas. Es lo que se guarda en el evento. */
export function composeBrief(sections: readonly BriefSection[], max = 10000): string {
  return sections
    .map((s) => ({ ...s, texto: s.texto.trim() }))
    .filter((s) => s.texto)
    .map((s) => `${s.titulo.toUpperCase()}\n${s.texto}`)
    .join("\n\n")
    .slice(0, max);
}

/** Dos briefs son el mismo si solo cambian espacios: así un espacio de más no obliga a aprobar de nuevo. */
export function sameBrief(a: string, b: string): boolean {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  return norm(a) === norm(b);
}

/**
 * ¿Se puede crear el evento? Sin brief, sí (el brief es opcional).
 * Con brief, solo si es el mismo que se aprobó.
 */
export function briefReadyToLaunch(brief: string, approved: string | null): boolean {
  if (!brief.trim()) return true;
  return approved !== null && sameBrief(brief, approved);
}
