import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { processNextCostFile } from "@/lib/cost-reader";
import { getSupabaseConfig } from "@/lib/supabase/config";

/**
 * Trabajador de la carga masiva de costos (decisión 137). La base lo llama cada minuto mientras haya cola,
 * con su clave en «x-mando-clave» (la misma de los avisos, que vive solo en la base). Sin clave válida, la base
 * no le entrega nada: cada función vuelve a revisar la clave. Lee varios archivos a la vez durante unos 4 minutos.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const PARALLEL = 3;
const START_BEFORE_MS = 170_000; // no empieza un archivo nuevo pasado este tiempo, para terminar antes del límite

export async function POST(request: NextRequest) {
  const key = request.headers.get("x-mando-clave") ?? "";
  const config = getSupabaseConfig();
  if (!config || key.length < 32 || key.length > 200) return NextResponse.json({ ok: false }, { status: 401 });
  const client = createClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: valid } = await client.rpc("avisos_key_ok", { p_key: key });
  if (valid !== true) return NextResponse.json({ ok: false }, { status: 401 });

  const started = Date.now();
  let done = 0;
  let stop = false;
  async function lane() {
    while (!stop && Date.now() - started < START_BEFORE_MS) {
      try {
        const r = await processNextCostFile(client, key, null);
        if (!r) return; // cola vacía
        done++;
        if (r.status === "pending") stop = true; // la IA de MANDO está ocupada o sin clave: se retoma el próximo minuto
      } catch {
        return;
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, lane));
  return NextResponse.json({ ok: true, processed: done });
}
