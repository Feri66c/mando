// Cola sin señal (decisión 15). Las marcas, respuestas y evidencias se guardan primero en el teléfono y se envían
// en cuanto hay señal. Cada operación lleva su referencia (client_ref): si llega dos veces, el servidor la ignora.
// La lógica de qué enviar y qué reintentar vive en @mando/core/queue; aquí solo se guarda y se envía.
import { useSyncExternalStore } from "react";
import NetInfo from "@react-native-community/netinfo";
import { File } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import {
  dueOps,
  emptyQueue,
  enqueue,
  markFailed,
  markSent,
  retryNow,
  discard as discardOp,
  type QueuePayload,
  type QueueState,
  type QueuedOp,
} from "@mando/core/queue";
import { evidencePath } from "@mando/core/evidence";
import { supabase } from "./supabase";
import { readJson, writeJson } from "./store";

const KEY = "queue:v1";
let state: QueueState = emptyQueue;
let loaded = false;
let flushing = false;
let online = true;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

async function save(next: QueueState) {
  state = next;
  emit();
  await writeJson(KEY, state);
}

export async function loadQueue() {
  if (loaded) return;
  loaded = true;
  state = (await readJson<QueueState>(KEY)) ?? emptyQueue;
  emit();
}

/** Guarda la operación y trata de enviarla de inmediato. Devuelve su referencia. */
export async function addToQueue(eventId: string, payload: QueuePayload): Promise<string> {
  await loadQueue();
  const id = randomUUID();
  await save(enqueue(state, { id, eventId, createdAt: new Date().toISOString(), payload }));
  void flushQueue();
  return id;
}

export async function discard(id: string) {
  const op = state.ops.find((o) => o.id === id);
  if (op?.payload.kind === "evidence" && op.payload.localUri) removeLocal(op.payload.localUri);
  await save(discardOp(state, id));
}

function removeLocal(uri: string) {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // ya no estaba
  }
}

type SendError = { message?: string; status?: number; code?: string };

async function send(op: QueuedOp): Promise<SendError | null> {
  const p = op.payload;
  if (p.kind === "mark") {
    const { error, status } = await supabase.rpc("mark_item", {
      p_item: p.itemId,
      p_action: p.action,
      p_occurred_at: p.occurredAt,
      p_client_ref: op.id,
    });
    return error ? { message: error.message, code: error.code, status } : null;
  }
  if (p.kind === "answer") {
    const { error, status } = await supabase.rpc("answer_check", { p_check: p.checkId, p_answer: p.answer, p_client_ref: op.id });
    return error ? { message: error.message, code: error.code, status } : null;
  }
  // Evidencia: primero el archivo al cubo privado, después el registro con su huella.
  let filePath: string | null = null;
  if (p.localUri) {
    const file = new File(p.localUri);
    if (!file.exists) return { message: "El archivo ya no está en el teléfono.", status: 400 };
    filePath = evidencePath(p.eventId, op.id, p.fileName ?? "archivo.bin");
    const body = await file.arrayBuffer();
    const up = await supabase.storage
      .from("evidences")
      .upload(filePath, body, { contentType: p.mime ?? "application/octet-stream", upsert: false });
    if (up.error && !/exists|duplicate/i.test(up.error.message)) {
      const status = Number((up.error as { statusCode?: string | number }).statusCode ?? 0) || 0;
      return { message: up.error.message, status };
    }
  }
  const { error, status } = await supabase.rpc("add_evidence", {
    p_event: p.eventId,
    p_kind: p.evidenceKind,
    p_file_path: filePath,
    p_note: p.note,
    p_sha256: p.sha256,
    p_captured_at: p.capturedAt,
    p_route_item: p.routeItemId,
    p_moment: p.momentId,
    p_alert: null,
    p_visible: p.visible,
    p_client_ref: op.id,
  });
  if (error) return { message: error.message, code: error.code, status };
  if (p.localUri) removeLocal(p.localUri);
  return null;
}

/** Envía lo que toca. Una sola pasada a la vez; sin señal no intenta. */
export async function flushQueue(): Promise<void> {
  await loadQueue();
  if (flushing || !online) return;
  flushing = true;
  try {
    for (const op of dueOps(state, new Date())) {
      let error: SendError | null;
      try {
        error = await send(op);
      } catch (e) {
        error = { message: e instanceof Error ? e.message : String(e) };
      }
      await save(error ? markFailed(state, op.id, error, new Date()) : markSent(state, op.id));
      if (error && !online) break;
    }
  } finally {
    flushing = false;
  }
}

let started = false;
/** Se llama una vez al abrir la app: escucha la señal y reintenta cada 15 segundos. */
export function startQueue() {
  if (started) return;
  started = true;
  void loadQueue().then(flushQueue);
  NetInfo.addEventListener((s) => {
    const was = online;
    online = s.isConnected !== false && s.isInternetReachable !== false;
    emit();
    if (online && !was) void save(retryNow(state, new Date())).then(flushQueue);
  });
  setInterval(() => void flushQueue(), 15_000);
}

export async function sendNow() {
  await save(retryNow(state, new Date()));
  await flushQueue();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useQueue(): QueueState {
  return useSyncExternalStore(subscribe, () => state);
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, () => online);
}
