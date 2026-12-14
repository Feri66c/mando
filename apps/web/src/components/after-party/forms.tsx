"use client";

import { useActionState, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AP_ROLE_HINT, AP_ROLE_LABEL, DELIVERED_LABEL, REHIRE_LABEL, RETRO_QUESTIONS, type ApRole } from "@mando/core/after-party";
import {
  addMemberAction,
  answerRetroAction,
  confirmPaymentAction,
  openAfterPartyAction,
  rateProviderAction,
  recordPaymentAction,
  reviewExpenseAction,
  saveApSettingsAction,
  sendReportAction,
  setBudgetCategoryAction,
  setCommitmentAction,
  setMemberAction,
  voidExpenseAction,
  voidPaymentAction,
} from "@/app/actions/after-party";
import { buttonGhost, buttonPrimary, buttonSecondary, inputClass } from "@/components/operacion/ui";
import { CopyButton, Feedback, INITIAL, uploadApFile } from "./ui";

// --------------------------------------------------------------------------- Gastos

export function ReviewExpense({ expenseId }: { expenseId: string }) {
  const [state, action, pending] = useActionState(reviewExpenseAction, INITIAL);
  const [observing, setObserving] = useState(false);
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="expense_id" value={expenseId} />
      {observing && (
        <label className="mb-2 block text-sm">
          ¿Qué hay que corregir?
          <input name="note" required maxLength={300} className={`${inputClass} mt-1`} />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {!observing && (
          <button type="submit" name="decision" value="aprobar" disabled={pending} className={buttonPrimary}>
            {pending ? "Guardando…" : "Aprobar"}
          </button>
        )}
        {observing ? (
          <>
            <button type="submit" name="decision" value="observar" disabled={pending} className={buttonSecondary}>
              Enviar observación
            </button>
            <button type="button" onClick={() => setObserving(false)} className={buttonGhost}>
              Cancelar
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setObserving(true)} className={buttonGhost}>
            Observar
          </button>
        )}
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function VoidExpense({ expenseId }: { expenseId: string }) {
  const [state, action, pending] = useActionState(voidExpenseAction, INITIAL);
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${buttonGhost} text-critical`}>
        Anular…
      </button>
    );
  return (
    <form action={action} className="mt-2 w-full">
      <input type="hidden" name="expense_id" value={expenseId} />
      <label className="block text-sm">
        Motivo de la anulación (nadie borra: queda tachado con este motivo)
        <input name="reason" required minLength={5} maxLength={300} className={`${inputClass} mt-1`} />
      </label>
      <div className="mt-2 flex gap-2">
        <button type="submit" disabled={pending} className={buttonSecondary}>
          {pending ? "Anulando…" : "Anular gasto"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={buttonGhost}>
          Cancelar
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

// --------------------------------------------------------------------------- Pagos

type Member = { id: string; name: string; kind: string };

/** «Marcar pagado + constancia» de una sugerencia (o un pago libre / adelanto). */
export function PaymentForm({
  eventId,
  kind,
  from,
  to,
  amount,
  members,
  methods,
  fixed,
}: {
  eventId: string;
  kind: "pago" | "adelanto";
  from?: string;
  to?: string;
  amount?: number;
  members: Member[];
  methods: string[];
  fixed?: boolean;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(from ?? "");
  const [t, setT] = useState(to ?? "");
  const [value, setValue] = useState(amount ? amount.toFixed(2) : "");
  const [method, setMethod] = useState(methods[0] ?? "");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const label = kind === "adelanto" ? "+ Registrar adelanto «por rendir»" : fixed ? "Marcar pagado + constancia" : "+ Registrar otro pago";
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={fixed ? `${buttonPrimary} mt-2 w-full` : buttonGhost}>
        {label}
      </button>
    );
  const cash = method.toLowerCase() === "efectivo";
  async function save() {
    setMsg(null);
    try {
      let proofPath: string | null = null;
      let proofSha: string | null = null;
      if (file) {
        setBusy("Subiendo la constancia…");
        const up = await uploadApFile(eventId, file);
        proofPath = up.path;
        proofSha = up.sha;
      }
      setBusy("Guardando…");
      const r = await recordPaymentAction({ eventId, kind, from: f, to: t, amount: Number(value.replace(/,/g, "")), method, proofPath, proofSha, note: note || null });
      if (!r.ok) throw new Error(r.error ?? "No se pudo guardar.");
      setMsg({ ok: true, text: r.message ?? "Guardado." });
      setOpen(false);
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Algo falló." });
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="mt-3 grid gap-2 border-t border-line pt-3">
      {!fixed && (
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">
            Paga
            <select value={f} onChange={(e) => setF(e.target.value)} className={`${inputClass} mt-1`}>
              <option value="">Elegir…</option>
              {members
                .filter((m) => (kind === "adelanto" ? m.kind === "empresa" : true))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="text-sm">
            Recibe
            <select value={t} onChange={(e) => setT(e.target.value)} className={`${inputClass} mt-1`}>
              <option value="">Elegir…</option>
              {members
                .filter((m) => (kind === "adelanto" ? m.kind === "persona" : true))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
      )}
      <label className="text-sm">
        Monto (S/)
        <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^0-9.,]/g, ""))} className={`${inputClass} mt-1 font-mono`} />
      </label>
      <div className="flex flex-wrap gap-2">
        {methods.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={method === m}
            onClick={() => setMethod(m)}
            className={`min-h-11 border px-3 text-sm font-semibold ${method === m ? "border-gold-500 bg-gold-500 text-black" : "border-line"}`}
          >
            {m}
          </button>
        ))}
      </div>
      <input ref={fileRef} type="file" accept="image/*,application/pdf" capture="environment" className="sr-only" aria-label="Constancia" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <button type="button" onClick={() => fileRef.current?.click()} className={`${buttonGhost} justify-start`}>
        {file ? `Constancia: ${file.name} ✓` : cash ? "Foto opcional (en efectivo basta la nota)" : "Foto de la constancia (Yape, transferencia…)"}
      </button>
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={cash ? "Quién recibió el efectivo" : "Nota (opcional)"} className={inputClass} />
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={busy !== null} className={buttonPrimary}>
          {busy ?? "Guardar"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={buttonGhost}>
          Cancelar
        </button>
      </div>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-ok" : "rounded-2xl bg-[#3a1620] px-3 py-2 text-sm text-[#ffd3c9]"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

export function ConfirmPayment({ paymentId }: { paymentId: string }) {
  const [state, action, pending] = useActionState(confirmPaymentAction, INITIAL);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="payment_id" value={paymentId} />
      <button type="submit" disabled={pending} className={buttonSecondary}>
        {pending ? "…" : "Lo recibí"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function VoidPayment({ paymentId }: { paymentId: string }) {
  const [state, action, pending] = useActionState(voidPaymentAction, INITIAL);
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-sm text-ink-muted underline underline-offset-4">
        Anular
      </button>
    );
  return (
    <form action={action} className="mt-2 grid gap-2">
      <input type="hidden" name="payment_id" value={paymentId} />
      <input name="reason" required minLength={5} placeholder="Motivo" className={inputClass} />
      <button type="submit" disabled={pending} className={buttonSecondary}>
        Anular pago
      </button>
      <Feedback state={state} />
    </form>
  );
}

// --------------------------------------------------------------------------- Equipo

export function OpenAfterParty({ eventId }: { eventId: string }) {
  const [state, action, pending] = useActionState(openAfterPartyAction, INITIAL);
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="event_id" value={eventId} />
      <button type="submit" disabled={pending} className={buttonPrimary}>
        {pending ? "Abriendo…" : "Abrir el After Party"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function AddMember({ eventId, people }: { eventId: string; people: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(addMemberAction, INITIAL);
  const [mode, setMode] = useState<"cuenta" | "freelance">("cuenta");
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="event_id" value={eventId} />
      <div className="flex gap-2">
        <button type="button" aria-pressed={mode === "cuenta"} onClick={() => setMode("cuenta")} className={`min-h-11 flex-1 border px-3 text-sm font-semibold ${mode === "cuenta" ? "border-gold-500 bg-gold-500 text-black" : "border-line"}`}>
          De mi empresa
        </button>
        <button type="button" aria-pressed={mode === "freelance"} onClick={() => setMode("freelance")} className={`min-h-11 flex-1 border px-3 text-sm font-semibold ${mode === "freelance" ? "border-gold-500 bg-gold-500 text-black" : "border-line"}`}>
          Freelance sin cuenta
        </button>
      </div>
      {mode === "cuenta" ? (
        <>
          <select name="profile_id" required className={inputClass} defaultValue="">
            <option value="" disabled>
              Elige a la persona…
            </option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select name="role" className={inputClass} defaultValue="registra">
            {(Object.keys(AP_ROLE_LABEL) as ApRole[]).map((r) => (
              <option key={r} value={r}>
                {AP_ROLE_LABEL[r]}: {AP_ROLE_HINT[r]}
              </option>
            ))}
          </select>
        </>
      ) : (
        <>
          <input name="name" required maxLength={80} placeholder="Nombre" className={inputClass} />
          <input name="phone" inputMode="tel" maxLength={30} placeholder="Celular (para WhatsApp)" className={inputClass} />
          <p className="text-xs text-ink-muted">Recibe un enlace privado que solo muestra su saldo. Sus gastos los registra quien aprueba.</p>
        </>
      )}
      <button type="submit" disabled={pending} className={buttonPrimary}>
        {pending ? "Invitando…" : "Invitar al After Party"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function MemberRole({ memberId, role, active }: { memberId: string; role: ApRole; active: boolean }) {
  const [state, action, pending] = useActionState(setMemberAction, INITIAL);
  return (
    <form action={action} className="mt-2 flex flex-wrap items-center gap-2">
      <input type="hidden" name="member_id" value={memberId} />
      <select name="role" defaultValue={role} aria-label="Papel" className={`${inputClass} w-auto`}>
        {(Object.keys(AP_ROLE_LABEL) as ApRole[]).map((r) => (
          <option key={r} value={r}>
            {AP_ROLE_LABEL[r]}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pending} className={buttonSecondary}>
        Guardar
      </button>
      <button type="submit" name="active" value={active ? "no" : "si"} disabled={pending} className={buttonGhost}>
        {active ? "Sacar" : "Volver a sumar"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function FreelanceLink({ url, phone, name }: { url: string; phone: string | null; name: string }) {
  const wa = `https://wa.me/${(phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(`Hola ${name}, aquí ves tu saldo del evento en MANDO: ${url}`)}`;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <CopyButton text={url} label="Copiar enlace" className={buttonGhost} />
      {phone && (
        <a href={wa} target="_blank" rel="noreferrer" className={buttonSecondary}>
          Enviar por WhatsApp
        </a>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- Proveedores

export function CommitmentForm({
  eventId,
  providerId,
  promised,
  agreed,
  delivered,
  note,
}: {
  eventId: string;
  providerId: string;
  promised: string | null;
  agreed: number | null;
  delivered: string;
  note: string | null;
}) {
  const [state, action, pending] = useActionState(setCommitmentAction, INITIAL);
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-2 text-sm text-ice-300 underline underline-offset-4">
        Anotar prometido, monto acordado y entrega
      </button>
    );
  return (
    <form action={action} className="mt-2 grid gap-2">
      <input type="hidden" name="event_id" value={eventId} />
      <input type="hidden" name="provider_id" value={providerId} />
      <input name="promised" defaultValue={promised ?? ""} maxLength={500} placeholder="Qué prometió (p. ej. 12 luces móviles)" className={inputClass} />
      <input name="agreed" inputMode="decimal" defaultValue={agreed ?? ""} placeholder="Monto acordado (S/)" className={inputClass} />
      <select name="delivered" defaultValue={delivered} className={inputClass}>
        {Object.entries(DELIVERED_LABEL).map(([k, v]) => (
          <option key={k} value={k}>
            Entregó: {v}
          </option>
        ))}
      </select>
      <input name="note" defaultValue={note ?? ""} maxLength={300} placeholder="Nota interna" className={inputClass} />
      <button type="submit" disabled={pending} className={buttonSecondary}>
        Guardar
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function RateProvider({ eventId, providerId, stars, rehire }: { eventId: string; providerId: string; stars: number | null; rehire: string | null }) {
  const [state, action, pending] = useActionState(rateProviderAction, INITIAL);
  const [value, setValue] = useState(stars ?? 0);
  const [again, setAgain] = useState(rehire ?? "si");
  return (
    <form action={action} className="mt-2">
      <input type="hidden" name="event_id" value={eventId} />
      <input type="hidden" name="provider_id" value={providerId} />
      <input type="hidden" name="stars" value={value} />
      <input type="hidden" name="rehire" value={again} />
      <div className="flex items-center gap-1" role="radiogroup" aria-label="Estrellas">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} estrellas`} onClick={() => setValue(n)} className={`size-11 text-2xl ${n <= value ? "text-gold-300" : "text-line"}`}>
            ★
          </button>
        ))}
      </div>
      <p className="mt-1 text-sm text-ink-muted">¿Lo vuelves a contratar?</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {Object.entries(REHIRE_LABEL).map(([k, v]) => (
          <button key={k} type="button" aria-pressed={again === k} onClick={() => setAgain(k)} className={`min-h-11 border px-3 text-sm font-semibold ${again === k ? "border-gold-500 bg-gold-500 text-black" : "border-line"}`}>
            {v}
          </button>
        ))}
      </div>
      <input name="comment" maxLength={300} placeholder="Comentario para el próximo evento" className={`${inputClass} mt-2`} />
      <button type="submit" disabled={pending || value === 0} className={`${buttonSecondary} mt-2`}>
        Guardar calificación
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function BudgetCategory({ lineId, categories }: { lineId: string; categories: string[] }) {
  const [state, action, pending] = useActionState(setBudgetCategoryAction, INITIAL);
  return (
    <form action={action} className="mt-1 flex gap-2">
      <input type="hidden" name="line_id" value={lineId} />
      <select name="category" required defaultValue="" aria-label="Rubro" className={inputClass}>
        <option value="" disabled>
          Asignar rubro…
        </option>
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pending} className={buttonSecondary}>
        OK
      </button>
      <Feedback state={state} />
    </form>
  );
}

// --------------------------------------------------------------------------- Retro

export function RetroQuestion({
  eventId,
  question,
  answer,
  linked,
  options,
}: {
  eventId: string;
  question: 1 | 2 | 3;
  answer: string;
  linked: string[];
  options: { value: string; label: string }[];
}) {
  const [state, action, pending] = useActionState(answerRetroAction, INITIAL);
  const color = question === 1 ? "text-ok" : question === 2 ? "text-critical" : "text-gold-300";
  return (
    <form action={action} className="rounded-card bg-surface-100 p-4">
      <input type="hidden" name="event_id" value={eventId} />
      <input type="hidden" name="question" value={question} />
      <label className={`block font-display text-lg font-bold ${color}`}>
        {question}. {RETRO_QUESTIONS[question - 1]}
        <textarea name="answer" defaultValue={answer} required rows={3} maxLength={800} className={`${inputClass} mt-2 py-2 font-sans text-base font-normal text-ink`} />
      </label>
      {options.length > 0 && (
        <fieldset className="mt-2">
          <legend className="text-sm text-ink-muted">Enlázalo a un momento crítico o alerta de la bitácora</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {options.map((o) => (
              <label key={o.value} className="inline-flex min-h-11 items-center gap-2 border border-line px-3 text-sm has-[:checked]:border-ice-300 has-[:checked]:text-ice-300">
                <input type="checkbox" name="link" value={o.value} defaultChecked={linked.includes(o.value)} className="size-4" />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <button type="submit" disabled={pending} className={`${buttonSecondary} mt-3`}>
        {pending ? "Guardando…" : "Guardar"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

// --------------------------------------------------------------------------- Informe y configuración

export function SendReport({ eventId, ready }: { eventId: string; ready: boolean }) {
  const [state, action, pending] = useActionState(sendReportAction, INITIAL);
  return (
    <form action={action} className="no-imprimir mt-4 grid gap-2">
      <input type="hidden" name="event_id" value={eventId} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" value="si" className="mt-1 size-5" disabled={!ready} />
        <span>Revisé el informe. Al enviarlo llega a su vitrina «Mando Cliente», el After Party se cierra y queda como archivo sin cambios.</span>
      </label>
      <button type="submit" disabled={pending || !ready} className={buttonPrimary}>
        {pending ? "Enviando…" : "ENVIAR Y CERRAR AFTER PARTY"}
      </button>
      {!ready && <p className="text-sm text-ink-muted">Se activa cuando todo el semáforo está en verde.</p>}
      <Feedback state={state} />
    </form>
  );
}

export function SettingsForm({
  orgId,
  enabled,
  mode,
  currency,
  igvRate,
  autoApprove,
  noReceiptMax,
  closeHours,
  categories,
  methods,
}: {
  orgId: string;
  enabled: boolean;
  /** Sin valor: la pieza 50 no está instalada y no hay modo que elegir. */
  mode?: "fiesta" | "cierre";
  currency: string;
  igvRate: number;
  autoApprove: number;
  noReceiptMax: number;
  closeHours: number;
  categories: string[];
  methods: string[];
}) {
  const [state, action, pending] = useActionState(saveApSettingsAction, INITIAL);
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="org_id" value={orgId} />
      <label className="flex items-center gap-3 rounded-card bg-surface-100 p-4">
        <input type="checkbox" name="enabled" value="si" defaultChecked={enabled} className="size-6" />
        <span>
          <span className="block font-semibold">After Party activo</span>
          <span className="block text-sm text-ink-muted">El productor general puede abrir el After Party de cada evento.</span>
        </span>
      </label>
      {mode && (
      <fieldset className="grid gap-2">
        <legend className="mb-1 font-semibold">Qué es el After Party en tu productora</legend>
        <label className="flex items-start gap-3 rounded-card bg-surface-100 p-4">
          <input type="radio" name="mode" value="fiesta" defaultChecked={mode === "fiesta"} className="mt-1 size-5" />
          <span>
            <span className="block font-semibold">La fiesta del equipo</span>
            <span className="block text-sm text-ink-muted">La reunión privada después del evento. La abres cuando quieras, invitas a quien quieras y las cuentas se reparten entre amigos. Sin comprobantes ni aprobaciones.</span>
          </span>
        </label>
        <label className="flex items-start gap-3 rounded-card bg-surface-100 p-4">
          <input type="radio" name="mode" value="cierre" defaultChecked={mode === "cierre"} className="mt-1 size-5" />
          <span>
            <span className="block font-semibold">El cierre de cuentas del evento</span>
            <span className="block text-sm text-ink-muted">Se abre solo al cerrar el evento. Gastos con comprobante y aprobación, presupuesto contra real, proveedores e informe al cliente. Lo de abajo aplica a este modo.</span>
          </span>
        </label>
      </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          Moneda principal
          <select name="currency" defaultValue={currency} className={`${inputClass} mt-1`}>
            <option value="PEN">Soles (PEN)</option>
            <option value="USD">Dólares (USD)</option>
          </select>
        </label>
        <label className="text-sm">
          IGV (%)
          <input name="igv" inputMode="decimal" defaultValue={Math.round(igvRate * 10000) / 100} className={`${inputClass} mt-1`} />
        </label>
        <label className="text-sm">
          Se aprueba solo si es menor a (S/)
          <input name="auto_approve_below" inputMode="decimal" defaultValue={autoApprove} className={`${inputClass} mt-1`} />
        </label>
        <label className="text-sm">
          Tope sin comprobante (S/)
          <input name="no_receipt_max" inputMode="decimal" defaultValue={noReceiptMax} className={`${inputClass} mt-1`} />
        </label>
        <label className="text-sm">
          Plazo para cerrar (horas)
          <input name="close_hours" inputMode="numeric" defaultValue={closeHours} className={`${inputClass} mt-1`} />
        </label>
      </div>
      <label className="text-sm">
        Categorías de gasto (una por línea)
        <textarea name="categories" rows={8} defaultValue={categories.join("\n")} className={`${inputClass} mt-1 py-2`} />
      </label>
      <label className="text-sm">
        Medios de pago aceptados (uno por línea)
        <textarea name="payment_methods" rows={5} defaultValue={methods.join("\n")} className={`${inputClass} mt-1 py-2`} />
      </label>
      <button type="submit" disabled={pending} className={buttonPrimary}>
        {pending ? "Guardando…" : "Guardar configuración"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

