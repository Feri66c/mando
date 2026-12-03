import lastMinute from "../../../config/ultimo-minuto.json";
import type { EvidenceKind } from "./labels";

/** Tipo de evidencia según el archivo. */
export function kindFromMime(mime: string): Exclude<EvidenceKind, "note"> {
  if (mime.startsWith("image/")) return "photo";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return "document";
}

/** Extensión segura para la ruta del archivo: solo letras y números, máximo 8. */
export function safeExtension(fileName: string): string {
  const ext = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : "";
  return /^[a-z0-9]{1,8}$/.test(ext) ? ext : "bin";
}

/** Ruta del archivo en el cubo de evidencias: <evento>/<id>.<ext>. */
export function evidencePath(eventId: string, fileId: string, fileName: string): string {
  return `${eventId}/${fileId}.${safeExtension(fileName)}`;
}

/** Huella SHA-256 en hexadecimal (prueba de que el archivo no se tocó después). */
export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const MAX_EVIDENCE_BYTES = 50 * 1024 * 1024;

/** Ruta de lo que sube un tramitador con su enlace (decisión 119): <evento>/expediente/delegado/<delegación>/<id>.<extensión>. */
export function delegatedPath(eventId: string, delegationId: string, fileId: string, fileName: string): string {
  return `${eventId}/expediente/delegado/${delegationId}/${fileId}.${safeExtension(fileName)}`;
}

/** Ruta de un archivo del expediente dentro del cubo privado: <evento>/expediente/<id>.<extensión>. */
export function requirementPath(eventId: string, fileId: string, fileName: string): string {
  return `${eventId}/expediente/${fileId}.${safeExtension(fileName)}`;
}

/** Ruta de la foto de un elemento por aprobar: <evento>/aprobaciones/<id>.<extensión>. */
export function approvalPath(eventId: string, fileId: string, fileName: string): string {
  return `${eventId}/aprobaciones/${fileId}.${safeExtension(fileName)}`;
}

/** Ruta de la foto o de la copia del DNI de una persona: personas/<organización>/<foto|dni>/<id>.<extensión>. */
export function personFilePath(organizationId: string, kind: "foto" | "dni", fileId: string, fileName: string): string {
  return `personas/${organizationId}/${kind}/${fileId}.${safeExtension(fileName)}`;
}

// ---- Registrar un cambio (decisiones 80 y 108) ----

/** Qué cambia para la cadena de mando. La urgencia la calcula el servidor con la hora del evento. */
export const CHANGE_KINDS = ["persona", "proveedor", "horario", "locacion", "otro"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

export type LastMinuteKind = { clave: string; nombre: string; ejemplo: string; cambia: ChangeKind; ir_a: string | null };
export const LAST_MINUTE_KINDS: readonly LastMinuteKind[] = lastMinute.tipos as LastMinuteKind[];

export function validateLastMinute(): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  for (const k of LAST_MINUTE_KINDS) {
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(k.clave)) problems.push(`Clave inválida: ${k.clave}.`);
    if (keys.has(k.clave)) problems.push(`Tipo repetido: ${k.clave}.`);
    keys.add(k.clave);
    if (!k.nombre.trim() || k.nombre.length > 60) problems.push(`Nombre inválido en ${k.clave}.`);
    if (!(CHANGE_KINDS as readonly string[]).includes(k.cambia)) problems.push(`«cambia» inválido en ${k.clave}.`);
  }
  if (LAST_MINUTE_KINDS.length === 0) problems.push("Falta al menos un tipo de último minuto.");
  return problems;
}
