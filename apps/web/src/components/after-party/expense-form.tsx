"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DOC_TYPE_LABEL, SPLIT_LABEL, igvIncluded, previewShares, soles, type DocType, type SplitMethod } from "@mando/core/after-party";
import { addExpenseAction, editExpenseAction, type ExpenseInput } from "@/app/actions/after-party";
import { buttonGhost, buttonPrimary, inputClass } from "@/components/operacion/ui";
import { Avatar, uploadApFile } from "./ui";

type Member = { id: string; kind: string; name: string; profile: string | null; active: boolean };

export type ExpenseFormProps = {
  eventId: string;
  role: "registra" | "aprueba" | "paga";
  me: string | null;
  members: Member[];
  categories: string[];
  methods: string[];
  igvRate: number;
  noReceiptMax: number;
  providers: { id: string; name: string }[];
  requests: { id: string; body: string }[];
  /** Para editar un gasto que aún no se aprueba. */
  edit?: { id: string; initial: ExpenseInput & { receipt_path: string | null } };
};

const DOCS: DocType[] = ["factura", "boleta", "recibo_honorarios", "ticket", "sin_comprobante"];
const MEMORY_KEY = "mando-ap-ultimo";

function chip(on: boolean) {
  return `min-h-11 whitespace-nowrap border px-3 text-sm font-semibold ${on ? "border-gold-500 bg-gold-500 text-black" : "border-line text-ink"}`;
}

/** Registrar un gasto en menos de 30 segundos: foto, monto, categoría, quién pagó y reparto. */
export function ExpenseForm(props: ExpenseFormProps) {
  const { eventId, role, me, members, categories, methods, igvRate, noReceiptMax, providers, requests, edit } = props;
  const router = useRouter();
  const active = members.filter((m) => m.active);
  const empresa = active.find((m) => m.kind === "empresa")?.id ?? null;
  const cliente = active.find((m) => m.kind === "cliente")?.id ?? null;
  const init = edit?.initial;
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [amount, setAmount] = useState(init ? String(init.amount) : "");
  const [currency, setCurrency] = useState<"PEN" | "USD">(init?.currency ?? "PEN");
  const [fx, setFx] = useState(init?.fx_rate ? String(init.fx_rate) : "");
  const [doc, setDoc] = useState<DocType>((init?.doc_type as DocType) ?? "boleta");
  const [docNumber, setDocNumber] = useState(init?.doc_number ?? "");
  const [ruc, setRuc] = useState(init?.ruc ?? "");
  const [category, setCategory] = useState(init?.category ?? "");
  const [method, setMethod] = useState(init?.payment_method ?? "");
  const [paidBy, setPaidBy] = useState(init?.paid_by ?? me ?? empresa ?? "");
  const [provider, setProvider] = useState(init?.provider_id ?? "");
  const [providerName, setProviderName] = useState(init?.provider_name ?? "");
  const [comment, setComment] = useState(init?.comment ?? "");
  const [declaration, setDeclaration] = useState(Boolean(init?.declaration));
  const [split, setSplit] = useState<SplitMethod>(init?.split_method ?? "igual");
  const [values, setValues] = useState<Record<string, string>>(() =>
    init ? Object.fromEntries(init.shares.map((s) => [s.member, String(s.value)])) : empresa ? { [empresa]: "1" } : {},
  );
  const [request, setRequest] = useState(init?.client_request_id ?? "");
  const [reason, setReason] = useState("");
  const [more, setMore] = useState(Boolean(init));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // MANDO recuerda tu último medio de pago y categoría (en este teléfono).
  useEffect(() => {
    if (init) return;
    const t = setTimeout(() => {
      try {
        const last = JSON.parse(localStorage.getItem(MEMORY_KEY) ?? "{}") as { method?: string; category?: string };
        if (last.method && methods.includes(last.method)) setMethod((m) => m || last.method!);
        if (last.category && categories.includes(last.category)) setCategory((c) => c || last.category!);
      } catch {
        /* sin memoria, sin problema */
      }
    }, 0);
    return () => clearTimeout(t);
  }, [init, methods, categories]);

  function pickFile(f: File | null) {
    setFile(f);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return f ? URL.createObjectURL(f) : null;
    });
  }

  const total = Math.round((Number(amount.replace(/,/g, "")) || 0) * (currency === "USD" ? Number(fx) || 0 : 1) * 100) / 100;
  const shareList = Object.entries(values).map(([member, v]) => ({ member, value: Number(v) || 0 }));
  const sharePreview = previewShares(total, split, shareList, empresa);
  const clienteShare = sharePreview.ok ? (sharePreview.shares.find((s) => s.member === cliente)?.amount ?? 0) : 0;
  const payers = active.filter((m) => m.kind !== "cliente" && (role === "aprueba" || m.id === me || m.kind === "empresa"));

  function toggle(memberId: string) {
    setValues((v) => {
      const next = { ...v };
      if (next[memberId] !== undefined) delete next[memberId];
      else next[memberId] = split === "igual" ? "1" : "";
      return next;
    });
  }

  async function save() {
    setError(null);
    try {
      if (!edit && doc !== "sin_comprobante" && !file) throw new Error("Toma la foto del comprobante.");
      if (edit && !reason.trim()) throw new Error("Escribe por qué cambias el gasto.");
      if (!sharePreview.ok) throw new Error(sharePreview.error);
      let receiptPath = init?.receipt_path ?? null;
      let receiptSha: string | null = null;
      if (file) {
        setBusy("Subiendo el comprobante…");
        const up = await uploadApFile(eventId, file);
        receiptPath = up.path;
        receiptSha = up.sha;
      }
      setBusy("Guardando…");
      const input: ExpenseInput = {
        amount: Number(amount.replace(/,/g, "")),
        currency,
        fx_rate: currency === "USD" ? Number(fx) : null,
        category,
        payment_method: method,
        doc_type: doc,
        doc_number: docNumber || null,
        ruc: ruc || null,
        declaration: doc === "sin_comprobante" ? declaration : false,
        provider_id: provider || null,
        provider_name: provider ? null : providerName || null,
        paid_by: paidBy || null,
        receipt_path: doc === "sin_comprobante" ? null : receiptPath,
        receipt_sha256: receiptSha,
        comment: comment || null,
        split_method: split,
        shares: shareList.filter((s) => s.value > 0),
        client_request_id: clienteShare > 0 ? request || null : null,
      };
      const result = edit ? await editExpenseAction(edit.id, input, reason) : await addExpenseAction(eventId, input);
      if (!result.ok) throw new Error(result.error ?? "No se pudo guardar.");
      try {
        localStorage.setItem(MEMORY_KEY, JSON.stringify({ method, category }));
      } catch {
        /* nada */
      }
      router.push(edit ? `/eventos/${eventId}/after-party/libro/${edit.id}` : `/eventos/${eventId}/after-party/libro${result.id ? `/${result.id}` : ""}`);
    } catch (e) {
      const m = e instanceof Error ? e.message : "Algo falló.";
      setError(/failed to fetch|network/i.test(m) ? "Sin señal: intenta de nuevo cuando vuelva la conexión." : m);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-4 space-y-4">
      {/* 1 · Foto del comprobante */}
      {doc !== "sin_comprobante" && (
        <div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,application/pdf"
            capture="environment"
            className="sr-only"
            aria-label="Foto del comprobante"
            onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="grid min-h-32 w-full place-items-center border-2 border-dashed border-gold-500 p-3 text-center font-display text-lg font-bold text-gold-300"
          >
            {preview && file?.type.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="Comprobante" className="max-h-48 w-auto object-contain" />
            ) : file ? (
              <span>{file.name} ✓</span>
            ) : edit?.initial.receipt_path ? (
              <span>Comprobante guardado ✓ · toca para cambiarlo</span>
            ) : (
              <span>
                FOTO DEL COMPROBANTE
                <span className="mt-1 block font-sans text-sm font-normal text-ink-muted">Se guarda con hora del servidor y huella</span>
              </span>
            )}
          </button>
        </div>
      )}

      {/* 2 · Monto */}
      <div className="rounded-card bg-surface-100 p-4">
        <label htmlFor="ap-monto" className="text-sm text-ink-muted">
          Monto {doc === "factura" ? "(con IGV)" : ""}
        </label>
        <div className="mt-1 flex items-center gap-2">
          <span className="font-mono text-2xl text-ink-muted">{currency === "PEN" ? "S/" : "US$"}</span>
          <input
            id="ap-monto"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.,]/g, ""))}
            placeholder="0.00"
            className="min-w-0 flex-1 bg-transparent font-mono text-4xl font-semibold text-ink outline-none"
          />
          <select aria-label="Moneda" value={currency} onChange={(e) => setCurrency(e.target.value as "PEN" | "USD")} className={`${inputClass} w-24`}>
            <option value="PEN">PEN</option>
            <option value="USD">USD</option>
          </select>
        </div>
        {currency === "USD" && (
          <label className="mt-2 block text-sm">
            Tipo de cambio del día
            <input inputMode="decimal" value={fx} onChange={(e) => setFx(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="3.75" className={`${inputClass} mt-1`} />
          </label>
        )}
        {total > 0 && (
          <p className="mt-2 text-sm text-ink-muted">
            {currency === "USD" ? `${soles(total)} · ` : ""}
            {doc === "factura" ? `IGV ${soles(igvIncluded(total, igvRate))}` : DOC_TYPE_LABEL[doc]}
          </p>
        )}
      </div>

      {/* 3 · Comprobante */}
      <fieldset>
        <legend className="mb-1.5 text-sm text-ink-muted">Comprobante</legend>
        <div className="flex flex-wrap gap-2">
          {DOCS.map((d) => (
            <button key={d} type="button" aria-pressed={doc === d} onClick={() => setDoc(d)} className={chip(doc === d)}>
              {DOC_TYPE_LABEL[d]}
            </button>
          ))}
        </div>
        {doc === "sin_comprobante" && (
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input type="checkbox" checked={declaration} onChange={(e) => setDeclaration(e.target.checked)} className="mt-1 size-5" />
            <span>Declaro que hice este gasto y no hubo comprobante. Hasta {soles(noReceiptMax)}; explícalo en el comentario.</span>
          </label>
        )}
      </fieldset>

      {/* 4 · Categoría */}
      <fieldset>
        <legend className="mb-1.5 text-sm text-ink-muted">Categoría</legend>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={chip(category === c)}>
              {c}
            </button>
          ))}
        </div>
      </fieldset>

      {/* 5 · Quién pagó y cómo */}
      <div className="grid gap-3 rounded-card bg-surface-100 p-4">
        <label className="text-sm">
          Pagó
          <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)} className={`${inputClass} mt-1`}>
            {payers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id === me ? `Yo (${m.name})` : m.name}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend className="mb-1.5 text-sm">Medio de pago</legend>
          <div className="flex flex-wrap gap-2">
            {methods.map((m) => (
              <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} className={chip(method === m)}>
                {m}
              </button>
            ))}
          </div>
        </fieldset>
        <label className="text-sm">
          Proveedor
          <select value={provider} onChange={(e) => setProvider(e.target.value)} className={`${inputClass} mt-1`}>
            <option value="">Otro (escribir)</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {!provider && <input aria-label="Nombre del proveedor" value={providerName} onChange={(e) => setProviderName(e.target.value)} placeholder="Taxi Seguro SAC" maxLength={120} className={inputClass} />}
      </div>

      {/* 6 · Reparto */}
      <div className="rounded-card bg-surface-100 p-4">
        <p className="text-sm text-ink-muted">¿Entre quiénes se reparte?</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {(Object.keys(SPLIT_LABEL) as SplitMethod[]).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={split === s}
              onClick={() => {
                setSplit(s);
                setValues((v) => Object.fromEntries(Object.keys(v).map((k) => [k, s === "igual" ? "1" : ""])));
              }}
              className={chip(split === s)}
            >
              {SPLIT_LABEL[s]}
            </button>
          ))}
        </div>
        <ul className="mt-3 grid gap-2">
          {active.map((m, i) => {
            const on = values[m.id] !== undefined;
            const part = sharePreview.ok ? sharePreview.shares.find((s) => s.member === m.id)?.amount : undefined;
            return (
              <li key={m.id} className="flex items-center gap-2">
                <button type="button" aria-pressed={on} onClick={() => toggle(m.id)} className={`flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left ${on ? "" : "opacity-50"}`}>
                  <Avatar name={m.name} kind={m.kind} seed={i} />
                  <span className="truncate">
                    {m.name}
                    {m.kind === "cliente" && <span className="ml-1 text-xs text-ice-300">reembolsable</span>}
                  </span>
                </button>
                {on && split !== "igual" && (
                  <input
                    aria-label={`${split === "porcentaje" ? "Porcentaje" : "Monto"} de ${m.name}`}
                    inputMode="decimal"
                    value={values[m.id]}
                    onChange={(e) => setValues((v) => ({ ...v, [m.id]: e.target.value.replace(/[^0-9.]/g, "") }))}
                    placeholder={split === "porcentaje" ? "%" : "S/"}
                    className={`${inputClass} w-20 text-right`}
                  />
                )}
                <span className="w-28 text-right font-mono text-sm">{on && part !== undefined ? soles(part) : ""}</span>
              </li>
            );
          })}
        </ul>
        <p className={`mt-2 text-sm ${sharePreview.ok ? "text-ok" : "text-ink-muted"}`}>{sharePreview.ok ? "✓ Cuadra" : sharePreview.error}</p>
        {clienteShare > 0 && (
          <div className="mt-3 border-t border-line pt-3">
            <label className="text-sm">
              ¿Por qué lo paga el cliente? (va en su informe)
              <select value={request} onChange={(e) => setRequest(e.target.value)} className={`${inputClass} mt-1`}>
                <option value="">Lo explico en el comentario</option>
                {requests.map((r) => (
                  <option key={r.id} value={r.id}>
                    Cliente pide: {r.body.slice(0, 60)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>

      {/* 7 · Comentario y más datos */}
      <label className="block text-sm">
        Comentario
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={500} placeholder="Van de regreso con equipos de luces" className={`${inputClass} mt-1 py-2`} />
      </label>
      {!more ? (
        <button type="button" onClick={() => setMore(true)} className="text-sm text-ice-300 underline underline-offset-4">
          + Número de comprobante y RUC
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">
            Número
            <input value={docNumber} onChange={(e) => setDocNumber(e.target.value)} placeholder="F001-2231" maxLength={40} className={`${inputClass} mt-1`} />
          </label>
          <label className="text-sm">
            RUC
            <input inputMode="numeric" value={ruc} onChange={(e) => setRuc(e.target.value.replace(/\D/g, "").slice(0, 11))} placeholder="20512345678" className={`${inputClass} mt-1`} />
          </label>
        </div>
      )}

      {edit && (
        <label className="block text-sm">
          ¿Por qué lo cambias? (queda en el historial)
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className={`${inputClass} mt-1`} />
        </label>
      )}

      {error && (
        <p role="alert" className="rounded-2xl bg-[#3a1620] px-3 py-2 text-sm text-[#ffd3c9]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2 pb-4">
        <button type="button" onClick={save} disabled={busy !== null} className={`${buttonPrimary} flex-1`}>
          {busy ?? (edit ? "Guardar cambio" : "GUARDAR")}
        </button>
        <button type="button" onClick={() => router.back()} className={buttonGhost}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
