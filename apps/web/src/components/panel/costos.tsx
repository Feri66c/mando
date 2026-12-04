"use client";

// Biblioteca de costos (decisión 136): cargar un presupuesto, revisar lo que leyó la IA y guardarlo;
// borrar uno cargado; y estimar el rango de inversión de un evento. Solo el productor general.

import { useState } from "react";
import { deleteCostBudget, estimateEventInvestment, readCostBudget, saveCostBudget, type CostMeta, type EstimateResult } from "@/app/actions/costos";
import { buttonGhost, buttonPrimary, buttonSecondary, inputClass } from "@/components/operacion/ui";
import { ORIGINS, type CostDraftItem, type Origin } from "@mando/core/cost-library";
import { RUBROS } from "@mando/core/breakdown";
import { formatMoney } from "@mando/core/planning";

const label = "block text-sm font-medium";
const EVENT_TYPES = ["Sampling", "Activación en centro comercial", "Fiesta corporativa", "Feria", "Concierto", "Podcast"];
const CURRENCIES = ["PEN", "USD", "EUR", "COP", "CLP", "MXN", "ARS", "BRL", "BOB"];

type Draft = { fileName: string; meta: CostMeta; items: CostDraftItem[]; warning: string | null };

/** «Cargar presupuestos»: sube el archivo, la IA lo lee y aparece la vista previa para aprobar. */
export function CostUploader() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    setDone(null);
    setDraft(null);
    const fd = new FormData();
    fd.set("archivo", file);
    const r = await readCostBudget(fd);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDraft({ fileName: r.fileName, meta: r.meta, items: r.items, warning: r.warning });
  }

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    const r = await saveCostBudget(draft);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDone(`Listo: ${r.count} partidas de «${draft.meta.title}» entraron a tu biblioteca.`);
    setDraft(null);
  }

  const setMeta = (patch: Partial<CostMeta>) => draft && setDraft({ ...draft, meta: { ...draft.meta, ...patch } });
  const setItem = (i: number, patch: Partial<CostDraftItem>) =>
    draft && setDraft({ ...draft, items: draft.items.map((it, n) => (n === i ? { ...it, ...patch } : it)) });
  const chosen = draft?.items.filter((i) => i.include && i.unitCost > 0) ?? [];

  return (
    <div>
      {!draft && (
        <label className={`${buttonPrimary} cursor-pointer ${busy ? "pointer-events-none opacity-60" : ""}`}>
          {busy ? "La IA está leyendo el presupuesto…" : "Cargar presupuestos"}
          <input
            type="file"
            accept=".xlsx,.csv,.txt,.pdf,.png,.jpg,.jpeg,.webp"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {!draft && <p className="mt-2 text-sm text-ink-muted">Excel (.xlsx), CSV, PDF o captura. Hasta 8 MB. Puede tardar uno o dos minutos.</p>}
      {error && (
        <p role="alert" className="mt-3 border border-critical/40 bg-critical/10 px-3 py-2 text-sm">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="mt-3 text-sm text-[#8fe0b8]">
          {done}
        </p>
      )}

      {draft && (
        <section aria-label="Vista previa del presupuesto" className="space-y-4">
          <p className="text-sm text-ink-muted">
            Revisa lo que leyó la IA de <span className="font-semibold text-ink">{draft.fileName}</span>. Corrige lo que haga falta, quita lo que no sirve y toca «Guardar en la biblioteca».
          </p>
          {draft.warning && <p className="rounded-card border border-gold-300/50 bg-gold-500/10 px-3 py-2 text-sm">{draft.warning}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="co-titulo" className={label}>Nombre del presupuesto</label>
              <input id="co-titulo" value={draft.meta.title} maxLength={200} onChange={(e) => setMeta({ title: e.target.value })} className={inputClass} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="co-origen" className={label}>De dónde viene</label>
              <select id="co-origen" value={draft.meta.origin} onChange={(e) => setMeta({ origin: e.target.value as Origin })} className={inputClass}>
                {Object.entries(ORIGINS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="co-tipo" className={label}>Tipo de evento</label>
              <input id="co-tipo" list="co-tipos" value={draft.meta.eventType} maxLength={120} onChange={(e) => setMeta({ eventType: e.target.value })} className={inputClass} />
              <datalist id="co-tipos">
                {EVENT_TYPES.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="co-pais" className={label}>País</label>
              <input id="co-pais" value={draft.meta.country} maxLength={80} onChange={(e) => setMeta({ country: e.target.value })} className={inputClass} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="co-moneda" className={label}>Moneda</label>
                <select id="co-moneda" value={draft.meta.currency} onChange={(e) => setMeta({ currency: e.target.value })} className={inputClass}>
                  {[...new Set([draft.meta.currency, ...CURRENCIES])].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="co-anio" className={label}>Año</label>
                <input
                  id="co-anio"
                  inputMode="numeric"
                  value={draft.meta.budgetYear ?? ""}
                  onChange={(e) => setMeta({ budgetYear: Number(e.target.value) || null })}
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="co-ajuste" className={label}>Ajuste a tu mercado (%)</label>
              <input
                id="co-ajuste"
                inputMode="decimal"
                value={draft.meta.adjustPct}
                onChange={(e) => setMeta({ adjustPct: Number(e.target.value) || 0 })}
                className={`${inputClass} max-w-40 font-mono`}
              />
              <p className="text-xs text-ink-muted">100 % si son precios de tu mercado. Si es de EE.UU. y en Perú cuesta la mitad, pon 50.</p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left font-mono text-xs uppercase tracking-wider text-ink-muted">
                  <th className="py-2 pr-2">Usar</th>
                  <th className="py-2 pr-2">Partida</th>
                  <th className="py-2 pr-2">Rubro</th>
                  <th className="py-2 pr-2">Unidad</th>
                  <th className="py-2 pr-2 text-right">Cant.</th>
                  <th className="py-2 pr-2 text-right">Días</th>
                  <th className="py-2 text-right">Precio unit. ({draft.meta.currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {draft.items.map((it, i) => (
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
                    <td className="py-1.5 pr-2 text-right font-mono">{it.quantity}</td>
                    <td className="py-1.5 pr-2 text-right font-mono">{it.days}</td>
                    <td className="py-1.5 text-right">
                      <input
                        aria-label="Precio unitario"
                        inputMode="decimal"
                        value={it.unitCost}
                        onChange={(e) => setItem(i, { unitCost: Number(e.target.value) || 0 })}
                        className="w-28 bg-transparent text-right font-mono"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={busy || !chosen.length} onClick={() => void save()} className={buttonPrimary}>
              {busy ? "Guardando…" : `Guardar en la biblioteca (${chosen.length})`}
            </button>
            <button type="button" disabled={busy} onClick={() => setDraft(null)} className={buttonGhost}>
              Descartar
            </button>
          </div>
        </section>
      )}
    </div>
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

/** «Estimar la inversión»: rango piso–techo del brief con la biblioteca. Privado: no se imprime. */
export function InvestmentEstimate({ eventId }: { eventId: string }) {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<EstimateResult | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className="print:hidden">
      <button
        type="button"
        disabled={busy}
        className={buttonSecondary}
        onClick={async () => {
          setBusy(true);
          setRes(await estimateEventInvestment(eventId));
          setBusy(false);
        }}
      >
        {busy ? "Estimando con tu biblioteca…" : res?.ok ? "Estimar de nuevo" : "Estimar la inversión"}
      </button>
      {res && !res.ok && (
        <p role="alert" className="mt-2 text-sm">
          {res.error}
        </p>
      )}
      {res?.ok && (
        <div className="mt-3">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-ink-muted">Rango de inversión</p>
          <p className="mt-1 font-mono text-2xl font-semibold">
            {formatMoney(res.floor, res.currency)} <span className="text-ink-muted">a</span> {formatMoney(res.ceiling, res.currency)}
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            Piso: precio promedio de mercado. Techo: piso + 15 % de imprevistos. {Math.round(res.libraryShare * 100)} % del monto sale de tu biblioteca
            {res.byType ? " (presupuestos de este tipo de evento)" : " (todos tus presupuestos)"}; lo demás lo estimó la IA. Sin impuestos ni fee.
          </p>
          {res.notes && <p className="mt-1 text-sm">Supuestos: {res.notes}</p>}
          <button type="button" className="mt-2 text-sm underline" onClick={() => setOpen(!open)}>
            {open ? "Ocultar partidas" : `Ver las ${res.lines.length} partidas`}
          </button>
          {open && (
            <ul className="mt-2 divide-y divide-line text-sm">
              {res.lines.map((l, i) => (
                <li key={i} className="flex items-start gap-3 py-1.5">
                  <div className="min-w-0 flex-1">
                    <p>
                      {l.concept}{" "}
                      <span className={`font-mono text-xs ${l.fromLibrary ? "text-[#8fe0b8]" : "text-gold-300"}`}>
                        {l.fromLibrary ? `biblioteca · ${l.samples} dato(s)` : "estimado IA"}
                      </span>
                    </p>
                    <p className="font-mono text-xs text-ink-muted">
                      {l.quantity} {l.unit} × {l.days} día(s) × {formatMoney(l.unitCost, res.currency)}
                    </p>
                  </div>
                  <p className="shrink-0 font-mono">{formatMoney(l.subtotal, res.currency)}</p>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-ink-muted">Tipo de cambio: {res.rateSource}. Este rango es privado: no se imprime ni lo ve el cliente.</p>
        </div>
      )}
    </div>
  );
}
