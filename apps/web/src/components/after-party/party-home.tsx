import Link from "next/link";
import { balanceWords, soles } from "@mando/core/after-party";
import { formatDate, formatTime, zonedDate } from "@mando/core/time";
import type { PartyView } from "@/lib/after-party";
import { Empty, SectionTitle, buttonSecondary } from "@/components/operacion/ui";
import { FreelanceLink } from "./forms";
import { AddItem, AddRide, CloseParty, ConfirmPay, EditParty, InviteGuest, PayForm, RemoveGuest, RemoveItem, RemoveRide, Rsvp, SpendForm, TakeItem, VoidSpend } from "./party-forms";
import { Avatar } from "./ui";

const RSVP_WORD = { voy: "Va", no_voy: "No va" } as const;

/**
 * After Party en modo fiesta (decisión 160): la reunión privada del equipo y sus cuentas entre amigos.
 * Una sola pantalla: quién va, qué lleva cada uno, quién recoge a quién, qué se gastó y quién le debe a quién.
 */
export function PartyHome({
  party,
  eventId,
  timezone,
  team,
  origin,
  itemId,
}: {
  party: PartyView;
  eventId: string;
  timezone: string;
  /** Gente del equipo que todavía se puede invitar. */
  team: { id: string; name: string }[];
  origin: string;
  /** Viene de «Ya lo compré» en la lista: el gasto llega con ese nombre. */
  itemId: string | null;
}) {
  const base = `/eventos/${eventId}/after-party`;
  const organizer = party.role === "aprueba";
  const closed = party.status === "cerrado";
  const people = party.members.map((m) => ({ id: m.id, name: m.name }));
  const name = (id: string) => party.members.find((m) => m.id === id)?.name ?? "Alguien que ya no está";
  const going = party.members.filter((m) => m.rsvp === "voy").map((m) => m.id);
  const mine = party.balances.find((b) => b.member === party.me)?.balance ?? 0;
  const owing = party.balances.filter((b) => Math.abs(b.balance) >= 0.01);
  const item = party.items.find((i) => i.id === itemId && !i.expense) ?? null;
  const whenDate = party.party_at ? zonedDate(party.party_at, timezone) : "";
  const whenTime = party.party_at ? formatTime(party.party_at, timezone) : "";

  return (
    <>
      {/* La fiesta */}
      <div className="rounded-card bg-surface-100 p-4">
        {closed ? (
          <p className="font-display text-xl font-bold text-ok">Cerrado: todos en cero.</p>
        ) : (
          <>
            <p className="font-display text-2xl font-bold leading-tight">
              {party.party_at ? `${formatDate(party.party_at, timezone)} · ${whenTime}` : "Fecha por definir"}
            </p>
            <p className="mt-1 text-ink-muted">{party.party_place ?? "Lugar por definir"}</p>
            {party.party_note && <p className="mt-2 text-sm">{party.party_note}</p>}
          </>
        )}
        <p className="mt-2 text-sm text-ink-muted">
          {going.length} {going.length === 1 ? "confirmado" : "confirmados"} de {party.members.length} · {soles(party.total)} gastados
        </p>
        {organizer && !closed && (
          <details className="mt-2">
            <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm underline underline-offset-4">Cambiar día, hora o lugar</summary>
            <EditParty eventId={eventId} timezone={timezone} date={whenDate} time={whenTime} place={party.party_place ?? ""} note={party.party_note ?? ""} />
          </details>
        )}
      </div>

      {/* Invitados */}
      <SectionTitle>Quién va</SectionTitle>
      <ul className="grid gap-2">
        {party.members.map((m, i) => {
          const me = m.id === party.me;
          return (
            <li key={m.id} className="rounded-card bg-surface-100 p-3">
              <div className="flex items-center gap-3">
                <Avatar name={m.name} seed={i} />
                <p className="min-w-0 flex-1 font-medium">
                  {m.name}
                  {me && <span className="text-ink-muted"> (yo)</span>}
                  {m.organizer && <span className="ml-2 font-mono text-[13px] uppercase text-gold-300">organiza</span>}
                </p>
                <span className={`font-mono text-[13px] font-semibold uppercase ${m.rsvp === "voy" ? "text-ok" : "text-ink-muted"}`}>{m.rsvp ? RSVP_WORD[m.rsvp] : "Sin responder"}</span>
              </div>
              {!closed && (me || (organizer && !m.profile)) && (
                <div className="mt-2">
                  <Rsvp memberId={m.id} rsvp={m.rsvp} />
                </div>
              )}
              {organizer && !closed && m.token && <FreelanceLink url={`${origin}/after-party/${m.token}`} phone={null} name={m.name} />}
              {organizer && !closed && !me && (
                <div className="mt-2">
                  <RemoveGuest memberId={m.id} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {organizer && !closed && (
        <details className="mt-3 rounded-card bg-surface-100 p-3">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">Invitar a alguien</summary>
          <InviteGuest eventId={eventId} people={team} />
        </details>
      )}

      {/* ¿Qué llevo? */}
      <SectionTitle>¿Qué llevo?</SectionTitle>
      {party.items.length === 0 ? (
        <Empty>Todavía no hay nada en la lista.</Empty>
      ) : (
        <ul className="grid gap-2">
          {party.items.map((i) => {
            const mineTaken = i.taken_by !== null && i.taken_by === party.me;
            return (
              <li key={i.id} className="rounded-card bg-surface-100 p-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-medium">{i.title}</p>
                  <span className={`text-sm ${i.expense ? "text-ok" : i.taken_by ? "" : "text-ink-muted"}`}>
                    {i.expense ? `Comprado · ${mineTaken ? "yo" : name(i.taken_by ?? "")}` : mineTaken ? "Lo llevo yo" : i.taken_by ? `Lo lleva ${name(i.taken_by)}` : "Libre"}
                  </span>
                </div>
                {!closed && !i.expense && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {!i.taken_by && <TakeItem itemId={i.id} take />}
                    {mineTaken && (
                      <Link href={`${base}?item=${i.id}#gasto`} className={buttonSecondary}>
                        Ya lo compré
                      </Link>
                    )}
                    {(mineTaken || (organizer && i.taken_by)) && <TakeItem itemId={i.id} take={false} label={mineTaken ? "Ya no puedo" : "Liberar"} />}
                    {(i.mine || organizer) && <RemoveItem itemId={i.id} />}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!closed && <AddItem eventId={eventId} />}

      {/* Traslados */}
      <SectionTitle>Traslados</SectionTitle>
      {party.rides.length === 0 ? (
        <Empty>Nadie ha anotado un traslado.</Empty>
      ) : (
        <ul className="grid gap-2">
          {party.rides.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-surface-100 p-3">
              <p>
                <span className="font-medium">{name(r.driver)}</span> recoge a <span className="font-medium">{name(r.rider)}</span>
                {r.pickup && <span className="text-ink-muted"> · {r.pickup}</span>}
              </p>
              {!closed && (organizer || r.driver === party.me || r.rider === party.me) && <RemoveRide rideId={r.id} />}
            </li>
          ))}
        </ul>
      )}
      {!closed && party.me && (
        <details className="mt-3 rounded-card bg-surface-100 p-3">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">Anotar un traslado</summary>
          <AddRide eventId={eventId} people={people} me={party.me} organizer={organizer} />
        </details>
      )}

      {/* Gastos */}
      <SectionTitle>Gastos</SectionTitle>
      {party.expenses.length === 0 ? (
        <Empty>Nadie ha anotado un gasto todavía.</Empty>
      ) : (
        <ul className="grid gap-2">
          {party.expenses.map((e) => (
            <li key={e.id} className="rounded-card bg-surface-100 p-3">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-medium">{e.what ?? e.category}</p>
                <span className="whitespace-nowrap font-mono font-semibold">{soles(e.amount)}</span>
              </div>
              <p className="mt-1 text-sm text-ink-muted">
                {e.paid_by === party.me ? "Pagué yo" : `Pagó ${name(e.paid_by)}`} por {e.method} · {e.category} · entre {e.shares.length}
              </p>
              {!closed && (e.mine || organizer) && <VoidSpend expenseId={e.id} />}
            </li>
          ))}
        </ul>
      )}
      {!closed && party.me && (
        <div id="gasto" className="mt-3 scroll-mt-24 rounded-card bg-surface-100 p-4">
          <p className="mb-3 font-display text-lg font-semibold">{item ? `Ya lo compré: ${item.title}` : "Anotar un gasto"}</p>
          <SpendForm eventId={eventId} people={people} going={going.length > 0 ? going : people.map((p) => p.id)} me={party.me} organizer={organizer} categories={party.categories} methods={party.payment_methods} item={item} />
        </div>
      )}

      {/* Cuentas claras */}
      <SectionTitle>Cuentas claras</SectionTitle>
      <div className="rounded-card bg-surface-100 p-4">
        {party.me && <p className={`font-display text-2xl font-bold ${mine > 0.009 ? "text-ok" : mine < -0.009 ? "text-[var(--naranja)]" : ""}`}>{balanceWords(mine)}</p>}
        {owing.length === 0 ? (
          <p className="mt-1 text-ink-muted">{party.expenses.length === 0 ? "Cuando haya gastos, aquí sale quién le debe a quién." : "Todos están en cero."}</p>
        ) : (
          <ul className="mt-3 grid gap-1 font-mono text-sm">
            {owing.map((b) => (
              <li key={b.member} className="flex justify-between gap-3">
                <span className="font-sans">{b.member === party.me ? "Yo" : name(b.member)}</span>
                <span className={b.balance > 0 ? "text-ok" : "text-[var(--naranja)]"}>{balanceWords(b.balance, b.member === party.me)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {party.suggestions.length > 0 && (
        <ul className="mt-2 grid gap-2">
          {party.suggestions.map((s, i) => {
            const payer = party.members.find((m) => m.id === s.from);
            const canPay = !closed && (s.from === party.me || (organizer && payer && !payer.profile));
            return (
              <li key={i} className="rounded-card bg-surface-100 p-3">
                <p>
                  <span className="font-medium">{s.from === party.me ? "Yo" : name(s.from)}</span> → <span className="font-medium">{s.to === party.me ? "a mí" : name(s.to)}</span>
                  <span className="ml-2 whitespace-nowrap font-mono font-semibold">{soles(s.amount)}</span>
                </p>
                {canPay && (
                  <PayForm
                    eventId={eventId}
                    fromId={s.from === party.me ? null : s.from}
                    toId={s.to}
                    label={s.from === party.me ? `Ya le pagué a ${name(s.to)}` : s.to === party.me ? `${name(s.from)} ya me pagó` : `${name(s.from)} ya pagó`}
                    amount={s.amount}
                    methods={party.payment_methods}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {party.payments.length > 0 && (
        <>
          <SectionTitle>Pagos anotados</SectionTitle>
          <ul className="grid gap-2">
            {party.payments.map((p) => {
              const receiver = party.members.find((m) => m.id === p.to);
              const canConfirm = !closed && !p.confirmed && (p.to === party.me || (organizer && receiver && !receiver.profile));
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-surface-100 p-3">
                  <p>
                    {name(p.from)} → {name(p.to)} <span className="ml-1 whitespace-nowrap font-mono font-semibold">{soles(p.amount)}</span>
                    <span className="text-ink-muted"> · {p.method}</span>
                    {p.note && <span className="text-ink-muted"> · {p.note}</span>}
                  </p>
                  {p.confirmed ? <span className="font-mono text-[13px] font-semibold uppercase text-ok">Confirmado</span> : canConfirm ? <ConfirmPay paymentId={p.id} /> : <span className="font-mono text-[13px] uppercase text-ink-muted">Por confirmar</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {organizer && !closed && (
        <div className="mt-6">
          <CloseParty eventId={eventId} ready={owing.length === 0 && party.expenses.length > 0} />
        </div>
      )}
    </>
  );
}
