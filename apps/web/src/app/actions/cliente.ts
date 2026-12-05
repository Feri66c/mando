"use server";

// Mando Cliente (decisión 147). Cada acción llama a una función de la base, que valida el rol:
// las marcas «Para el cliente» y la frase de portada son del productor general; los pedidos, del cliente.

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type ClienteState = { ok: boolean; error: string | null; message?: string };

function friendly(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  if (/client_view|client_ask|set_client_pick|set_client_headline/i.test(message) && /function|schema cache/i.test(message))
    return "Falta instalar la pieza 46 (Mando Cliente) en la base.";
  if (/row-level security|permission denied/i.test(message)) return "No tienes permiso para hacer eso.";
  if (/fetch failed|network/i.test(message)) return "Sin conexión con el servidor. Revisa la señal e intenta de nuevo.";
  return message || "Algo falló. Intenta de nuevo.";
}

async function run(fn: string, args: Record<string, unknown>, message: string): Promise<ClienteState> {
  try {
    const supabase = await createClient();
    if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new Error("Tu sesión terminó. Vuelve a ingresar.");
    const { error } = await supabase.rpc(fn, args);
    if (error) throw error;
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
  refresh();
  return { ok: true, error: null, message };
}

/** Mostrar u ocultar al cliente una foto o una entrada de la bitácora. */
export async function setClientPickAction(input: {
  eventId: string;
  kind: "evidence" | "log";
  ref: string;
  on: boolean;
  stage?: "antes" | "despues" | null;
  caption?: string | null;
}): Promise<ClienteState> {
  return run(
    "set_client_pick",
    {
      p_event: input.eventId,
      p_kind: input.kind,
      p_ref: input.ref,
      p_on: input.on,
      p_stage: input.stage ?? null,
      p_caption: input.caption?.trim() || null,
    },
    input.on ? "Listo: el cliente ya lo ve." : "Listo: oculto al cliente.",
  );
}

export async function setClientHeadlineAction(eventId: string, text: string): Promise<ClienteState> {
  return run("set_client_headline", { p_event: eventId, p_text: text.trim() || null }, text.trim() ? "Frase guardada." : "MANDO armará la frase sola.");
}

/** «Escribir» o «Adjuntar referencia». El archivo, si hay, ya se subió a <evento>/cliente/. */
export async function clientAskAction(input: {
  eventId: string;
  kind: "mensaje" | "referencia";
  body: string;
  filePath?: string | null;
  fileName?: string | null;
  link?: string | null;
}): Promise<ClienteState> {
  const body = input.body.trim();
  if (!body) return { ok: false, error: input.kind === "mensaje" ? "Escribe tu mensaje." : "Cuéntanos qué es esta referencia." };
  const link = input.link?.trim() || null;
  if (link && !/^https?:\/\//i.test(link)) return { ok: false, error: "El enlace tiene que empezar con http:// o https://." };
  return run(
    "client_ask",
    { p_event: input.eventId, p_kind: input.kind, p_body: body, p_file_path: input.filePath ?? null, p_file_name: input.fileName ?? null, p_link: link },
    "Listo: la producción ya lo recibió. Te avisamos aquí cuando lo atiendan.",
  );
}
