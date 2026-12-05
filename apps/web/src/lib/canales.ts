/**
 * Canales de color del tablero (decisión 141).
 * Cada categoría tiene su canal, como las pistas de una consola: violeta, orquídea, hielo, cobalto y plata.
 * Ninguno es rojo, amarillo, verde ni naranja: esos quedan reservados al semáforo y a los estados.
 */
export type Canal = "violeta" | "orquidea" | "hielo" | "cobalto" | "plata";

export type GrupoCanal = { canal: Canal; nombre: string };

/** Los grupos de partidas del presupuesto, en el orden en que se muestran. */
export const GRUPOS_PARTIDAS: GrupoCanal[] = [
  { canal: "violeta", nombre: "Producción" },
  { canal: "orquidea", nombre: "Personal y talento" },
  { canal: "hielo", nombre: "Técnica y montaje" },
  { canal: "cobalto", nombre: "Logística y viajes" },
  { canal: "plata", nombre: "Resguardo y fondos" },
];

// Se busca por palabra, sin tildes ni mayúsculas. La primera coincidencia gana, así que lo más específico va arriba.
const REGLAS: [Canal, string[]][] = [
  ["cobalto", ["logistica", "pasaje", "hospedaje", "hotel", "viatico", "flete", "movilidad", "almacen", "arancel", "aduana", "courier", "transporte", "limpieza"]],
  ["orquidea", ["personal", "staff", "modelo", "anfitrion", "host", "montajista", "alimentacion", "artista", "promotor", "talento"]],
  ["plata", ["seguridad", "ambulancia", "imprevisto", "garantia", "adelanto", "seguro"]],
  ["hielo", ["tecnic", "pantalla", "sonido", "luces", "luz", "electrogeno", "energia", "estructura", "toldo", "mobiliario", "escenario", "drone"]],
  ["violeta", ["produccion", "fabricacion", "derecho", "efecto", "premio", "producto", "proveedor", "marca"]],
];

const plano = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Canal de una partida por su nombre. Lo que no se reconoce va a Producción. */
export function canalDePartida(partida: string): Canal {
  const p = plano(partida);
  for (const [canal, claves] of REGLAS) if (claves.some((c) => p.includes(c))) return canal;
  return "violeta";
}

/** Canal de cada una de las 5 piezas de la planificación. */
const CANAL_PIEZA: Record<string, Canal> = {
  legal: "plata",
  personal: "orquidea",
  tecnico: "hielo",
  presupuesto: "cobalto",
  aprobaciones: "violeta",
};
export function canalDePieza(clave: string): Canal {
  return CANAL_PIEZA[clave] ?? "hielo";
}

/** Agrupa las partidas por canal, conservando el orden de los grupos y de las partidas. */
export function agruparPorCanal<T>(items: T[], nombre: (t: T) => string): (GrupoCanal & { items: T[] })[] {
  return GRUPOS_PARTIDAS.map((g) => ({ ...g, items: items.filter((t) => canalDePartida(nombre(t)) === g.canal) })).filter((g) => g.items.length > 0);
}
