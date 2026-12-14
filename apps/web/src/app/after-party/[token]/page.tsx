import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Logo } from "@/components/brand";
import { createClient } from "@/lib/supabase/server";
import { balanceWords, soles } from "@mando/core/after-party";
import { inviteTemplate, inviteText, partyStyle } from "@mando/core/party-plan";
import { InvitePoster } from "@/components/after-party/invite-poster";
import { formatDate, formatTime } from "@mando/core/time";

export const metadata: Metadata = { title: "After Party", robots: { index: false, follow: false } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type View = {
  name: string;
  event: string;
  status: string;
  balance: number;
  suggestions: { from_name: string; to_name: string; amount: number; from: string }[];
  expenses: { number: number; category: string; amount: number; status: string; paid_by_me: boolean; my_share: number | null }[];
  /** En modo fiesta (decisión 161): el plan, para quien no tiene cuenta. */
  party?: {
    at: string | null;
    place: string | null;
    note: string | null;
    style: string | null;
    invite_text: string | null;
    invite_template?: string;
    timezone: string;
    rsvp: "voy" | "no_voy" | null;
    facts: { event: string; days: number; activities: number; team: number };
    going: string[];
    items: { title: string; qty: string | null; mine: boolean; who: string | null }[];
  } | null;
};

/** Enlace privado del freelance sin cuenta (decisión 151): solo su saldo y lo que le toca. */
export default async function FreelanceBalancePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!UUID.test(token)) notFound();
  const supabase = await createClient();
  if (!supabase) notFound();
  const { data } = await supabase.rpc("ap_member_view", { p_token: token });
  const v = data as View | null;
  if (!v) notFound();
  const balance = Number(v.balance);
  const party = v.party ?? null;
  const style = partyStyle(party?.style);
  const fiesta = party !== null;
  const template = inviteTemplate(party?.invite_template);
  return (
    <div className="tema-operacion flex min-h-dvh flex-col">
      <header className="mx-auto w-full max-w-md px-5 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <Logo className="h-9 w-auto" />
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-5 pb-8 pt-6">
        <p className="font-display text-sm font-bold uppercase tracking-[0.14em] text-gold-300">After Party · {v.event}</p>
        <h1 className="mt-2 font-display text-3xl font-bold">Hola, {v.name.split(" ")[0]}</h1>
        {party && v.status !== "cerrado" && (
          <>
            <div className="mt-4">
              <InvitePoster
                canShare={false}
                data={{
                  photo: template.photo,
                  alt: template.alt,
                  phrase: template.phrase,
                  event: party.facts.event,
                  text: party.invite_text ?? inviteText(party.facts, party.style),
                  when: party.at ? `${formatDate(party.at, party.timezone)} · ${formatTime(party.at, party.timezone)}` : "Fecha por definir",
                  place: party.place ?? "Lugar por definir",
                }}
              />
            </div>
            <div className="mt-3 rounded-card bg-surface-100 p-4">
              <p className="font-display text-sm font-bold uppercase tracking-[0.14em] text-gold-300">Estás invitado</p>
              {party.note && <p className="mt-2 text-sm">{party.note}</p>}
              {style && (
                <p className="mt-3 text-sm">
                  <span className="font-semibold">{style.name}.</span> {style.line}
                </p>
              )}
              <p className="mt-3 text-sm text-ink-muted">
                {party.rsvp === "voy" ? "Ya estás confirmado." : party.rsvp === "no_voy" ? "Quedaste como que no vas." : "Todavía no confirmas."} Para confirmar o apuntarte con algo, escríbele a quien te invitó.
              </p>
            </div>
            <h2 className="etiqueta-mando mb-2 mt-6 text-ice-300">Quién va</h2>
            <p className="rounded-card bg-surface-100 p-3">{party.going.length > 0 ? party.going.join(", ") : "Todavía nadie confirma."}</p>
            <h2 className="etiqueta-mando mb-2 mt-6 text-ice-300">Qué lleva cada uno</h2>
            <ul className="grid gap-2">
              {party.items.map((i) => (
                <li key={i.title} className="flex justify-between gap-3 rounded-card bg-surface-100 p-3 text-sm">
                  <span>
                    <span className="font-medium">{i.title}</span>
                    {i.qty && <span className="text-ink-muted"> · {i.qty}</span>}
                  </span>
                  <span className={`text-right ${i.who ? "" : "text-ink-muted"}`}>{i.mine ? "Lo llevas tú" : (i.who ?? "Libre")}</span>
                </li>
              ))}
              {party.items.length === 0 && <li className="text-sm text-ink-muted">Todavía no hay nada en la lista.</li>}
            </ul>
          </>
        )}
        <div className="mt-4 rounded-card bg-surface-100 p-4">
          <p className="text-sm text-ink-muted">Tu saldo</p>
          <p className={`font-mono text-3xl font-semibold ${balance > 0 ? "text-ok" : balance < 0 ? "text-[#ff8a1f]" : ""}`}>{balanceWords(balance)}</p>
          {v.status === "cerrado" && <p className="mt-1 text-sm text-ok">{fiesta ? "Las cuentas de la fiesta ya se cerraron." : "Las cuentas del evento ya se cerraron."}</p>}
        </div>
        {v.suggestions.length > 0 && (
          <ul className="mt-3 grid gap-2">
            {v.suggestions.map((s, i) => (
              <li key={i} className="rounded-card bg-surface-100 p-3">
                {s.from_name} le paga a {s.to_name}: <span className="font-mono">{soles(s.amount)}</span>
              </li>
            ))}
          </ul>
        )}
        <h2 className="etiqueta-mando mb-2 mt-6 text-ice-300">Tus gastos</h2>
        <ul className="grid gap-2">
          {v.expenses.map((e) => (
            <li key={e.number} className="flex justify-between gap-2 rounded-card bg-surface-100 p-3 text-sm">
              <span>
                #{String(e.number).padStart(3, "0")} {e.category}
                <span className="block text-ink-muted">
                  {e.paid_by_me ? "Lo pagaste tú" : "Repartido contigo"}
                  {!fiesta && ` · ${e.status === "aprobado" ? "aprobado" : "por aprobar"}`}
                </span>
              </span>
              <span className="text-right font-mono">
                {soles(e.amount)}
                {e.my_share ? <span className="block text-ink-muted">tu parte {soles(e.my_share)}</span> : null}
              </span>
            </li>
          ))}
          {v.expenses.length === 0 && <li className="text-sm text-ink-muted">Aún no hay gastos a tu nombre.</li>}
        </ul>
        <p className="mt-6 text-xs text-ink-muted">MANDO no mueve dinero: solo registra lo que se paga por fuera. Este enlace es solo tuyo.</p>
      </main>
    </div>
  );
}
