// Exportar el brief (decisión 135): un solo botón «Exportar» que pregunta el formato (PDF, Word o JPG)
// y qué logos van en la cabecera: el de la productora que maneja el MANDO, los de las marcas del evento
// (cliente, agencia) o uno que se adjunta solo para esta vez.

export type ExportFormat = "pdf" | "word" | "jpg";

export const EXPORT_FORMATS: { clave: ExportFormat; nombre: string; detalle: string }[] = [
  { clave: "pdf", nombre: "PDF", detalle: "Para mandar o imprimir" },
  { clave: "word", nombre: "Word", detalle: "Para seguir editándolo" },
  { clave: "jpg", nombre: "JPG", detalle: "Una imagen para WhatsApp" },
];

/** Un logo que se puede poner en el brief exportado. «org» es la productora; «marca:<id>» es una marca del evento. */
export type ExportLogo = { key: string; label: string; url: string };

const LOGO_KEY = /^(org|marca:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
export const MAX_EXPORT_LOGOS = 4;
export const MAX_CUSTOM_LOGO_BYTES = 2 * 1024 * 1024;

/** Lee la lista de logos elegidos («org,marca:…»). Descarta lo que no sea una clave válida y repetidos. */
export function parseLogoKeys(raw: unknown): string[] {
  const parts = Array.isArray(raw) ? raw : String(raw ?? "").split(",");
  const out: string[] = [];
  for (const p of parts) {
    const k = String(p ?? "").trim().toLowerCase();
    if (LOGO_KEY.test(k) && !out.includes(k)) out.push(k);
    if (out.length >= MAX_EXPORT_LOGOS) break;
  }
  return out;
}

/** Dónde guarda el navegador el logo adjuntado para esta exportación (no se sube a ninguna parte). */
export const customLogoStorageKey = (eventId: string) => `mando-brief-logo-${eventId}`;

export type ImageInfo = { type: "png" | "jpg"; width: number; height: number };

/** Tipo y tamaño de una imagen PNG o JPG leyendo su cabecera. null si no es ninguna de las dos. */
export function imageInfo(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = dv.getUint32(16);
    const height = dv.getUint32(20);
    return width > 0 && height > 0 ? { type: "png", width, height } : null;
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      // SOF0..SOF15 salvo DHT (C4), JPG (C8) y DAC (CC): ahí está el tamaño.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = (bytes[i + 5] << 8) | bytes[i + 6];
        const width = (bytes[i + 7] << 8) | bytes[i + 8];
        return width > 0 && height > 0 ? { type: "jpg", width, height } : null;
      }
      if (len < 2) return null;
      i += 2 + len;
    }
  }
  return null;
}

/** Medidas para que el logo quepa en la cabecera sin deformarse. */
export function fitLogo(info: Pick<ImageInfo, "width" | "height">, maxWidth = 160, maxHeight = 56): { width: number; height: number } {
  const scale = Math.min(maxWidth / info.width, maxHeight / info.height, 1);
  return { width: Math.max(1, Math.round(info.width * scale)), height: Math.max(1, Math.round(info.height * scale)) };
}
