// After Party · el plan de la fiesta (decisión 161).
// Qué se arma, qué hace falta para eso según cuántos van, y el texto de la invitación.
// Las cantidades son una referencia para que nadie se quede corto, no una receta.

export type PartyStyleKey = "piqueo" | "jama" | "parrilla" | "pollada" | "sanguches" | "chelas";

/** Cuánto hace falta de algo: `per` unidades por persona, o una unidad cada `every` personas. */
type Rule = { title: string; unit: string; units?: string; per?: number; every?: number; fixed?: string };

export type PartyStyle = { key: PartyStyleKey; name: string; line: string; needs: Rule[] };

const CHELAS: Rule = { title: "Chelas", unit: "chela", units: "chelas", per: 3 };
const HIELO: Rule = { title: "Hielo", unit: "bolsa", units: "bolsas", every: 5 };
const GASEOSA: Rule = { title: "Gaseosa", unit: "botella de 3 L", units: "botellas de 3 L", every: 6 };
const DESCARTABLES: Rule = { title: "Vasos y descartables", unit: "juego", units: "juegos", per: 1 };
const MUSICA: Rule = { title: "Parlante y música", unit: "", fixed: "uno que suene bien" };

/** Los planes entre los que se elige o se vota. El orden es el de la pantalla. */
export const PARTY_STYLES: PartyStyle[] = [
  {
    key: "piqueo",
    name: "Piqueíto express",
    line: "Algo rápido para picar y brindar. Nadie cocina.",
    needs: [CHELAS, { title: "Piqueo", unit: "bolsa de snacks", units: "bolsas de snacks", every: 2 }, { title: "Tequeños o bocaditos", unit: "bocadito", units: "bocaditos", per: 5 }, GASEOSA, HIELO, DESCARTABLES, MUSICA],
  },
  {
    key: "jama",
    name: "Jama completa",
    line: "Se come en serio: plato de fondo para todos.",
    needs: [{ title: "Plato de fondo", unit: "plato", units: "platos", per: 1 }, { title: "Arroz o guarnición", unit: "porción", units: "porciones", per: 1 }, { title: "Ají y cremas", unit: "", fixed: "para toda la mesa" }, CHELAS, GASEOSA, HIELO, DESCARTABLES, MUSICA],
  },
  {
    key: "parrilla",
    name: "Parrillita y carnes",
    line: "Carbón, carne y alguien que sepa de parrilla.",
    needs: [
      { title: "Carne para la parrilla", unit: "kilo", units: "kilos", per: 0.3 },
      { title: "Chorizos", unit: "chorizo", units: "chorizos", per: 1 },
      { title: "Carbón", unit: "bolsa", units: "bolsas", every: 8 },
      { title: "Pan y papas", unit: "porción", units: "porciones", per: 1 },
      { title: "Ensalada y cremas", unit: "", fixed: "para toda la mesa" },
      CHELAS,
      HIELO,
      DESCARTABLES,
      MUSICA,
    ],
  },
  {
    key: "pollada",
    name: "Pollito a la brasa",
    line: "El clásico que nunca falla: pollo, papas y cremas.",
    needs: [{ title: "Pollo a la brasa", unit: "pollo", units: "pollos", every: 4 }, { title: "Papas y ensalada", unit: "porción", units: "porciones", every: 4 }, { title: "Cremas y ají", unit: "", fixed: "que no falten" }, CHELAS, GASEOSA, HIELO, DESCARTABLES, MUSICA],
  },
  {
    key: "sanguches",
    name: "Sanguchitos",
    line: "Sánguches para todos, con opción vegana si alguien la pide.",
    needs: [{ title: "Pan", unit: "pan", units: "panes", per: 2 }, { title: "Relleno para sánguches", unit: "porción", units: "porciones", per: 2 }, { title: "Opción vegana", unit: "", fixed: "para quien la pida" }, { title: "Cremas", unit: "", fixed: "para toda la mesa" }, CHELAS, GASEOSA, HIELO, DESCARTABLES, MUSICA],
  },
  {
    key: "chelas",
    name: "Solo chelas y música",
    line: "Brindis corto: algo de tomar, algo de picar y listo.",
    needs: [{ ...CHELAS, per: 4 }, HIELO, { title: "Piqueo", unit: "bolsa de snacks", units: "bolsas de snacks", every: 3 }, DESCARTABLES, MUSICA],
  },
];

export function partyStyle(key: string | null | undefined): PartyStyle | null {
  return PARTY_STYLES.find((s) => s.key === key) ?? null;
}

/** «24 chelas», «2 bolsas», «1 kilo y medio». Con cero personas no se sugiere cantidad. */
function amount(rule: Rule, people: number): string {
  if (rule.fixed) return rule.fixed;
  if (people <= 0) return "";
  const raw = rule.per !== undefined ? rule.per * people : people / (rule.every ?? 1);
  if (rule.unit === "kilo") {
    const halves = Math.max(1, Math.ceil(raw * 2)) / 2;
    if (halves === 0.5) return "medio kilo";
    const whole = Math.floor(halves);
    const text = `${whole} ${whole === 1 ? "kilo" : "kilos"}`;
    return halves % 1 === 0 ? text : `${text} y medio`;
  }
  const n = Math.max(1, Math.ceil(raw));
  return `${n} ${n === 1 ? rule.unit : (rule.units ?? rule.unit)}`;
}

export type Suggestion = { title: string; qty: string; serves: number | null };

/** Lo que hace falta para ese plan, calculado para los que van. */
export function suggestFor(key: string | null | undefined, people: number): Suggestion[] {
  const style = partyStyle(key);
  if (!style) return [];
  return style.needs.map((r) => ({ title: r.title, qty: amount(r, people), serves: r.fixed || people <= 0 ? null : people }));
}

const same = (a: string, b: string) => a.trim().toLocaleLowerCase("es") === b.trim().toLocaleLowerCase("es");

/** De lo sugerido, lo que todavía nadie puso en la lista. */
export function missingFrom(key: string | null | undefined, people: number, titles: string[]): Suggestion[] {
  return suggestFor(key, people).filter((s) => !titles.some((t) => same(t, s.title)));
}

/** «Alcanza para los 8», «Alcanza para 6 de 8: falta para 2». Null si no se dijo para cuántos alcanza. */
export function coverage(serves: number | null, people: number): { ok: boolean; text: string } | null {
  if (!serves || people <= 0) return null;
  if (serves >= people) return { ok: true, text: people === 1 ? "Alcanza" : `Alcanza para los ${people}` };
  return { ok: false, text: `Alcanza para ${serves} de ${people}: falta para ${people - serves}` };
}

export type PartyFacts = { event: string; days: number; activities: number; team: number };

/** El texto de la invitación cuando quien organiza todavía no escribió el suyo. Sale de los datos del evento. */
export function inviteText(facts: PartyFacts, styleKey: string | null | undefined): string {
  const style = partyStyle(styleKey);
  const jornadas = facts.days > 1 ? `Fueron ${facts.days} jornadas intensas` : facts.days === 1 ? "Fue una jornada intensa" : "Fueron días intensos";
  const detalle = facts.activities > 0 ? `, ${facts.activities} ${facts.activities === 1 ? "actividad" : "actividades"} que salieron` : "";
  const equipo = facts.team > 1 ? ` y un equipo de ${facts.team} que no aflojó` : "";
  const plan = style ? ` Se arma ${style.name.toLocaleLowerCase("es")}.` : "";
  return `Se acabó la chamba de ${facts.event} y toca celebrar. ${jornadas} entre técnica y coordinación${detalle}${equipo}. Nos lo merecemos.${plan}`;
}

/** El mensaje completo para pegar en WhatsApp: invitación, día, lugar y el enlace. */
export function inviteMessage(parts: { title: string; text: string; when: string | null; place: string | null; link: string | null }): string {
  const lines = [`*${parts.title}*`, "", parts.text];
  if (parts.when || parts.place) lines.push("");
  if (parts.when) lines.push(`Cuándo: ${parts.when}`);
  if (parts.place) lines.push(`Dónde: ${parts.place}`);
  if (parts.link) lines.push("", `Confirma y di qué llevas: ${parts.link}`);
  return lines.join("\n");
}

/** Quién va ganando la votación. Con empate no hay ganador: decide quien organiza. */
export function voteLeader(votes: { style: string; n: number }[]): { style: string; n: number; tied: boolean } | null {
  const sorted = [...votes].filter((v) => v.n > 0).sort((a, b) => b.n - a.n);
  if (sorted.length === 0) return null;
  return { ...sorted[0]!, tied: sorted.length > 1 && sorted[1]!.n === sorted[0]!.n };
}

/** Las plantillas con foto de la invitación (decisión 162). La foto vive en /after-party/invitacion-<key>.jpg. */
export type InviteTemplate = { key: string; phrase: string; photo: string; alt: string };

export const INVITE_TEMPLATES: InviteTemplate[] = [
  { key: "cansados", phrase: "Cansados pero felices", photo: "/after-party/invitacion-cansados.jpg", alt: "El equipo descansa detrás del escenario, de espaldas, frente a un reflector dorado." },
  { key: "celebrar", phrase: "Nos merecemos celebrar", photo: "/after-party/invitacion-celebrar.jpg", alt: "El equipo brinda de espaldas, con los vasos en alto contra una luz dorada." },
  { key: "ultimo", phrase: "¡En el último trago nos vamos!", photo: "/after-party/invitacion-ultimo.jpg", alt: "Una caja de equipo con los últimos vasos; atrás, dos brindan y uno ya tiene la mochila puesta." },
  { key: "chelas", phrase: "¡Felicidad! ¡Por fin unas chelas!", photo: "/after-party/invitacion-chelas.jpg", alt: "Manos del equipo chocan vasos de cerveza helada a contraluz." },
];

/** La plantilla elegida, o la de por defecto («Nos merecemos celebrar») si no hay ninguna o ya no existe. */
export function inviteTemplate(key: string | null | undefined): InviteTemplate {
  return INVITE_TEMPLATES.find((t) => t.key === key) ?? INVITE_TEMPLATES[1]!;
}
