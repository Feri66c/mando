// Asistente de ubicación (decisión 133): la ficha de zona que arma la IA para que un productor que no conoce
// el lugar entienda cómo se llega, por dónde se entra, por dónde se sale y qué hay cerca.
// Es una REFERENCIA: el productor la confirma en la visita técnica. Aquí se limpia lo que devuelve la IA.

import type { GeoPoint } from "./event-sheet";

export type ZoneDifficulty = "baja" | "media" | "alta";
export type ZoneAccessKind = "publico" | "carga" | "vip" | "emergencia" | "otro";
export type ZoneServiceKind = "clinica" | "comisaria" | "bomberos" | "otro";

export type ZoneSheet = {
  /** Nombre correcto del lugar («Parque de la Exposición»). */
  lugar: string;
  direccion: string;
  /** Una o dos frases: qué tan difícil es la zona y lo primero que hay que saber. */
  resumen: string;
  dificultad: ZoneDifficulty;
  avenidas: string[];
  ingresos: { tipo: ZoneAccessKind; detalle: string }[];
  evacuacion: string[];
  estacionamiento: string[];
  servicios: { tipo: ZoneServiceKind; nombre: string; detalle: string }[];
  trafico: string[];
  consejos: string[];
  fuentes: string[];
  /** true si la IA pudo consultar internet; false si solo usó lo que ya sabía. */
  verificada: boolean;
  generadaEl: string;
  punto: GeoPoint | null;
};

export const ZONE_DIFFICULTY_LABEL: Record<ZoneDifficulty, string> = {
  baja: "Zona sencilla",
  media: "Zona con cuidado",
  alta: "Zona difícil",
};

export const ZONE_ACCESS_LABEL: Record<ZoneAccessKind, string> = {
  publico: "Público",
  carga: "Carga y montaje",
  vip: "VIP / invitados",
  emergencia: "Emergencia",
  otro: "Otro",
};

export const ZONE_SERVICE_LABEL: Record<ZoneServiceKind, string> = {
  clinica: "Clínica / hospital",
  comisaria: "Comisaría",
  bomberos: "Bomberos",
  otro: "Otro",
};

export const ZONE_SHEET_NOTE =
  "Referencia armada por la IA de MANDO con fuentes públicas. Confírmala en la visita técnica antes de usarla para el plan de seguridad.";

const str = (v: unknown, max: number): string => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function list(v: unknown, max = 8, len = 200): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of v) {
    const s = str(item, len);
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  const s = str(v, 30).toLowerCase() as T;
  return allowed.includes(s) ? s : fallback;
}

function point(v: unknown): GeoPoint | null {
  if (!v || typeof v !== "object") return null;
  const { lat, lng } = v as { lat?: unknown; lng?: unknown };
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180 || (a === 0 && b === 0)) return null;
  return { lat: Math.round(a * 1e6) / 1e6, lng: Math.round(b * 1e6) / 1e6 };
}

/** Limpia la ficha de zona (de la IA o de la base). Devuelve null si no trae nada útil. */
export function normalizeZoneSheet(raw: unknown): ZoneSheet | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const ingresos = (Array.isArray(r.ingresos) ? r.ingresos : [])
    .map((i) => {
      const o = (i ?? {}) as Record<string, unknown>;
      return { tipo: pick(o.tipo, ["publico", "carga", "vip", "emergencia", "otro"] as const, "otro"), detalle: str(o.detalle, 200) };
    })
    .filter((i) => i.detalle)
    .slice(0, 8);
  const servicios = (Array.isArray(r.servicios) ? r.servicios : [])
    .map((i) => {
      const o = (i ?? {}) as Record<string, unknown>;
      return {
        tipo: pick(o.tipo, ["clinica", "comisaria", "bomberos", "otro"] as const, "otro"),
        nombre: str(o.nombre, 120),
        detalle: str(o.detalle, 160),
      };
    })
    .filter((s) => s.nombre)
    .slice(0, 8);
  const sheet: ZoneSheet = {
    lugar: str(r.lugar, 160),
    direccion: str(r.direccion, 300),
    resumen: str(r.resumen, 400),
    dificultad: pick(r.dificultad, ["baja", "media", "alta"] as const, "media"),
    avenidas: list(r.avenidas, 8, 120),
    ingresos,
    evacuacion: list(r.evacuacion),
    estacionamiento: list(r.estacionamiento, 6),
    servicios,
    trafico: list(r.trafico, 6),
    consejos: list(r.consejos, 6),
    fuentes: list(r.fuentes, 12, 300),
    verificada: r.verificada === true,
    generadaEl: str(r.generadaEl, 40) || new Date().toISOString(),
    punto: point(r.punto),
  };
  const useful =
    sheet.resumen || sheet.avenidas.length || sheet.ingresos.length || sheet.evacuacion.length || sheet.servicios.length || sheet.trafico.length;
  return useful ? sheet : null;
}

/** Texto para mandar el lugar por WhatsApp: nombre, dirección y los enlaces de Google Maps y Waze. */
export function placeShareText(place: { name?: string | null; address?: string | null; google?: string | null; waze?: string | null }): string {
  const lines = [
    place.name ? `Lugar del evento: ${place.name}` : "Lugar del evento",
    place.address ? `Dirección: ${place.address}` : "",
    place.google ? `Google Maps: ${place.google}` : "",
    place.waze ? `Waze: ${place.waze}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

export type PlaceGuess = {
  /** El nombre correcto del lugar, si es un lugar conocido. */
  nombre: string;
  /** Dirección completa: calle o avenida, distrito, ciudad. */
  direccion: string;
  /** Qué buscar en el mapa para dar con el punto. */
  busqueda: string;
  /** true si lo que escribió el productor tenía el nombre o la dirección mal o incompletos. */
  corregido: boolean;
  /** Una frase corta para el productor («Se llama Parque de la Exposición, no Parque La Exposición»). */
  nota: string;
  /** Coordenadas aproximadas que da la IA, solo si el buscador de mapas no encuentra la dirección. */
  aprox: GeoPoint | null;
  /** false si la IA no reconoce el lugar. */
  encontrado: boolean;
};

/** Limpia la respuesta de la IA cuando corrige un lugar. */
export function normalizePlaceGuess(raw: unknown): PlaceGuess | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const guess: PlaceGuess = {
    nombre: str(r.nombre, 160),
    direccion: str(r.direccion, 300),
    busqueda: str(r.busqueda, 300),
    corregido: r.corregido === true,
    nota: str(r.nota, 240),
    aprox: point({ lat: r.lat, lng: r.lng }),
    encontrado: r.encontrado !== false,
  };
  if (!guess.encontrado || (!guess.direccion && !guess.busqueda)) return null;
  if (!guess.busqueda) guess.busqueda = [guess.nombre, guess.direccion].filter(Boolean).join(", ");
  return guess;
}

/** Cómo queda escrita la dirección cuando el productor acepta la corrección. */
export function guessAddress(g: Pick<PlaceGuess, "nombre" | "direccion">): string {
  const dir = g.direccion.trim();
  const name = g.nombre.trim();
  if (!name || dir.toLowerCase().includes(name.toLowerCase())) return dir.slice(0, 300);
  return `${name}, ${dir}`.slice(0, 300);
}
