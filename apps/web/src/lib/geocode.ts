import "server-only";

// Buscador de direcciones (OpenStreetMap, gratis y sin clave). Lo usan «Ubicar en el mapa» y el asistente de ubicación.

import { parseCoords, type GeoPoint } from "@mando/core/event-sheet";

export type GeocodeHit = { point: GeoPoint; label: string | null };

/** Busca la dirección en el mapa. Devuelve null si no la encuentra; lanza un error si el buscador no responde. */
export async function geocode(q: string): Promise<GeocodeHit | null> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=es&q=${encodeURIComponent(q.slice(0, 400))}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "MANDO/1.0 (https://mando-sage.vercel.app)", Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(String(res.status));
  const rows = (await res.json()) as { lat: string; lon: string; display_name?: string }[];
  const first = rows[0];
  const point = first ? parseCoords(`${first.lat},${first.lon}`) : null;
  return point ? { point, label: first.display_name ?? null } : null;
}

/** Igual que geocode, pero sin lanzar: null si no encuentra o si el buscador falla. */
export async function geocodeSafe(q: string): Promise<GeocodeHit | null> {
  try {
    return q.trim() ? await geocode(q) : null;
  } catch {
    return null;
  }
}
