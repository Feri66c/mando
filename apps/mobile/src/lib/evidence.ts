// Evidencias desde el teléfono: foto o video con la cámara, o un archivo de la galería.
// El archivo se copia a la carpeta de la app (sobrevive a reinicios), se le calcula su huella SHA-256 en el
// momento de la captura y entra a la cola: si no hay señal, se sube después con la hora real de la toma.
import * as ImagePicker from "expo-image-picker";
import { Directory, File, Paths } from "expo-file-system";
import { CryptoDigestAlgorithm, digest, randomUUID } from "expo-crypto";
import { kindFromMime, safeExtension } from "@mando/core/evidence";
import { addToQueue } from "./queue";

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

function evidenceDir(): Directory {
  const dir = new Directory(Paths.document, "evidencias");
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

export type Capture = { routeItemId?: string | null; momentId?: string | null; note?: string | null };

/** Guarda en la cola un archivo ya en el teléfono (foto, video o audio). */
export async function queueFile(eventId: string, uri: string, mime: string, fileName: string, ctx: Capture) {
  const source = new File(uri);
  const target = new File(evidenceDir(), `${randomUUID()}.${safeExtension(fileName)}`);
  source.copy(target);
  const sha256 = hex(await digest(CryptoDigestAlgorithm.SHA256, new Uint8Array(await target.arrayBuffer())));
  await addToQueue(eventId, {
    kind: "evidence",
    eventId,
    evidenceKind: kindFromMime(mime),
    localUri: target.uri,
    mime,
    fileName,
    sha256,
    note: ctx.note?.trim() || null,
    capturedAt: new Date().toISOString(),
    routeItemId: ctx.routeItemId ?? null,
    momentId: ctx.momentId ?? null,
    visible: true,
  });
}

/** Abre la cámara. Devuelve false si la persona canceló o no dio permiso. */
export async function captureWithCamera(eventId: string, ctx: Capture): Promise<"ok" | "cancel" | "denied"> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return "denied";
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images", "videos"], quality: 0.7, videoMaxDuration: 60 });
  if (result.canceled || !result.assets[0]) return "cancel";
  const a = result.assets[0];
  const mime = a.mimeType ?? (a.type === "video" ? "video/mp4" : "image/jpeg");
  await queueFile(eventId, a.uri, mime, a.fileName ?? (a.type === "video" ? "video.mp4" : "foto.jpg"), ctx);
  return "ok";
}

export async function pickFromLibrary(eventId: string, ctx: Capture): Promise<"ok" | "cancel" | "denied"> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], quality: 0.7 });
  if (result.canceled || !result.assets[0]) return "cancel";
  const a = result.assets[0];
  const mime = a.mimeType ?? (a.type === "video" ? "video/mp4" : "image/jpeg");
  await queueFile(eventId, a.uri, mime, a.fileName ?? "archivo.jpg", ctx);
  return "ok";
}

/** Nota escrita (sin archivo). También entra a la cola. */
export async function queueNote(eventId: string, note: string, ctx: Capture) {
  await addToQueue(eventId, {
    kind: "evidence",
    eventId,
    evidenceKind: "note",
    localUri: null,
    mime: null,
    fileName: null,
    sha256: null,
    note: note.trim(),
    capturedAt: new Date().toISOString(),
    routeItemId: ctx.routeItemId ?? null,
    momentId: ctx.momentId ?? null,
    visible: true,
  });
}
