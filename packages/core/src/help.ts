// Ayuda profesional de cada ítem técnico y documento del expediente (decisión 141).
// El texto vive en config/ayuda.json: se busca por título exacto, luego por palabras clave y al final por categoría.
import help from "../../../config/ayuda.json";

export type ItemHelp = { que_es: string; adjunta: string; ejemplo: string };
type Entry = ItemHelp & { claves: string[] };

const ITEMS = help.items as Record<string, Entry>;
const CATEGORIES = help.categorias as Record<string, ItemHelp>;

/** Minúsculas, sin tildes ni signos, para comparar títulos escritos a mano. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const BY_TITLE = new Map(Object.entries(ITEMS).map(([title, e]) => [normalize(title), e]));
const BY_KEY = Object.values(ITEMS).flatMap((e) => e.claves.map((k) => ({ key: normalize(k), entry: e })))
  // las claves más largas primero: «pozo a tierra» gana sobre «tierra»
  .sort((a, b) => b.key.length - a.key.length);

/** La ayuda de un ítem: la suya si existe, la de un ítem parecido o la general de su categoría. */
export function helpFor(title: string, category?: string | null): ItemHelp | null {
  const t = normalize(title);
  const exact = BY_TITLE.get(t);
  if (exact) return pick(exact);
  const padded = ` ${t} `;
  const byKey = BY_KEY.find(({ key }) => key && padded.includes(` ${key} `));
  if (byKey) return pick(byKey.entry);
  return (category && CATEGORIES[category]) || null;
}

function pick({ que_es, adjunta, ejemplo }: ItemHelp): ItemHelp {
  return { que_es, adjunta, ejemplo };
}
