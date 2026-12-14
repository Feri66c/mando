"use client";

// Biblioteca de costos (decisiones 136 y 137). Solo el productor general.
// Carga masiva (muchos archivos, una carpeta o un ZIP con carpetas), cola en segundo plano con avance,
// bandeja de dudas, precios raros, unir partidas y el rango de inversión con valoración por asteriscos.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { unzip } from "fflate";
import {
  costQueueProgress,
  costUploadFolder,
  deleteCostBudget,
  discardCostFile,
  estimateEventInvestment,
  estimateExcel,
  saveEventEstimate,
  processCostQueueNow,
  queueCostFiles,
  rereadCostFile,
  resolveCostReview,
  resolveCostSuggestion,
  retryCostErrors,
  setCostItemCounts,
  costSourceItems,
  updateCostItem,
  suggestCostMerges,
  type CostSourceItem,
  type EstimateResult,
  type EstimateRow,
  type Progress,
  type QueueFile,
  type ReviewMeta,
} from "@/app/actions/costos";
import { buttonGhost, buttonPrimary, buttonSecondary, inputClass } from "@/components/operacion/ui";
import { getBrowserClient } from "@/lib/supabase/browser";
import { BULK_MAX_BYTES, CEILING_MARGIN, ORIGINS, STAR_LABELS, cleanDraftItems, fileExtension, isBulkReadable, starMark, type CostDraftItem, type Origin, type Stars } from "@mando/core/cost-library";
import { RUBROS } from "@mando/core/breakdown";
import { formatMoney } from "@mando/core/planning";

const label = "block text-sm font-medium";
const EVENT_TYPES = ["Sampling", "Activación en centro comercial", "Fiesta corporativa", "Feria", "Concierto", "Podcast"];
const CURRENCIES = ["PEN", "USD", "EUR", "COP", "CLP", "MXN", "ARS", "BRL", "BOB"];
const MIME: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  csv: "text/csv",
  txt: "text/plain",
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

// ---------------------------------------------------------------------------
// Juntar archivos: elegidos, de una carpeta, arrastrados o dentro de ZIPs
// ---------------------------------------------------------------------------

type Picked = { path: string; blob: Blob };

function unzipAsync(data: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => unzip(data, (err, out) => (err ? reject(err) : resolve(out))));
}

async function expand(files: Picked[], skipped: { n: number }): Promise<Picked[]> {
  const out: Picked[] = [];
  for (const f of files) {
    if (fileExtension(f.path) === "zip") {
      try {
        const entries = await unzipAsync(new Uint8Array(await f.blob.arrayBuffer()));
        const base = f.path.replace(/\.zip$/i, "");
        for (const [name, bytes] of Object.entries(entries)) {
          if (name.endsWith("/")) continue;
          const path = `${base}/${name}`;
          if (isBulkReadable(path)) out.push({ path, blob: new Blob([bytes as BlobPart]) });
          else skipped.n++;
        }
      } catch {
        skipped.n++;
      }
    } else if (isBulkReadable(f.path)) out.push(f);
    else skipped.n++;
  }
  return out;
}

/** Carpetas arrastradas: se recorren completas. */
async function fromDrop(items: DataTransferItemList): Promise<Picked[]> {
  type Entry = { isFile: boolean; isDirectory: boolean; fullPath: string; file?: (cb: (f: File) => void, err: (e: unknown) => void) => void; createReader?: () => { readEntries: (cb: (e: Entry[]) => void, err: (e: unknown) => void) => void } };
  const out: Picked[] = [];
  async function walk(entry: Entry): Promise<void> {
    if (entry.isFile && entry.file) {
      const file = await new Promise<File>((res, rej) => entry.file!(res, rej));
      out.push({ path: entry.fullPath.replace(/^\//, ""), blob: file });
    } else if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise<Entry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e);
      }
    }
  }
  const entries = [...items].map((i) => (i as DataTransferItem & { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.()).filter(Boolean) as Entry[];
  for (const e of entries) await walk(e);
  return out;
}

async function sha256(blob: Blob): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const safeName = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/_+/g, "_").slice(-90) || "archivo";

// ---------------------------------------------------------------------------
// Carga masiva
// ---------------------------------------------------------------------------

export function BulkUploader() {
  const router = useRouter();
  const [origin, setOrigin] = useState<Origin>("propio");
  const [adjust, setAdjust] = useState(100);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const filesRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    dirRef.current?.setAttribute("webkitdirectory", "");
  }, []);

  async function run(picked: Picked[]) {
    setError(null);
    setDone(null);
    try {
      const skipped = { n: 0 };
      setBusy("Abriendo archivos y ZIPs…");
      const all = await expand(picked, skipped);
      const big = all.filter((f) => f.blob.size > BULK_MAX_BYTES).length;
      const files = all.filter((f) => f.blob.size > 0 && f.blob.size <= BULK_MAX_BYTES);
      if (!files.length) throw new Error("No encontré presupuestos que MANDO lea (Excel .xlsx, CSV, PDF, Word o fotos).");
      const supabase = getBrowserClient();
      if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
      const target = await costUploadFolder();
      if (!target.ok) throw new Error(target.error);

      let importId: string | null = null;
      let queued = 0;
      let duplicates = 0;
      let uploaded = 0;
      const pending: QueueFile[] = [];
      const flush = async () => {
        while (pending.length) {
          const chunk = pending.splice(0, 200);
          const r = await queueCostFiles({ importId, origin, foreignAdjustPct: adjust, files: chunk });
          if (!r.ok) throw new Error(r.error);
          importId = r.importId;
          queued += r.queued;
          duplicates += r.duplicates;
        }
      };
      let next = 0;
      const lane = async () => {
        while (next < files.length) {
          const i = next++;
          const f = files[i];
          const ext = fileExtension(f.path);
          const parts = f.path.split("/");
          const name = parts.pop() ?? f.path;
          const path = `${target.folder}/${String(i).padStart(5, "0")}-${safeName(name)}`;
          const hash = await sha256(f.blob);
          const { error: upErr } = await supabase.storage.from("costos").upload(path, f.blob, { contentType: MIME[ext] ?? "application/octet-stream", upsert: false });
          if (upErr) throw new Error(/row-level|policy|permission|not found/i.test(upErr.message) ? "No se pudo subir: falta instalar la pieza 42 de la base o no eres productor general." : `No se pudo subir «${name}»: ${upErr.message}`);
          pending.push({ name, folder: parts.join("/"), path, size: f.blob.size, sha256: hash });
          uploaded++;
          setBusy(`Subiendo ${uploaded} de ${files.length}…`);
        }
      };
      await Promise.all(Array.from({ length: 4 }, lane));
      setBusy("Poniendo en la cola…");
      await flush();
      setDone(
        `${queued} presupuesto(s) en la cola.` +
          (duplicates ? ` ${duplicates} ya estaban cargados y se saltaron.` : "") +
          (skipped.n ? ` ${skipped.n} archivo(s) no son presupuestos y se dejaron fuera.` : "") +
          (big ? ` ${big} pesan más de 20 MB y se dejaron fuera.` : "") +
          " La IA de MANDO los lee en segundo plano: puedes cerrar la página.",
      );
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar.");
    } finally {
      setBusy(null);
    }
  }

  const fromInput = (list: FileList | null) => [...(list ?? [])].map((f) => ({ path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, blob: f as Blob }));

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setOver(false);
          if (busy) return;
          const items = e.dataTransfer.items;
          void run(items?.length ? await fromDrop(items) : fromInput(e.dataTransfer.files));
        }}
        className={`rounded-card border-2 border-dashed p-6 text-center transition-colors ${over ? "border-gold-300 bg-gold-500/10" : "border-line"}`}
      >
        <p className="font-semibold">Arrastra aquí tus presupuestos: archivos, carpetas o ZIP</p>
        <p className="mt-1 text-sm text-ink-muted">
          Cientos o miles a la vez. Excel (.xlsx), CSV, PDF, Word o fotos, hasta 20 MB cada uno. Los nombres de las carpetas ayudan a la IA de MANDO (por ejemplo «Conciertos/2024/Lima»).
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <label className={`${buttonPrimary} cursor-pointer ${busy ? "pointer-events-none opacity-60" : ""}`}>
            Cargar presupuestos
            <input ref={filesRef} type="file" multiple accept=".xlsx,.csv,.txt,.pdf,.png,.jpg,.jpeg,.webp,.docx,.zip" className="sr-only" disabled={Boolean(busy)} onChange={(e) => { void run(fromInput(e.target.files)); e.target.value = ""; }} />
          </label>
          <label className={`${buttonGhost} cursor-pointer ${busy ? "pointer-events-none opacity-60" : ""}`}>
            Elegir una carpeta
            <input ref={dirRef} type="file" multiple className="sr-only" disabled={Boolean(busy)} onChange={(e) => { void run(fromInput(e.target.files)); e.target.value = ""; }} />
          </label>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="cm-origen" className={label}>De dónde vienen</label>
          <select id="cm-origen" value={origin} onChange={(e) => setOrigin(e.target.value as Origin)} className={inputClass}>
            {Object.entries(ORIGINS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="cm-ajuste" className={label}>Si un presupuesto es de otro país, ajústalo al (%)</label>
          <input id="cm-ajuste" inputMode="decimal" value={adjust} onChange={(e) => setAdjust(Number(e.target.value) || 0)} className={`${inputClass} max-w-40 font-mono`} />
          <p className="text-xs text-ink-muted">100 si cuesta lo mismo en tu mercado; 50 si en Perú cuesta la mitad.</p>
        </div>
      </div>
      {busy && <p role="status" className="text-sm">{busy}</p>}
      {error && <p role="alert" className="border border-critical/40 bg-critical/10 px-3 py-2 text-sm">{error}</p>}
      {done && <p role="status" className="text-sm text-[#8fe0b8]">{done}</p>}
    </div>
  );
}

/** Avance de la cola. Con la página abierta, además ayuda a leer (dos archivos a la vez). */
export function QueueProgress({ initial }: { initial: Progress | null }) {
  const router = useRouter();
  const [p, setP] = useState<Progress | null>(initial);
  const [helping, setHelping] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const active = Boolean(p && (p.pending > 0 || p.processing > 0));

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const next = await costQueueProgress();
      if (!alive) return;
      setP((prev) => {
        if (prev && next && (prev.done !== next.done || prev.review !== next.review)) router.refresh();
        return next;
      });
    };
    const id = setInterval(() => void tick(), 5000);
    void tick();
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [router]);

  useEffect(() => {
    // Se vuelve a montar cuando «active» cambia: al terminar la cola, la limpieza apaga los carriles.
    if (!helping || !active) return;
    let alive = true;
    const lane = async () => {
      while (alive) {
        const r = await processCostQueueNow();
        if (!r.ok) {
          setNote(r.error);
          setHelping(false);
          return;
        }
        if (r.status === null || r.status === "pending") await new Promise((res) => setTimeout(res, 8000));
      }
    };
    void Promise.all([lane(), lane()]);
    return () => {
      alive = false;
    };
  }, [helping, active]);

  const [refreshing, setRefreshing] = useState(false);
  const update = async () => {
    setRefreshing(true);
    const next = await costQueueProgress();
    setP(next);
    router.refresh();
    setRefreshing(false);
  };

  if (!p || p.total === 0) return null;
  // Cada archivo de la carga cuenta: en la biblioteca, con dudas, con error o descartado por ti.
  const read = p.done + p.review + p.error + p.discarded;
  const pct = Math.round((read / p.total) * 100);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-mono text-lg font-semibold">
          {read} de {p.total} leídos
        </p>
        <div className="flex items-baseline gap-3">
          <p className="text-sm text-ink-muted">{active ? (helping ? "Leyendo… (también sigue con la página cerrada)" : "Leyendo en segundo plano…") : "Terminado"}</p>
          <button type="button" onClick={() => void update()} disabled={refreshing} className={buttonGhost} aria-label="Actualizar el avance">
            <span aria-hidden className={`inline-block ${refreshing ? "animate-spin" : ""}`}>↻</span> Actualizar
          </button>
        </div>
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-surface-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full bg-gold-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-sm">
        <span className="text-[#8fe0b8]">{p.done} en la biblioteca</span> · <span className="text-gold-300">{p.review} con dudas</span>
        {p.error > 0 && <span className="text-[#ff6f86]"> · {p.error} con error</span>}
        {p.discarded > 0 && (
          <>
            {" · "}
            <a href="#no-entraron" className="underline">
              {p.discarded} descartado{p.discarded === 1 ? "" : "s"} por ti
            </a>
          </>
        )}
        {p.pending + p.processing > 0 && ` · ${p.pending + p.processing} por leer`}
        {p.duplicates > 0 && ` · ${p.duplicates} repetidos saltados`}
      </p>
      {p.done > 0 && (
        <p role="status" className="text-sm text-[#8fe0b8]">
          ✓ Guardado. Cada archivo que la IA de MANDO lee sin dudas se guarda solo en tu biblioteca: no hace falta un botón de guardar.
          {p.review > 0 ? " Los que tienen dudas se guardan cuando los revisas abajo." : ""}
        </p>
      )}
      {p.lastErrors.length > 0 && <p className="text-xs text-ink-muted">Errores: {p.lastErrors.join(" · ")}</p>}
      {p.error > 0 && (
        <button
          type="button"
          className="text-sm underline"
          onClick={async () => {
            const r = await retryCostErrors();
            setNote(r.ok ? `${r.count} vuelven a la cola.` : (r.error ?? "No se pudo."));
            setHelping(true);
            void update();
          }}
        >
          Reintentar los que fallaron
        </button>
      )}
      {note && <p role="status" className="text-sm">{note}</p>}
    </div>
  );
}

/** Un archivo que no entró a la biblioteca: lo vuelve a leer sin subirlo otra vez. */
export function RereadCostFile({ fileId }: { fileId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={busy}
        className={buttonSecondary}
        onClick={async () => {
          setBusy(true);
          const r = await rereadCostFile(fileId);
          setBusy(false);
          if (!r.ok) setMsg(r.error ?? "No se pudo.");
          else router.refresh();
        }}
      >
        <span aria-hidden>↻</span> {busy ? "Enviando…" : "Volver a leer"}
      </button>
      {msg && <p role="alert" className="text-xs text-[#ff6f86]">{msg}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bandeja de dudas
// ---------------------------------------------------------------------------

export type DraftSource = { title?: string; origin?: string; event_type?: string; country?: string; city?: string; currency?: string; budget_year?: number | null; adjust_pct?: number; notes?: string };
export type DraftItemDb = { rubro: string; concept_key: string; concept: string; original: string; unit: string; quantity: number; days: number; unit_cost: number };

export function ReviewItem({ fileId, name, folder, doubts, draft }: { fileId: string; name: string; folder: string | null; doubts: string[]; draft: { source: DraftSource | null; items: DraftItemDb[] } | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const src = draft?.source ?? {};
  const [meta, setMeta] = useState<ReviewMeta>({
    title: src.title ?? name,
    origin: src.origin === "referencia" ? "referencia" : "propio",
    eventType: src.event_type ?? "",
    country: src.country ?? "Perú",
    city: src.city ?? "",
    currency: src.currency ?? "PEN",
    budgetYear: src.budget_year ?? null,
    adjustPct: src.adjust_pct ?? 100,
    notes: src.notes ?? "",
  });
  const [items, setItems] = useState<CostDraftItem[]>(() =>
    cleanDraftItems(
      (draft?.items ?? []).map((i) => ({ rubro: i.rubro, conceptKey: i.concept_key, concept: i.concept, original: i.original, unit: i.unit, quantity: i.quantity, days: i.days, unitCost: i.unit_cost })),
    ),
  );
  const set = (patch: Partial<ReviewMeta>) => setMeta({ ...meta, ...patch });
  const setItem = (i: number, patch: Partial<CostDraftItem>) => setItems(items.map((it, n) => (n === i ? { ...it, ...patch } : it)));
  const chosen = items.filter((i) => i.include && i.unitCost > 0);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold">{name}</p>
          {folder && <p className="text-xs text-ink-muted">{folder}</p>}
          <ul className="mt-1 list-disc pl-5 text-sm text-gold-300">
            {doubts.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        </div>
        <div className="flex gap-2">
          <button type="button" className={buttonSecondary} onClick={() => setOpen(!open)}>
            {open ? "Cerrar" : "Revisar"}
          </button>
          <button
            type="button"
            className={buttonGhost}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await discardCostFile(fileId);
              setBusy(false);
              if (!r.ok) setError(r.error ?? "No se pudo.");
              else router.refresh();
            }}
          >
            Descartar
          </button>
        </div>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <input aria-label="Nombre" value={meta.title} onChange={(e) => set({ title: e.target.value })} className={`${inputClass} sm:col-span-3`} />
            <input aria-label="Tipo de evento" list="rv-tipos" placeholder="Tipo de evento" value={meta.eventType} onChange={(e) => set({ eventType: e.target.value })} className={inputClass} />
            <input aria-label="País" placeholder="País" value={meta.country} onChange={(e) => set({ country: e.target.value })} className={inputClass} />
            <input aria-label="Ciudad" placeholder="Ciudad" value={meta.city} onChange={(e) => set({ city: e.target.value })} className={inputClass} />
            <select aria-label="Moneda" value={meta.currency} onChange={(e) => set({ currency: e.target.value })} className={inputClass}>
              {[...new Set([meta.currency, ...CURRENCIES])].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input aria-label="Año" placeholder="Año" inputMode="numeric" value={meta.budgetYear ?? ""} onChange={(e) => set({ budgetYear: Number(e.target.value) || null })} className={`${inputClass} font-mono`} />
            <input aria-label="Ajuste a tu mercado (%)" inputMode="decimal" value={meta.adjustPct} onChange={(e) => set({ adjustPct: Number(e.target.value) || 0 })} className={`${inputClass} font-mono`} />
            <datalist id="rv-tipos">
              {EVENT_TYPES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-sm">
              <thead>
                <tr className="text-left font-mono text-xs uppercase tracking-wider text-ink-muted">
                  <th className="py-2 pr-2">Usar</th>
                  <th className="py-2 pr-2">Partida</th>
                  <th className="py-2 pr-2">Rubro</th>
                  <th className="py-2 pr-2">Unidad</th>
                  <th className="py-2 pr-2 text-right">Cant. × días</th>
                  <th className="py-2 text-right">Precio unit. ({meta.currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((it, i) => (
                  <tr key={i} className={it.include ? "" : "opacity-50"}>
                    <td className="py-1.5 pr-2">
                      <input type="checkbox" aria-label={`Usar ${it.concept}`} checked={it.include} onChange={(e) => setItem(i, { include: e.target.checked })} className="size-5" />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input aria-label="Partida" value={it.concept} onChange={(e) => setItem(i, { concept: e.target.value })} className="w-full bg-transparent" />
                      {it.original && <p className="truncate text-xs text-ink-muted" title={it.original}>{it.original}</p>}
                    </td>
                    <td className="py-1.5 pr-2">
                      <select aria-label="Rubro" value={it.rubro} onChange={(e) => setItem(i, { rubro: e.target.value })} className="bg-transparent">
                        {RUBROS.map((r) => (
                          <option key={r.codigo} value={r.codigo}>{r.codigo} · {r.nombre}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 pr-2">
                      <input aria-label="Unidad" value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })} className="w-24 bg-transparent" />
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono">{it.quantity} × {it.days}</td>
                    <td className="py-1.5 text-right">
                      <input aria-label="Precio unitario" inputMode="decimal" value={it.unitCost} onChange={(e) => setItem(i, { unitCost: Number(e.target.value) || 0 })} className="w-28 bg-transparent text-right font-mono" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            className={buttonPrimary}
            disabled={busy || !chosen.length}
            onClick={async () => {
              setBusy(true);
              setError(null);
              const r = await resolveCostReview({ fileId, meta, items });
              setBusy(false);
              if (!r.ok) setError(r.error);
              else router.refresh();
            }}
          >
            {busy ? "Guardando…" : `Guardar en la biblioteca (${chosen.length})`}
          </button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Precios raros y unir partidas
// ---------------------------------------------------------------------------

export function OutlierToggle({ itemId, counts }: { itemId: string; counts: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className="text-sm underline"
      onClick={async () => {
        setBusy(true);
        await setCostItemCounts(itemId, !counts);
        setBusy(false);
        router.refresh();
      }}
    >
      {counts ? "Ya no cuenta" : "Sí cuenta"}
    </button>
  );
}

/**
 * Un precio raro con «Editar» (decisión 139): corrige nombre, partida, unidad, cantidad, días o precio en la moneda
 * del presupuesto. MANDO recalcula y vuelve a revisar si sigue siendo raro.
 */
export function OutlierRow({
  item,
  priceLabel,
  normalLabel,
  concepts,
}: {
  item: { id: string; concept: string; conceptKey: string; unit: string; quantity: number; days: number; unitCost: number; currency: string; counts: boolean; sourceTitle: string };
  priceLabel: string;
  normalLabel: string | null;
  concepts: { key: string; name: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [f, setF] = useState({ concept: item.concept, conceptKey: item.conceptKey, unit: item.unit, quantity: String(item.quantity), days: String(item.days), unitCost: String(item.unitCost) });
  const set = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }));
  const options = concepts.some((c) => c.key === item.conceptKey) ? concepts : [{ key: item.conceptKey, name: item.concept }, ...concepts];
  return (
    <li className="py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm">
          <span className="font-semibold">{item.concept}</span> <span className="text-ink-muted">por {item.unit}</span>
          <span className="ml-2 font-mono">{priceLabel}</span>
          {normalLabel && <span className="ml-2 text-xs text-ink-muted">lo normal: {normalLabel}</span>}
          {item.sourceTitle && <p className="text-xs text-ink-muted">{item.sourceTitle}</p>}
        </div>
        <div className="flex items-center gap-4">
          <button type="button" className="text-sm underline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            <span aria-hidden>✎</span> {open ? "Cerrar" : "Editar"}
          </button>
          <OutlierToggle itemId={item.id} counts={item.counts} />
        </div>
      </div>
      {open && (
        <form
          className="mt-3 grid gap-2 border border-line p-3 sm:grid-cols-6"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setMsg(null);
            const r = await updateCostItem(item.id, {
              concept: f.concept,
              conceptKey: f.conceptKey,
              unit: f.unit,
              quantity: Number(f.quantity.replace(",", ".")),
              days: Number(f.days.replace(",", ".")),
              unitCost: Number(f.unitCost.replace(/,/g, "")),
            });
            setBusy(false);
            if (!r.ok) return setMsg(r.error);
            setMsg(r.outlier ? "Guardado. Sigue fuera de lo normal: usa «Sí cuenta» si es real." : "Guardado ✓ Ya entra al promedio.");
            router.refresh();
          }}
        >
          <label className="text-xs sm:col-span-3">
            Nombre
            <input value={f.concept} onChange={(e) => set({ concept: e.target.value })} className={inputClass} />
          </label>
          <label className="text-xs sm:col-span-3">
            Partida de la biblioteca
            <select value={f.conceptKey} onChange={(e) => set({ conceptKey: e.target.value })} className={inputClass}>
              {options.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs sm:col-span-2">
            Unidad
            <input value={f.unit} onChange={(e) => set({ unit: e.target.value })} className={inputClass} />
          </label>
          <label className="text-xs">
            Cantidad
            <input inputMode="decimal" value={f.quantity} onChange={(e) => set({ quantity: e.target.value })} className={inputClass} />
          </label>
          <label className="text-xs">
            Días
            <input inputMode="decimal" value={f.days} onChange={(e) => set({ days: e.target.value })} className={inputClass} />
          </label>
          <label className="text-xs sm:col-span-2">
            Precio unitario por día ({item.currency})
            <input inputMode="decimal" value={f.unitCost} onChange={(e) => set({ unitCost: e.target.value })} className={inputClass} />
          </label>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-6">
            <button type="submit" disabled={busy} className={buttonPrimary}>
              {busy ? "Guardando…" : "Guardar cambio"}
            </button>
            {msg && (
              <p role="status" className="text-sm">
                {msg}
              </p>
            )}
          </div>
        </form>
      )}
    </li>
  );
}

/** Las partidas de un presupuesto cargado: se leen al abrirlo. */
export function SourceItems({ sourceId }: { sourceId: string }) {
  const [items, setItems] = useState<CostSourceItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <details
      className="mt-2"
      onToggle={async (e) => {
        if (!(e.currentTarget as HTMLDetailsElement).open || items) return;
        const r = await costSourceItems(sourceId);
        if (r.ok) setItems(r.items);
        else setError(r.error);
      }}
    >
      <summary className="cursor-pointer text-sm underline">Ver partidas</summary>
      {error && <p className="mt-2 text-sm text-[#ff6f86]">{error}</p>}
      {!items && !error && <p className="mt-2 text-sm text-ink-muted">Cargando…</p>}
      {items && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="text-left font-mono text-xs uppercase tracking-wider text-ink-muted">
                <th className="py-1 pr-2">Partida</th>
                <th className="py-1 pr-2 text-right">Cant.</th>
                <th className="py-1 pr-2 text-right">Días</th>
                <th className="py-1 text-right">Precio unit.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="py-1 pr-2">
                    {i.concept} <span className="text-xs text-ink-muted">por {i.unit}</span>
                    {i.outlier && !i.counts && <span className="ml-1 text-xs text-gold-300">· raro</span>}
                  </td>
                  <td className="py-1 pr-2 text-right font-mono">{i.quantity}</td>
                  <td className="py-1 pr-2 text-right font-mono">{i.days}</td>
                  <td className="py-1 text-right font-mono">
                    {i.currency} {i.unitCost.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}

/** «Ampliar todo» / «Comprimir todo»: abre o cierra todas las secciones de la biblioteca. */
export function FoldAll() {
  const toggle = (open: boolean) => document.querySelectorAll<HTMLDetailsElement>("details[data-fold]").forEach((d) => (d.open = open));
  return (
    <div className="flex gap-2">
      <button type="button" className={buttonGhost} onClick={() => toggle(true)}>
        <span aria-hidden>▾</span> Ampliar todo
      </button>
      <button type="button" className={buttonGhost} onClick={() => toggle(false)}>
        <span aria-hidden>▴</span> Comprimir todo
      </button>
    </div>
  );
}

export function SuggestMergesButton() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        className={buttonSecondary}
        onClick={async () => {
          setBusy(true);
          const r = await suggestCostMerges();
          setBusy(false);
          setNote(r.ok ? (r.count ? `La IA de MANDO propone ${r.count} unión(es). Revísalas abajo.` : "No encontré partidas repetidas con otro nombre.") : r.error);
        }}
      >
        {busy ? "La IA de MANDO está revisando los nombres…" : "Unificar partidas con la IA de MANDO"}
      </button>
      {note && <p role="status" className="mt-2 text-sm">{note}</p>}
    </div>
  );
}

export function SuggestionActions({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const act = async (accept: boolean) => {
    setBusy(true);
    await resolveCostSuggestion(id, accept);
    setBusy(false);
    router.refresh();
  };
  return (
    <span className="flex gap-2">
      <button type="button" disabled={busy} className={buttonSecondary} onClick={() => void act(true)}>
        Unir
      </button>
      <button type="button" disabled={busy} className={buttonGhost} onClick={() => void act(false)}>
        No son lo mismo
      </button>
    </span>
  );
}

export function DeleteCostSource({ id, title }: { id: string; title: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {confirm ? (
        <>
          <button
            type="button"
            disabled={busy}
            className="text-sm font-semibold text-[#ff6f86] underline"
            onClick={async () => {
              setBusy(true);
              const r = await deleteCostBudget(id);
              setBusy(false);
              if (!r.ok) setError(r.error ?? "No se pudo quitar.");
            }}
          >
            {busy ? "Quitando…" : `Sí, quitar «${title}»`}
          </button>
          <button type="button" className="text-sm underline" onClick={() => setConfirm(false)}>
            No
          </button>
        </>
      ) : (
        <button type="button" className="text-sm text-ink-muted underline" onClick={() => setConfirm(true)}>
          Quitar
        </button>
      )}
      {error && <span role="alert" className="text-sm">{error}</span>}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Rango de inversión con valoración por asteriscos
// ---------------------------------------------------------------------------

const STAR_COLOR = { 3: "text-[#8fe0b8]", 2: "text-ice-300", 1: "text-gold-300", 0: "text-[#ff6f86]" } as const;

/** «Estimar la inversión»: rango piso–techo del brief con la biblioteca. Privado: no se imprime. */
type Line = EstimateRow;
const STAR_OPTIONS: Stars[] = [3, 2, 1, 0];

function totalsOf(lines: Line[]) {
  const sub = (l: Line) => (l.stars === 0 ? 0 : Math.round(l.unitCost * l.quantity * l.days * 100) / 100);
  const floor = Math.round(lines.reduce((a, l) => a + sub(l), 0) * 100) / 100;
  const universes = STAR_OPTIONS.map((st) => {
    const mine = lines.filter((l) => l.stars === st);
    return { stars: st, count: mine.length, subtotal: Math.round(mine.reduce((a, l) => a + sub(l), 0) * 100) / 100 };
  });
  return { floor, ceiling: Math.round(floor * (1 + CEILING_MARGIN) * 100) / 100, universes, sub };
}

/**
 * Rango de inversión con asteriscos (decisiones 136, 137 y 140). Doble clic en una partida para editarla; «Guardar» la deja
 * guardada para exportar o imprimir después. El Excel y la impresión usan lo que está en pantalla.
 */
/** Tipos de partida que elige el productor general (decisión 141). «Otro» deja escribirlo libre. */
const UNIT_KINDS = [
  { value: "servicio", label: "Servicio" },
  { value: "arquitectura", label: "Arquitectura" },
  { value: "paquete", label: "Paquete" },
] as const;

function UnitPicker({ value, onChange }: { value: string; onChange: (unit: string) => void }) {
  const known = UNIT_KINDS.some((k) => k.value === value.trim().toLowerCase());
  return (
    <>
      <select
        aria-label="Tipo de partida"
        value={known ? value.trim().toLowerCase() : "otro"}
        onChange={(e) => onChange(e.target.value === "otro" ? "" : e.target.value)}
        className={inputClass}
      >
        {UNIT_KINDS.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
        <option value="otro">Otro…</option>
      </select>
      {!known && (
        <input
          aria-label="Escribe la unidad"
          autoFocus={value === ""}
          placeholder="Escribe cuál (ej.: día, kit)"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputClass} mt-1`}
        />
      )}
    </>
  );
}

export function InvestmentEstimate({ eventId, eventName, initial }: { eventId: string; eventName: string; initial: Extract<EstimateResult, { ok: true }> | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<Extract<EstimateResult, { ok: true }> | null>(initial);
  const [lines, setLines] = useState<Line[]>(initial?.lines ?? []);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(initial?.savedAt ?? null);
  const [note, setNote] = useState<string | null>(null);

  const change = (i: number, x: Partial<Line>) => {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...x, edited: true } : l)));
    setDirty(true);
  };
  const draft = () => ({ currency: res!.currency, lines, notes: res!.notes, byType: res!.byType, rateSource: res!.rateSource });

  async function download() {
    if (!res) return;
    const r = await estimateExcel(eventId, draft());
    if (!r.ok) return setNote(r.error);
    const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: MIME.xlsx }));
    const a = document.createElement("a");
    a.href = url;
    a.download = r.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function print() {
    if (!res) return;
    const t = totalsOf(lines);
    const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const m = (v: number) => esc(formatMoney(v, res.currency));
    const w = window.open("", "_blank");
    if (!w) return setNote("Tu navegador bloqueó la ventana de impresión. Permite ventanas emergentes para MANDO.");
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Rango de inversión - ${esc(eventName)}</title>
<style>body{font:13px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;color:#111;margin:24px}h1{font-size:20px;margin:0 0 4px}p{margin:4px 0}
table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border-bottom:1px solid #ddd;padding:5px 6px;text-align:left;vertical-align:top}
th{font-size:11px;text-transform:uppercase;color:#555}.n{text-align:right;font-family:ui-monospace,Menlo,monospace;white-space:nowrap}.s{font-weight:700}tfoot td{font-weight:700}</style></head><body>
<h1>Rango de inversión · ${esc(eventName)}</h1>
<p><b>${m(t.floor)} a ${m(t.ceiling)}</b> (piso: precio promedio; techo: piso + ${Math.round(CEILING_MARGIN * 100)} % de imprevistos; sin impuestos ni fee)</p>
<table><thead><tr><th>Partida</th><th class="n">Cant.</th><th>Unidad</th><th class="n">Días</th><th class="n">Precio unit.</th><th class="n">Subtotal</th><th>Valor</th></tr></thead><tbody>
${lines.map((l) => `<tr><td>${esc(l.concept)}${l.edited ? " ✎" : ""}</td><td class="n">${l.quantity}</td><td>${esc(l.unit)}</td><td class="n">${l.days}</td><td class="n">${m(l.unitCost)}</td><td class="n">${m(t.sub(l))}</td><td class="s">${starMark(l.stars)}</td></tr>`).join("")}
</tbody><tfoot>${t.universes.map((u) => `<tr><td colspan="5">${starMark(u.stars)} ${esc(STAR_LABELS[u.stars].name)} (${u.count})</td><td class="n">${m(u.subtotal)}</td><td></td></tr>`).join("")}
<tr><td colspan="5">Total (piso)</td><td class="n">${m(t.floor)}</td><td></td></tr></tfoot></table>
${res.notes ? `<p>Supuestos: ${esc(res.notes)}</p>` : ""}
<p style="color:#666;font-size:11px">*** know-how (biblioteca) · ** mercado (IA) · * sui generis, sin confirmar · 0 por estudiar · ✎ editado a mano</p>
</body></html>`);
    w.document.close();
    w.focus();
    w.print();
  }

  const t = totalsOf(lines);
  return (
    <div className="print:hidden">
      <button
        type="button"
        disabled={busy}
        className={buttonSecondary}
        onClick={async () => {
          if (dirty && !window.confirm("Tienes cambios sin guardar. ¿Estimar de nuevo y perderlos?")) return;
          setBusy(true);
          setError(null);
          const r = await estimateEventInvestment(eventId);
          setBusy(false);
          if (!r.ok) return setError(r.error);
          setRes(r);
          setLines(r.lines);
          setDirty(true);
          setSavedAt(null);
          setEditing(null);
        }}
      >
        {busy ? "Estimando con tu biblioteca…" : res ? "Estimar de nuevo" : "Estimar la inversión"}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm">
          {error}
        </p>
      )}
      {res && (
        <div className="mt-3">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-ink-muted">Rango de inversión</p>
          <p className="mt-1 font-mono text-2xl font-semibold">
            {formatMoney(t.floor, res.currency)} <span className="text-ink-muted">a</span> {formatMoney(t.ceiling, res.currency)}
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            Piso: precio promedio. Techo: piso + {Math.round(CEILING_MARGIN * 100)} % de imprevistos. Sin impuestos ni fee.{" "}
            {res.byType ? "Biblioteca de este tipo de evento." : "Toda tu biblioteca."}
          </p>
          <ul aria-label="Universos del presupuesto" className="mt-3 grid gap-1 text-sm">
            {t.universes.map((u) => (
              <li key={u.stars} className="flex items-baseline gap-2">
                <span className={`w-8 shrink-0 font-mono font-bold ${STAR_COLOR[u.stars]}`}>{starMark(u.stars)}</span>
                <span className="flex-1">
                  {STAR_LABELS[u.stars].name} <span className="text-ink-muted">({u.count})</span>
                </span>
                <span className="font-mono">{formatMoney(u.subtotal, res.currency)}</span>
              </li>
            ))}
          </ul>
          {t.universes.find((u) => u.stars === 0 && u.count > 0) && (
            <p className="mt-2 text-sm text-[#ff6f86]">Hay partidas en 0: prepara un estudio previo de su costo antes de darle el rango al cliente.</p>
          )}
          {res.notes && <p className="mt-2 text-sm">Supuestos: {res.notes}</p>}
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" className={buttonGhost} onClick={() => void download()}>
              Descargar en Excel
            </button>
            <button type="button" className={buttonGhost} onClick={print}>
              Imprimir
            </button>
            <button type="button" className="text-sm underline" onClick={() => setOpen(!open)}>
              {open ? "Ocultar partidas" : `Ver y editar las ${lines.length} partidas`}
            </button>
          </div>
          {open && (
            <>
              <p className="mt-3 text-xs text-ink-muted">Doble clic en una partida (o ✎) para cambiar cantidad, días, precio o su valor. Los totales se recalculan solos.</p>
              <ul className="mt-1 divide-y divide-line text-sm">
                {lines.map((l, i) =>
                  editing === i ? (
                    <li key={i} className="grid gap-2 bg-surface-200/40 p-2 sm:grid-cols-12">
                      <label className="text-xs sm:col-span-12">
                        Partida
                        <input value={l.concept} onChange={(e) => change(i, { concept: e.target.value })} className={inputClass} />
                      </label>
                      <label className="text-xs sm:col-span-2">
                        Cantidad
                        <input inputMode="decimal" defaultValue={l.quantity} onChange={(e) => change(i, { quantity: Number(e.target.value.replace(",", ".")) || 0 })} className={inputClass} />
                      </label>
                      <label className="text-xs sm:col-span-3">
                        Unidad
                        <UnitPicker value={l.unit} onChange={(unit) => change(i, { unit })} />
                      </label>
                      <label className="text-xs sm:col-span-2">
                        Días
                        <input inputMode="decimal" defaultValue={l.days} onChange={(e) => change(i, { days: Number(e.target.value.replace(",", ".")) || 0 })} className={inputClass} />
                      </label>
                      <label className="text-xs sm:col-span-3">
                        Precio unitario ({res.currency})
                        <input inputMode="decimal" defaultValue={l.unitCost} onChange={(e) => change(i, { unitCost: Number(e.target.value.replace(/,/g, "")) || 0 })} className={inputClass} />
                      </label>
                      <label className="text-xs sm:col-span-2">
                        Valor
                        <select value={l.stars} onChange={(e) => change(i, { stars: Number(e.target.value) as Stars })} className={inputClass}>
                          {STAR_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {starMark(st)} {STAR_LABELS[st].name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="flex flex-wrap items-center gap-3 sm:col-span-12">
                        <button type="button" className={buttonSecondary} onClick={() => setEditing(null)}>
                          Listo
                        </button>
                        <span className="font-mono">= {formatMoney(t.sub(l), res.currency)}</span>
                        {l.stars === 0 && <span className="text-xs text-[#ff6f86]">Una partida «0» vale 0 hasta que tenga su estudio de costo.</span>}
                        <button
                          type="button"
                          className="ml-auto text-sm text-[#ff6f86] underline"
                          onClick={() => {
                            setLines((ls) => ls.filter((_, j) => j !== i));
                            setEditing(null);
                            setDirty(true);
                          }}
                        >
                          Quitar partida
                        </button>
                      </div>
                    </li>
                  ) : (
                    <li key={i} className="flex cursor-pointer items-start gap-3 py-1.5 hover:bg-surface-200/30" onDoubleClick={() => setEditing(i)} title="Doble clic para editar">
                      <div className="min-w-0 flex-1">
                        <p>
                          {l.concept}
                          {l.edited && <span className="ml-1 text-xs text-gold-300">✎ editado</span>}
                        </p>
                        <p className="font-mono text-xs text-ink-muted">
                          {l.quantity} {l.unit} × {l.days} día(s) × {formatMoney(l.unitCost, res.currency)}
                        </p>
                      </div>
                      <p className="shrink-0 font-mono">{formatMoney(t.sub(l), res.currency)}</p>
                      <p className={`w-10 shrink-0 text-right font-mono font-bold ${STAR_COLOR[l.stars]}`} title={STAR_LABELS[l.stars].note}>
                        {starMark(l.stars)}
                      </p>
                      <button type="button" aria-label={`Editar ${l.concept}`} className="shrink-0 text-ink-muted" onClick={() => setEditing(i)}>
                        ✎
                      </button>
                    </li>
                  ),
                )}
              </ul>
              <button
                type="button"
                className="mt-2 text-sm underline"
                onClick={() => {
                  setLines((ls) => [...ls, { concept: "Partida nueva", rubro: "PRD", unit: "servicio", quantity: 1, days: 1, unitCost: 0, subtotal: 0, stars: 1, samples: 0, reason: "", edited: true }]);
                  setEditing(lines.length);
                  setDirty(true);
                }}
              >
                ＋ Agregar partida
              </button>
            </>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-3">
            <button
              type="button"
              disabled={saving || !dirty}
              className={buttonPrimary}
              onClick={async () => {
                setSaving(true);
                setNote(null);
                const r = await saveEventEstimate(eventId, draft());
                setSaving(false);
                if (!r.ok) return setNote(r.error);
                setRes(r);
                setLines(r.lines);
                setSavedAt(r.savedAt);
                setDirty(false);
                setEditing(null);
              }}
            >
              {saving ? "Guardando…" : "Guardar"}
            </button>
            <p role="status" className={`text-sm ${dirty ? "text-gold-300" : "text-[#8fe0b8]"}`}>
              {dirty
                ? "Cambios sin guardar"
                : savedAt
                  ? `✓ Guardado el ${new Date(savedAt).toLocaleString("es-PE", { dateStyle: "short", timeStyle: "short", timeZone: "America/Lima" })}`
                  : ""}
            </p>
            {note && <p role="alert" className="text-sm text-[#ff6f86]">{note}</p>}
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            *** know-how (tu biblioteca) · ** mercado internacional (IA) · * sui generis, sin confirmar · 0 por estudiar. Tipo de cambio: {res.rateSource}. Privado: el cliente no lo ve; solo se imprime si tú lo pides.
          </p>
        </div>
      )}
    </div>
  );
}
