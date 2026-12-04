// Ficha del evento (decisiones 121 a 126): código interno, cuentas oficiales, dirección con mapa y hora del cliente.
// Todo lo que aquí se calcula también lo puede repetir la app del teléfono: no depende de la web.

import clientZones from "../../../config/zonas-cliente.json";
import { DEFAULT_TIMEZONE, zoneLabel } from "./time";

// ---------------------------------------------------------------------------
// Código interno (orden de servicio)
// ---------------------------------------------------------------------------

/**
 * El código lo pone la base al crear el evento y nadie lo puede cambiar: OS-AAAAMMDD-HHMM-NNNN,
 * con la fecha y la hora de creación en hora de Lima y un correlativo que nunca se repite.
 */
export const SERVICE_CODE_PATTERN = /^OS-\d{8}-\d{4}-\d{4,}$/;
export const SERVICE_CODE_EXAMPLE = "OS-AAAAMMDD-HHMM-0001";

/** Lo mismo que hace la base, para mostrar un ejemplo o probarlo: OS-20261204-1532-0042. */
export function serviceCode(createdIso: string, sequence: number): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: DEFAULT_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(createdIso))
      .map((p) => [p.type, p.value]),
  );
  return `OS-${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}-${String(sequence).padStart(4, "0")}`;
}

/** "jue. 4 dic. 2026 · 15:32:07 (hora de Lima)": el momento exacto en que se creó, con segundos. */
export function createdStamp(createdIso: string): string {
  const d = new Date(createdIso);
  const day = new Intl.DateTimeFormat("es-PE", { timeZone: DEFAULT_TIMEZONE, weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("es-PE", { timeZone: DEFAULT_TIMEZONE, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(d);
  return `${day} · ${time} (hora de Lima)`;
}

// ---------------------------------------------------------------------------
// Cuentas oficiales en redes
// ---------------------------------------------------------------------------

export type SocialNetwork = "instagram" | "facebook" | "tiktok" | "linkedin";
export type SocialAccounts = Partial<Record<SocialNetwork, string>>;

export const SOCIAL_NETWORKS: readonly { clave: SocialNetwork; nombre: string; ejemplo: string; nota?: string }[] = [
  { clave: "instagram", nombre: "Instagram", ejemplo: "marca.oficial" },
  { clave: "facebook", nombre: "Facebook", ejemplo: "MarcaOficial" },
  { clave: "tiktok", nombre: "TikTok", ejemplo: "marca.oficial" },
  { clave: "linkedin", nombre: "LinkedIn", ejemplo: "company/marca", nota: "Para eventos corporativos" },
];

const DOMAIN: Record<SocialNetwork, RegExp> = {
  instagram: /^(?:www\.|m\.)?instagram\.com$/i,
  facebook: /^(?:www\.|m\.|web\.)?(?:facebook|fb)\.com$/i,
  tiktok: /^(?:www\.|m\.)?tiktok\.com$/i,
  linkedin: /^(?:[a-z]{2,3}\.|www\.)?linkedin\.com$/i,
};
const HANDLE: Record<SocialNetwork, RegExp> = {
  instagram: /^[A-Za-z0-9._]{1,30}$/,
  facebook: /^[A-Za-z0-9.\-]{1,80}$/,
  tiktok: /^[A-Za-z0-9._]{1,24}$/,
  linkedin: /^(?:company|in|school|showcase)\/[A-Za-z0-9\-_.%]{1,100}$/,
};

/**
 * Deja la cuenta limpia, se escriba como se escriba: «@marca», «marca» o el enlace del perfil.
 * Devuelve "" si está vacía y null si no parece una cuenta de esa red.
 */
export function normalizeSocial(network: SocialNetwork, raw: string | null | undefined): string | null {
  let s = String(raw ?? "").trim();
  if (!s) return "";
  const url = s.match(/^(?:https?:\/\/)?([^/\s?#]+\.[a-z]{2,})(\/[^\s]*)?$/i);
  if (url && /\.(com|net)$/i.test(url[1])) {
    if (!DOMAIN[network].test(url[1])) return null;
    s = decodeURIComponent((url[2] ?? "").split(/[?#]/)[0]).replace(/^\/+|\/+$/g, "");
  }
  s = s.replace(/^@+/, "");
  if (network === "linkedin") {
    s = s.replace(/^\/+|\/+$/g, "");
    if (!s.includes("/")) s = `company/${s}`;
    const [kind, ...rest] = s.split("/");
    s = `${kind.toLowerCase()}/${rest[0] ?? ""}`;
  } else if (network === "tiktok") {
    s = s.replace(/^@/, "").split("/")[0];
  } else {
    s = s.split("/")[0];
  }
  return HANDLE[network].test(s) ? s : null;
}

/** Enlace al perfil oficial. */
export function socialUrl(network: SocialNetwork, handle: string): string {
  switch (network) {
    case "instagram":
      return `https://www.instagram.com/${handle}/`;
    case "facebook":
      return `https://www.facebook.com/${handle}`;
    case "tiktok":
      return `https://www.tiktok.com/@${handle}`;
    case "linkedin":
      return `https://www.linkedin.com/${handle}/`;
  }
}

/** Cómo se lee la cuenta en pantalla y en el PDF: «@marca» o «linkedin.com/company/marca». */
export function socialLabel(network: SocialNetwork, handle: string): string {
  return network === "linkedin" ? `linkedin.com/${handle}` : `@${handle}`;
}

/** Lee las cuentas de un formulario o de la base y devuelve solo las válidas. */
export function cleanSocial(input: Record<string, unknown> | null | undefined): { accounts: SocialAccounts; invalid: SocialNetwork[] } {
  const accounts: SocialAccounts = {};
  const invalid: SocialNetwork[] = [];
  for (const { clave } of SOCIAL_NETWORKS) {
    const value = normalizeSocial(clave, typeof input?.[clave] === "string" ? (input[clave] as string) : "");
    if (value === null) invalid.push(clave);
    else if (value) accounts[clave] = value;
  }
  return { accounts, invalid };
}

// ---------------------------------------------------------------------------
// Dirección y georreferencia
// ---------------------------------------------------------------------------

export type GeoPoint = { lat: number; lng: number };

const valid = (lat: number, lng: number): GeoPoint | null =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)
    ? { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 }
    : null;

/**
 * Saca las coordenadas de lo que el productor pegue: «-12.0931, -77.0465», un enlace de Google Maps
 * (con @lat,lng, !3d…!4d…, q= o ll=) o un enlace de Waze (ll= o latlng=).
 */
export function parseCoords(text: string | null | undefined): GeoPoint | null {
  const s = decodeURIComponent(String(text ?? "").trim());
  if (!s) return null;
  const num = "(-?\\d{1,3}(?:\\.\\d+)?)";
  const tries = [
    new RegExp(`!3d${num}!4d${num}`),
    new RegExp(`@${num},${num}`),
    new RegExp(`[?&](?:q|query|ll|latlng|center|destination)=${num}\\s*,\\s*${num}`),
    new RegExp(`^${num}\\s*,\\s*${num}$`),
  ];
  for (const re of tries) {
    const m = s.match(re);
    if (m) {
      const p = valid(Number(m[1]), Number(m[2]));
      if (p) return p;
    }
  }
  return null;
}

/** Enlaces para abrir el lugar en Google Maps y en Waze: con coordenadas si las hay; si no, con la dirección. */
export function mapLinks(place: { address?: string | null; point?: GeoPoint | null }): { google: string; waze: string } | null {
  const address = String(place.address ?? "").trim();
  if (place.point) {
    const ll = `${place.point.lat},${place.point.lng}`;
    return {
      google: `https://www.google.com/maps/search/?api=1&query=${ll}`,
      waze: `https://waze.com/ul?ll=${ll}&navigate=yes`,
    };
  }
  if (!address) return null;
  const q = encodeURIComponent(address);
  return {
    google: `https://www.google.com/maps/search/?api=1&query=${q}`,
    waze: `https://waze.com/ul?q=${q}&navigate=yes`,
  };
}

/** Mapa para mirar en pantalla (OpenStreetMap, sin clave). */
export function mapEmbedUrl(point: GeoPoint, span = 0.006): string {
  const bbox = [point.lng - span, point.lat - span * 0.6, point.lng + span, point.lat + span * 0.6].map((n) => n.toFixed(6)).join(",");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${point.lat},${point.lng}`;
}

export type MapTile = { url: string; left: number; top: number };

/**
 * Mapa fijo para imprimir: las teselas de OpenStreetMap que cubren un recuadro de width×height
 * con el lugar justo al centro. Las imágenes sí salen en el PDF; un mapa interactivo no.
 */
export function staticMapTiles(point: GeoPoint, opts: { zoom?: number; width?: number; height?: number } = {}): { tiles: MapTile[]; width: number; height: number } {
  const zoom = opts.zoom ?? 16;
  const width = opts.width ?? 720;
  const height = opts.height ?? 320;
  const scale = 256 * 2 ** zoom;
  const px = ((point.lng + 180) / 360) * scale;
  const rad = (point.lat * Math.PI) / 180;
  const py = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * scale;
  const left0 = px - width / 2;
  const top0 = py - height / 2;
  const max = 2 ** zoom;
  const tiles: MapTile[] = [];
  for (let ty = Math.floor(top0 / 256); ty * 256 < top0 + height; ty++) {
    for (let tx = Math.floor(left0 / 256); tx * 256 < left0 + width; tx++) {
      if (ty < 0 || ty >= max) continue;
      const wrapped = ((tx % max) + max) % max;
      tiles.push({ url: `https://tile.openstreetmap.org/${zoom}/${wrapped}/${ty}.png`, left: Math.round(tx * 256 - left0), top: Math.round(ty * 256 - top0) });
    }
  }
  return { tiles, width, height };
}

// ---------------------------------------------------------------------------
// Hora según el cliente
// ---------------------------------------------------------------------------

export type ClientZone = { zona: string; nombre: string };
export const CLIENT_ZONES: readonly ClientZone[] = clientZones.zonas;

/** La zona del cliente solo si está en la lista; si no, ninguna. */
export function pickClientZone(value: string | null | undefined): string | null {
  return CLIENT_ZONES.some((z) => z.zona === value) ? (value as string) : null;
}

export function clientZoneLabel(zone: string): string {
  return CLIENT_ZONES.find((z) => z.zona === zone)?.nombre ?? zoneLabel(zone);
}

/** Minutos que la zona lleva sobre UTC en ese instante (Lima: -300). Tiene en cuenta el horario de verano. */
export function zoneOffsetMinutes(iso: string, zone: string): number {
  const d = new Date(iso);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
}

function hoursText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export type ClientTime = {
  /** "15:00" en la hora del cliente. */
  time: string;
  /** "jue 10 dic" en la hora del cliente. */
  day: string;
  /** Minutos que el cliente va adelante (+) o atrás (−) de la hora del evento. */
  diffMinutes: number;
  /** "5 h más que Lima", "2 h menos que Lima" o "la misma hora que Lima". */
  diffText: string;
  /** Si para el cliente ya es otro día (o todavía el día anterior). */
  dayShift: -1 | 0 | 1;
  /** "Reino Unido". */
  place: string;
};

/** Qué hora es para el cliente cuando en el evento es la hora indicada. */
export function clientTime(iso: string, eventZone: string, clientZone: string): ClientTime {
  const diff = zoneOffsetMinutes(iso, clientZone) - zoneOffsetMinutes(iso, eventZone);
  const fmt = (zone: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-PE", { timeZone: zone, ...o }).format(new Date(iso));
  const ymd = (zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  const a = ymd(eventZone);
  const b = ymd(clientZone);
  const where = zoneLabel(eventZone);
  return {
    time: fmt(clientZone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    day: fmt(clientZone, { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, ""),
    diffMinutes: diff,
    diffText: diff === 0 ? `la misma hora que ${where}` : `${hoursText(Math.abs(diff))} ${diff > 0 ? "más" : "menos"} que ${where}`,
    dayShift: b === a ? 0 : b > a ? 1 : -1,
    place: clientZoneLabel(clientZone),
  };
}

/** La frase completa: «Para el cliente en Reino Unido serán las 15:00 (5 h más que Lima).» */
export function clientTimeSentence(iso: string, eventZone: string, clientZone: string): string {
  const c = clientTime(iso, eventZone, clientZone);
  const shift = c.dayShift === 1 ? ` del ${c.day}, ya del día siguiente` : c.dayShift === -1 ? ` del ${c.day}, todavía el día anterior` : "";
  return `Para el cliente en ${c.place} serán las ${c.time}${shift} (${c.diffText}).`;
}

// ---------------------------------------------------------------------------
// Referencias del brief (imágenes y audios)
// ---------------------------------------------------------------------------

export type ReferenceKind = "imagen" | "audio" | "documento";

/** «Ref. 3 · locucion.mp3»: el nombre con que se guarda, para que el brief pueda decir «según Ref. 3». */
export function referenceName(n: number, fileName: string): string {
  const clean = fileName.replace(/[\r\n]+/g, " ").trim() || "archivo";
  return `Ref. ${n} · ${clean}`.slice(0, 200);
}

/** El número de una referencia por su nombre guardado, o null si es un documento sin número. */
export function referenceNumber(name: string): number | null {
  const m = name.match(/^Ref\.\s*(\d{1,3})\b/);
  return m ? Number(m[1]) : null;
}

const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|webm|amr|caf)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|heic|heif)$/i;

export function referenceKind(name: string, mime?: string | null): ReferenceKind {
  if (mime?.startsWith("audio/") || AUDIO_EXT.test(name)) return "audio";
  if (mime?.startsWith("image/") || IMAGE_EXT.test(name)) return "imagen";
  return "documento";
}

/**
 * La sección «Referencias» que se suma al final del brief: cada referencia con su número, su tipo
 * y lo que hay que tomar de ella. Así el brief final puede decir «según Ref. 2».
 */
export function referencesSection(refs: readonly { n: number; kind: ReferenceKind; name: string; note?: string | null }[]): string {
  if (refs.length === 0) return "";
  const kindLabel: Record<ReferenceKind, string> = { imagen: "imagen", audio: "audio", documento: "documento" };
  const lines = refs.map((r) => {
    const note = String(r.note ?? "").replace(/\s+/g, " ").trim();
    return `- Ref. ${r.n} (${kindLabel[r.kind]}, ${r.name})${note ? `: ${note}` : ""}`;
  });
  return `## Referencias\n${lines.join("\n")}`;
}
