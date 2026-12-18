"use client";

// After Party en modo fiesta (decisión 160): formularios cortos, de un toque cuando se puede.

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ApState } from "@/app/actions/after-party";
import {
  addItemAction,
  addSuggestedAction,
  addRideAction,
  closePartyAction,
  confirmPayAction,
  inviteGuestAction,
  inviteWithAiAction,
  openPartyAction,
  openVoteAction,
  payAction,
  removeGuestAction,
  removeItemAction,
  removeRideAction,
  rsvpAction,
  setInviteAction,
  setItemAction,
  setStyleAction,
  setTemplateAction,
  spendAction,
  takeItemAction,
  updatePartyAction,
  voidSpendAction,
  voteAction,
} from "@/app/actions/after-party-fiesta";
import { buttonGhost, buttonPrimary, buttonSecondary, inputClass } from "@/components/operacion/ui";
import { Feedback, INITIAL } from "./ui";

type Action = (prev: ApState, fd: FormData) => Promise<ApState>;
type Person = { id: string; name: string };

/** Un botón que manda un formulario de campos ocultos. */
export function OneTap({ action, fields, label, busy, className = buttonSecondary }: { action: Action; fields: Record<string, string>; label: string; busy?: string; className?: string }) {
  const [state, run, pending] = useActionState(action, INITIAL);
  return (
    <form action={run} className="inline">
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button type="submit" disabled={pending} className={className}>
        {pending ? (busy ?? "…") : label}
      </button>
      <Feedback state={state} />
    </form>
  );
}

function WhenWhere({ date, time, place, note }: { date: string; time: string; place: string; note: string }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm">
          Día
          <input type="date" name="date" defaultValue={date} className={inputClass} />
        </label>
        <label className="text-sm">
          Hora
          <input type="time" name="time" defaultValue={time} className={inputClass} />
        </label>
      </div>
      <label className="text-sm">
        Lugar
        <input name="place" maxLength={160} defaultValue={place} placeholder="Casa de alguien, un bar, la terraza…" className={inputClass} />
      </label>
      <label className="text-sm">
        Nota para los invitados
        <input name="note" maxLength={500} defaultValue={note} placeholder="Opcional" className={inputClass} />
      </label>
    </>
  );
}

export function OpenParty({ eventId, timezone }: { eventId: string; timezone: string }) {
  const [state, action, pending] = useActionState(openPartyAction, INITIAL);
  return (
    <form action={action} className="mt-3 grid gap-3">
      <input type="hidden" name="event_id" value={eventId} />
      <input type="hidden" name="timezone" value={timezone} />
      <WhenWhere date="" time="" place="" note="" />
      <p className="text-sm text-ink-muted">El día y el lugar pueden quedar para después.</p>
      <button type="submit" disabled={pending} className={buttonPrimary}>
        {pending ? "Abriendo…" : "Abrir el After Party"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function EditParty({ eventId, timezone, date, time, place, note }: { eventId: string; timezone: string; date: string; time: string; place: string; note: string }) {
  const [state, action, pending] = useActionState(updatePartyAction, INITIAL);
  return (
    <form action={action} className="mt-3 grid gap-3">
      <input type="hidden" name="event_id" value={eventId} />
      <input type="hidden" name="timezone" value={timezone} />
      <WhenWhere date={date} time={time} place={place} note={note} />
      <button type="submit" disabled={pending} className={buttonSecondary}>
        {pending ? "Guardando…" : "Guardar"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function InviteGuest({ eventId, people }: { eventId: string; people: Person[] }) {
  const [state, action, pending] = useActionState(inviteGuestAction, INITIAL);
  const [mode, setMode] = useState<"equipo" | "nombre">(people.length > 0 ? "equipo" : "nombre");
  const tab = (on: boolean) => `min-h-11 flex-1 border px-3 text-sm font-semibold ${on ? "border-gold-500 bg-gold-500 text-black" : "border-line"}`;
  return (
    <form action={action} className="mt-3 grid gap-2">
      <input type="hidden" name="event_id" value={eventId} />
      <div className="flex gap-2">
        <button type="button" aria-pressed={mode === "equipo"} onClick={() => setMode("equipo")} className={tab(mode === "equipo")}>
          De mi equipo
        </button>
        <button type="button" aria-pressed={mode === "nombre"} onClick={() => setMode("nombre")} className={tab(mode === "nombre")}>
          Alguien sin cuenta
        </button>
      </div>
      {mode === "equipo" ? (
        people.length > 0 ? (
          <select name="profile_id" required aria-label="Persona del equipo" className={inputClass} defaultValue="">
            <option value="" disabled>
              Elige a la persona…
            </option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-sm text-ink-muted">Ya invitaste a todo tu equipo.</p>
        )
      ) : (
        <>
          <input name="name" required maxLength={80} placeholder="Nombre" aria-label="Nombre" className={inputClass} />
          <input name="phone" inputMode="tel" maxLength={30} placeholder="Celular (para WhatsApp)" aria-label="Celular" className={inputClass} />
          <p className="text-sm text-ink-muted">Recibe un enlace privado con su saldo. Lo que gaste o pague lo anotas tú.</p>
        </>
      )}
      <button type="submit" disabled={pending || (mode === "equipo" && people.length === 0)} className={buttonSecondary}>
        {pending ? "Invitando…" : "Invitar"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function Rsvp({ memberId, rsvp }: { memberId: string; rsvp: "voy" | "no_voy" | null }) {
  const [state, action, pending] = useActionState(rsvpAction, INITIAL);
  const cls = (on: boolean) => `min-h-11 border px-4 text-sm font-semibold ${on ? "border-gold-500 bg-gold-500 text-black" : "border-line"}`;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="member_id" value={memberId} />
      <button type="submit" name="going" value="si" disabled={pending} aria-pressed={rsvp === "voy"} className={cls(rsvp === "voy")}>
        Voy
      </button>
      <button type="submit" name="going" value="no" disabled={pending} aria-pressed={rsvp === "no_voy"} className={cls(rsvp === "no_voy")}>
        No voy
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function RemoveGuest({ memberId }: { memberId: string }) {
  return <OneTap action={removeGuestAction} fields={{ member_id: memberId }} label="Sacar de la lista" busy="Sacando…" className={buttonGhost} />;
}

/** Con `full` (pieza 51 instalada) pide también cuánto y para cuántos alcanza. */
export function AddItem({ eventId, canTake, full }: { eventId: string; canTake: boolean; full: boolean }) {
  const [state, action, pending] = useActionState(addItemAction, INITIAL);
  return (
    <form action={action} className="mt-3 grid gap-2 rounded-card bg-surface-100 p-3">
      <input type="hidden" name="event_id" value={eventId} />
      <p className="font-semibold">Sumar algo a la lista</p>
      <label className="text-sm">
        Qué
        <input name="title" required maxLength={120} placeholder="Chelas, pollo, hielo, el combo…" className={`${inputClass} mt-1`} />
      </label>
      {full && (
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
          <label className="text-sm">
            Cuánto
            <input name="qty" maxLength={60} placeholder="2 cajas, combo para 8…" className={`${inputClass} mt-1`} />
          </label>
          <label className="text-sm">
            Alcanza para
            <input name="serves" type="number" inputMode="numeric" min={1} max={500} placeholder="8" className={`${inputClass} mt-1`} />
          </label>
        </div>
      )}
      {full && canTake && (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" name="take" value="si" defaultChecked className="size-5" />
          Yo lo llevo
        </label>
      )}
      <button type="submit" disabled={pending} className={buttonSecondary}>
        {pending ? "Sumando…" : "Sumar a la lista"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

/** Cuánto llevo y para cuántos alcanza: lo ajusta quien lo lleva. */
export function EditItem({ itemId, qty, serves }: { itemId: string; qty: string; serves: number | null }) {
  const [state, action, pending] = useActionState(setItemAction, INITIAL);
  return (
    <form action={action} className="mt-2 grid grid-cols-[minmax(0,1fr)_6rem_auto] items-end gap-2">
      <input type="hidden" name="item_id" value={itemId} />
      <label className="text-sm">
        Cuánto
        <input name="qty" maxLength={60} defaultValue={qty} placeholder="2 cajas…" className={`${inputClass} mt-1`} />
      </label>
      <label className="text-sm">
        Alcanza para
        <input name="serves" type="number" inputMode="numeric" min={1} max={500} defaultValue={serves ?? ""} className={`${inputClass} mt-1`} />
      </label>
      <button type="submit" disabled={pending} className={buttonGhost}>
        {pending ? "…" : "Guardar"}
      </button>
      <div className="col-span-3">
        <Feedback state={state} />
      </div>
    </form>
  );
}

/** Lo que el plan sugiere y todavía falta: una por una, o todas de una vez. */
export function AddSuggested({ eventId, items }: { eventId: string; items: { title: string; qty: string }[] }) {
  const [state, action, pending] = useActionState(addSuggestedAction, INITIAL);
  return (
    <form action={action}>
      <input type="hidden" name="event_id" value={eventId} />
      {items.map((s) => (
        <span key={s.title}>
          <input type="hidden" name="title" value={s.title} />
          <input type="hidden" name="qty" value={s.qty} />
        </span>
      ))}
      <button type="submit" disabled={pending} className={buttonSecondary}>
        {pending ? "Sumando…" : items.length === 1 ? `Sumar «${items[0]!.title}»` : `Sumar las ${items.length} a la lista`}
      </button>
      <Feedback state={state} />
    </form>
  );
}

/** Quien organiza define el plan de una vez. */
export function PickStyle({ eventId, styles, current }: { eventId: string; styles: { key: string; name: string }[]; current: string | null }) {
  const [state, action, pending] = useActionState(setStyleAction, INITIAL);
  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
      <input type="hidden" name="event_id" value={eventId} />
      <label className="min-w-0 flex-1 text-sm">
        El plan
        <select name="style" defaultValue={current ?? ""} required className={`${inputClass} mt-1`}>
          <option value="" disabled>
            Elige qué se arma…
          </option>
          {styles.map((s) => (
            <option key={s.key} value={s.key}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={pending} className={buttonSecondary}>
        {pending ? "Guardando…" : "Queda este"}
      </button>
      <div className="basis-full">
        <Feedback state={state} />
      </div>
    </form>
  );
}

export function ToggleVote({ eventId, open }: { eventId: string; open: boolean }) {
  return <OneTap action={openVoteAction} fields={{ event_id: eventId, open: open ? "si" : "no" }} label={open ? "Que vote el equipo" : "Cerrar la votación sin elegir"} className={open ? buttonSecondary : buttonGhost} />;
}

export function VoteButton({ eventId, style, mine }: { eventId: string; style: string; mine: boolean }) {
  return <OneTap action={voteAction} fields={{ event_id: eventId, style }} label={mine ? "Mi voto ✓" : "Voto por este"} className={mine ? `${buttonSecondary} !bg-gold-500 !text-navy-950` : buttonGhost} />;
}

export function SetStyle({ eventId, style, label }: { eventId: string; style: string; label: string }) {
  return <OneTap action={setStyleAction} fields={{ event_id: eventId, style }} label={label} className={buttonSecondary} />;
}

/** `text` es lo guardado ('' si usa el texto de MANDO); `shown` es lo que hoy se ve en la invitación, para editar desde ahí. */
export function InviteEditor({ eventId, text, shown }: { eventId: string; text: string; shown: string }) {
  const [state, action, pending] = useActionState(setInviteAction, INITIAL);
  const [value, setValue] = useState(text || shown);
  const [before, setBefore] = useState<string | null>(null);
  const [ask, setAsk] = useState("");
  const [thinking, setThinking] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  async function ai(task: string | null) {
    setThinking(true);
    setAiError(null);
    const r = await inviteWithAiAction({ eventId, current: value, task: task ?? undefined, instruction: task ? undefined : ask });
    setThinking(false);
    if (!r.ok) return setAiError(r.error);
    setBefore(value);
    setValue(r.text);
    if (!task) setAsk("");
  }

  const tasks = [
    { key: "corregir", label: "Corregir redacción" },
    { key: "criolla", label: "Más criolla" },
    { key: "emotiva", label: "Más emotiva" },
    { key: "corta", label: "Más corta" },
  ];
  return (
    <div className="mt-2 grid gap-3">
      <form action={action} className="grid gap-2">
        <input type="hidden" name="event_id" value={eventId} />
        <textarea name="text" rows={6} maxLength={600} value={value} onChange={(e) => setValue(e.target.value)} aria-label="Texto de la invitación" className={`${inputClass} py-2`} />
        <p className="text-sm text-ink-muted">{value.length} de 600. Con menos de 300 se lee mejor sobre la foto. Vacío y guardado vuelve al texto que arma MANDO.</p>
        <button type="submit" disabled={pending || thinking} className={buttonSecondary}>
          {pending ? "Guardando…" : "Guardar invitación"}
        </button>
        <Feedback state={state} />
      </form>
      <div className="rounded-card border border-dashed border-line p-3">
        <p className="font-semibold">La IA de MANDO te ayuda</p>
        <p className="mt-1 text-sm text-ink-muted">Propone sobre el texto de arriba. Nada se guarda hasta que toques «Guardar invitación».</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {tasks.map((t) => (
            <button key={t.key} type="button" disabled={thinking} onClick={() => ai(t.key)} className={buttonGhost}>
              {t.label}
            </button>
          ))}
        </div>
        <label className="mt-3 block text-sm">
          O dile qué sumar o cambiar
          <input value={ask} onChange={(e) => setAsk(e.target.value)} maxLength={300} placeholder="Suma que hay piscina y que traigan ropa de baño" className={`${inputClass} mt-1`} />
        </label>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" disabled={thinking || ask.trim() === ""} onClick={() => ai(null)} className={buttonSecondary}>
            {thinking ? "La IA de MANDO está escribiendo…" : "Pedírselo a la IA de MANDO"}
          </button>
          {before !== null && !thinking && (
            <button
              type="button"
              onClick={() => {
                setValue(before);
                setBefore(null);
              }}
              className={buttonGhost}
            >
              Deshacer el cambio
            </button>
          )}
        </div>
        <p role="status" aria-live="polite" className="mt-2 text-sm">
          {thinking ? "La IA de MANDO está escribiendo…" : aiError ? <span className="text-[var(--naranja)]">{aiError}</span> : before !== null ? "Listo: revisa el texto de arriba y guárdalo si te gusta." : ""}
        </p>
      </div>
    </div>
  );
}

/**
 * La fiesta se pone al día sola: cada pocos segundos vuelve a leer la lista, para que nadie repita el pedido.
 * No lee mientras la pestaña está oculta ni mientras alguien escribe.
 */
export function PartyLive({ seconds = 8 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      const el = document.activeElement;
      if (el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
      router.refresh();
    };
    const id = window.setInterval(tick, seconds * 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, seconds]);
  return null;
}

export function TakeItem({ itemId, take, label }: { itemId: string; take: boolean; label?: string }) {
  return <OneTap action={takeItemAction} fields={{ item_id: itemId, take: take ? "si" : "no" }} label={label ?? (take ? "Yo lo llevo" : "Ya no puedo")} className={take ? buttonSecondary : buttonGhost} />;
}

export function RemoveItem({ itemId }: { itemId: string }) {
  return <OneTap action={removeItemAction} fields={{ item_id: itemId }} label="Quitar" className={buttonGhost} />;
}

export function AddRide({ eventId, people, me, organizer }: { eventId: string; people: Person[]; me: string | null; organizer: boolean }) {
  const [state, action, pending] = useActionState(addRideAction, INITIAL);
  return (
    <form action={action} className="mt-3 grid gap-2">
      <input type="hidden" name="event_id" value={eventId} />
      {organizer && (
        <label className="text-sm">
          Quién recoge
          <select name="driver_id" className={inputClass} defaultValue={me ?? ""}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === me ? "Yo" : p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="text-sm">
        {organizer ? "A quién" : "Yo recojo a"}
        <select name="rider_id" required className={inputClass} defaultValue="">
          <option value="" disabled>
            Elige a la persona…
          </option>
          {people
            .filter((p) => organizer || p.id !== me)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      </label>
      <input name="pickup" maxLength={160} placeholder="Dónde (su hotel, su casa…)" aria-label="Dónde lo recoges" className={inputClass} />
      <button type="submit" disabled={pending} className={buttonSecondary}>
        {pending ? "Anotando…" : "Anotar traslado"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function RemoveRide({ rideId }: { rideId: string }) {
  return <OneTap action={removeRideAction} fields={{ ride_id: rideId }} label="Quitar" className={buttonGhost} />;
}

export function SpendForm({
  eventId,
  people,
  going,
  me,
  organizer,
  categories,
  methods,
  item,
}: {
  eventId: string;
  people: Person[];
  going: string[];
  me: string | null;
  organizer: boolean;
  categories: string[];
  methods: string[];
  item: { id: string; title: string } | null;
}) {
  const [state, action, pending] = useActionState(spendAction, INITIAL);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="event_id" value={eventId} />
      {item && <input type="hidden" name="item_id" value={item.id} />}
      <label className="text-sm">
        Qué fue
        <input name="what" required maxLength={200} defaultValue={item?.title ?? ""} placeholder="Pollo a la brasa, el DJ, taxi…" className={inputClass} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm">
          Cuánto (S/)
          <input name="amount" required inputMode="decimal" placeholder="0.00" className={inputClass} />
        </label>
        <label className="text-sm">
          Cómo se pagó
          <select name="payment_method" className={inputClass} defaultValue={methods[0]}>
            {methods.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="text-sm">
        Rubro
        <select name="category" className={inputClass} defaultValue={categories.includes("Otros") ? "Otros" : categories[0]}>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <span className="mt-1 block text-ink-muted">Para un fondo común, como el DJ, elige «Chanchita».</span>
      </label>
      {organizer && (
        <label className="text-sm">
          Quién pagó
          <select name="paid_by" className={inputClass} defaultValue={me ?? ""}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === me ? "Yo" : p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <fieldset>
        <legend className="text-sm">Se reparte en partes iguales entre</legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">
          {people.map((p) => (
            <label key={p.id} className="flex min-h-11 items-center gap-3 rounded-card bg-surface-200 px-3">
              <input type="checkbox" name="members" value={p.id} defaultChecked={going.includes(p.id)} className="size-5" />
              <span>{p.id === me ? `${p.name} (yo)` : p.name}</span>
            </label>
          ))}
        </div>
        <p className="mt-1 text-sm text-ink-muted">Vienen marcados los que confirmaron «voy». Quita a quien no le toca.</p>
      </fieldset>
      <button type="submit" disabled={pending} className={buttonPrimary}>
        {pending ? "Anotando…" : "Anotar gasto"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function VoidSpend({ expenseId }: { expenseId: string }) {
  const [state, action, pending] = useActionState(voidSpendAction, INITIAL);
  return (
    <details className="mt-2">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm text-ink-muted underline underline-offset-4">Anular</summary>
      <form action={action} className="mt-2 flex flex-wrap gap-2">
        <input type="hidden" name="expense_id" value={expenseId} />
        <input name="reason" required minLength={5} maxLength={200} placeholder="Por qué se anula" aria-label="Por qué se anula" className={`${inputClass} min-w-0 flex-1`} />
        <button type="submit" disabled={pending} className={buttonGhost}>
          {pending ? "Anulando…" : "Anular gasto"}
        </button>
        <Feedback state={state} />
      </form>
    </details>
  );
}

export function PayForm({ eventId, fromId, toId, label, amount, methods }: { eventId: string; fromId: string | null; toId: string; label: string; amount: number; methods: string[] }) {
  const [state, action, pending] = useActionState(payAction, INITIAL);
  return (
    <form action={action} className="mt-2 flex flex-wrap items-end gap-2">
      <input type="hidden" name="event_id" value={eventId} />
      {fromId && <input type="hidden" name="from_id" value={fromId} />}
      <input type="hidden" name="to_id" value={toId} />
      <label className="text-sm">
        Monto (S/)
        <input name="amount" required inputMode="decimal" defaultValue={amount.toFixed(2)} className={inputClass} style={{ width: "7rem" }} />
      </label>
      <label className="text-sm">
        Por
        <select name="method" className={`${inputClass} w-auto`} defaultValue={methods[0]}>
          {methods.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={pending} className={buttonSecondary}>
        {pending ? "Anotando…" : label}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function ConfirmPay({ paymentId }: { paymentId: string }) {
  return <OneTap action={confirmPayAction} fields={{ payment_id: paymentId }} label="Ya me llegó" busy="Confirmando…" />;
}

export function CloseParty({ eventId, ready }: { eventId: string; ready: boolean }) {
  const [state, action, pending] = useActionState(closePartyAction, INITIAL);
  return (
    <form action={action}>
      <input type="hidden" name="event_id" value={eventId} />
      <button type="submit" disabled={pending || !ready} className={buttonPrimary}>
        {pending ? "Cerrando…" : "Cerrar el After Party"}
      </button>
      {!ready && <p className="mt-2 text-sm text-ink-muted">Se puede cerrar cuando todos estén en cero.</p>}
      <Feedback state={state} />
    </form>
  );
}

/** Las plantillas con foto: quien organiza toca una y esa queda. */
export function TemplatePicker({ eventId, templates, current }: { eventId: string; templates: { key: string; phrase: string; photo: string }[]; current: string }) {
  const [state, action, pending] = useActionState(setTemplateAction, INITIAL);
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="event_id" value={eventId} />
      <p className="text-sm font-semibold">Elige la foto y la frase</p>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {templates.map((t) => (
          <button
            key={t.key}
            type="submit"
            name="template"
            value={t.key}
            disabled={pending}
            aria-pressed={t.key === current}
            className={`relative isolate flex aspect-[4/5] min-h-11 items-end overflow-hidden border-2 p-2 text-left disabled:opacity-60 ${t.key === current ? "border-gold-500" : "border-line"}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={t.photo} alt="" className="absolute inset-0 -z-20 size-full object-cover" />
            <span aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_bottom,rgba(5,7,12,0)_35%,rgba(5,7,12,0.92)_100%)]" />
            <span className="font-display text-[13px] font-bold leading-tight text-white">
              {t.phrase}
              {t.key === current && <span className="block text-gold-300">Elegida ✓</span>}
            </span>
          </button>
        ))}
      </div>
      <Feedback state={state} />
    </form>
  );
}
