"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createDocumentAction } from "@/app/actions/documentos";
import { ITEM_STATES, missingFields, renderClauses, type MasterField, type MasterItem, type MasterSigner, type MasterTemplate } from "@mando/core/master-docs";
import { Card, SectionTitle, buttonGhost, buttonPrimary, inputClass } from "@/components/operacion/ui";
import { SignaturePad } from "./signature-pad";

type FormTemplate = Pick<MasterTemplate, "key" | "title" | "prefix" | "fields" | "clauses" | "signers" | "items" | "expires">;

const EMPTY_ITEM: MasterItem = { cantidad: "1", descripcion: "", serie: "", estado: "Bueno" };

/** El nombre que corresponde a cada firmante, según lo llenado. */
function signerName(s: MasterSigner, values: Record<string, string>) {
  return values[`${s.role}_nombre`] ?? "";
}

function Field({ f, value, onChange }: { f: MasterField; value: string; onChange: (v: string) => void }) {
  const label = (
    <span>
      {f.label}
      {f.required && <span className="text-gold-300"> *</span>}
    </span>
  );
  if (f.type === "textarea")
    return (
      <label className="grid gap-1 text-sm sm:col-span-2">
        {label}
        <textarea className={`${inputClass} min-h-24 py-2`} value={value} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />
      </label>
    );
  if (f.type === "select")
    return (
      <label className={`grid gap-1 text-sm ${f.half ? "" : "sm:col-span-2"}`}>
        {label}
        <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Elige…</option>
          {f.options?.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
    );
  return (
    <label className={`grid gap-1 text-sm ${f.half ? "" : "sm:col-span-2"}`}>
      {label}
      <input
        className={inputClass}
        type={f.type === "date" ? "date" : "text"}
        inputMode={f.type === "doc" ? "text" : undefined}
        autoCapitalize={f.type === "doc" ? "characters" : undefined}
        value={value}
        placeholder={f.placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/** Formulario de un molde (decisión 146): campos, ítems, vista previa y firmas con el dedo. */
export function DocForm({ eventId, eventName, template: t, initial }: { eventId: string; eventName: string; template: FormTemplate; initial: Record<string, string> }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(t.fields.map((f) => [f.key, initial[f.key] ?? ""])));
  const [items, setItems] = useState<MasterItem[]>(t.items ? [{ ...EMPTY_ITEM }] : []);
  const [sigs, setSigs] = useState<Record<string, string | null>>({});
  const [sigNames, setSigNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (key: string, v: string) => setValues((prev) => ({ ...prev, [key]: v }));
  const preview = useMemo(() => renderClauses(t.clauses, values, { evento: eventName, numero: `${t.prefix}-…`, fecha: "hoy (hora del servidor)" }), [t, values, eventName]);
  const missing = missingFields(t as MasterTemplate, values);

  async function submit() {
    if (missing.length) return setError(`Falta llenar: ${missing.join(", ")}.`);
    setBusy(true);
    setError(null);
    const signatures: Record<string, { name: string; image: string }> = {};
    for (const s of t.signers) {
      const img = sigs[s.role];
      if (img) signatures[s.role] = { name: (sigNames[s.role] ?? signerName(s, values)).trim() || s.label, image: img };
    }
    const r = await createDocumentAction({ eventId, templateKey: t.key, values, items, signatures });
    if (!r.ok || !r.id) {
      setBusy(false);
      return setError(r.error ?? "No se pudo generar.");
    }
    router.push(`/documento/${r.id}`);
  }

  return (
    <div className="mt-2">
      <SectionTitle>Datos</SectionTitle>
      <Card>
        <div className="grid gap-3 sm:grid-cols-2">
          {t.fields.map((f) => (
            <Field key={f.key} f={f} value={values[f.key] ?? ""} onChange={(v) => set(f.key, v)} />
          ))}
        </div>
      </Card>

      {t.items && (
        <>
          <SectionTitle>Detalle de lo que se entrega o recibe</SectionTitle>
          <div className="grid gap-2">
            {items.map((it, i) => (
              <Card key={i} className="grid grid-cols-[4.5rem_1fr] gap-2 sm:grid-cols-[4.5rem_1fr_9rem_8rem_auto]">
                <input aria-label="Cantidad" className={inputClass} inputMode="decimal" value={it.cantidad} onChange={(e) => setItems((p) => p.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)))} />
                <input aria-label="Descripción" className={inputClass} placeholder="Ej.: Par LED 18x10W con cable" value={it.descripcion} onChange={(e) => setItems((p) => p.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)))} />
                <input aria-label="Serie o código" className={`${inputClass} col-span-2 sm:col-span-1`} placeholder="Serie o código" value={it.serie} onChange={(e) => setItems((p) => p.map((x, j) => (j === i ? { ...x, serie: e.target.value } : x)))} />
                <select aria-label="Estado" className={inputClass} value={it.estado} onChange={(e) => setItems((p) => p.map((x, j) => (j === i ? { ...x, estado: e.target.value } : x)))}>
                  {ITEM_STATES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <button type="button" className="text-sm text-ink-muted underline underline-offset-4" onClick={() => setItems((p) => (p.length > 1 ? p.filter((_, j) => j !== i) : [{ ...EMPTY_ITEM }]))}>
                  Quitar
                </button>
              </Card>
            ))}
          </div>
          <button type="button" className={`${buttonGhost} mt-2`} onClick={() => setItems((p) => [...p, { ...EMPTY_ITEM }])}>
            ＋ Agregar ítem
          </button>
        </>
      )}

      <SectionTitle>Así queda el texto</SectionTitle>
      <Card className="whitespace-pre-line text-sm leading-relaxed">{preview}</Card>

      <SectionTitle>Firmas</SectionTitle>
      <p className="mb-2 text-sm text-ink-muted">Firma ahora con el dedo o deja el espacio vacío y firma después desde el documento. Una firma no se cambia.</p>
      <div className="grid gap-3">
        {t.signers.map((s) => (
          <Card key={s.role} className="bg-surface-100">
            <label className="mb-2 grid gap-1 text-sm">
              <span>Nombre de quien firma como «{s.label}»</span>
              <input className={inputClass} value={sigNames[s.role] ?? signerName(s, values)} onChange={(e) => setSigNames((p) => ({ ...p, [s.role]: e.target.value }))} />
            </label>
            <SignaturePad label={s.label} onChange={(png) => setSigs((p) => ({ ...p, [s.role]: png }))} />
          </Card>
        ))}
      </div>

      {error && (
        <p role="alert" className="mt-4 text-sm text-critical">
          {error}
        </p>
      )}
      <button type="button" className={`${buttonPrimary} boton-vivo mt-4 w-full`} disabled={busy} onClick={submit}>
        {busy ? "Generando…" : "Generar documento con número"}
      </button>
      <p className="mt-2 text-center text-xs text-ink-muted">
        MANDO le pone el número ({t.prefix}-0000), la fecha y hora del servidor y una huella que prueba que no se tocó.
      </p>
    </div>
  );
}
