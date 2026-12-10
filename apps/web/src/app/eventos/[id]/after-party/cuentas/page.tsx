import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { balanceWords, soles } from "@mando/core/after-party";
import { formatDate, formatTime } from "@mando/core/time";
import { getEventContext } from "@/lib/data";
import { getApSummary, getPayments, signed } from "@/lib/after-party";
import { Empty, PageTitle } from "@/components/operacion/ui";
import { Avatar } from "@/components/after-party/ui";
import { ConfirmPayment, PaymentForm, VoidPayment } from "@/components/after-party/forms";

export const metadata: Metadata = { title: "Cuentas claras" };

export default async function AccountsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  const s = await getApSummary(id);
  if (!ctx || !s.open) notFound();
  const tz = ctx.event.timezone;
  const payments = await getPayments(id);
  const proofs = await Promise.all(payments.map((p) => signed(p.proof_path)));
  const byId = Object.fromEntries(s.members.map((m, i) => [m.id, { ...m, seed: i }]));
  const open = s.status === "abierto";
  const full = s.role !== "registra";
  const empresa = s.members.find((m) => m.kind === "empresa")?.id;
  const cliente = s.members.find((m) => m.kind === "cliente")?.id;
  const canPay = (from: string) => open && (from === s.me || full);
  const methods = s.settings.payment_methods;
  const active = s.members.filter((m) => m.active);
  return (
    <>
      <PageTitle>Cuentas claras</PageTitle>
      <p className="mt-1 text-sm text-ink-muted">Quién le debe a quién, en el menor número de pagos. MANDO no mueve dinero: registra lo que se paga por fuera.</p>

      <section className="mt-4">
        <h2 className="etiqueta-mando mb-2 text-ice-300">Pagos por hacer</h2>
        {s.suggestions.length === 0 ? (
          <Empty>Todo en cero. No hay pagos pendientes{full ? "" : " para ti"}.</Empty>
        ) : (
          <ul className="grid gap-2">
            {s.suggestions.map((x, i) => {
              const f = byId[x.from];
              const t = byId[x.to];
              return (
                <li key={i} className="rounded-card bg-surface-100 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Avatar name={f?.name ?? "?"} kind={f?.kind} seed={f?.seed} /> → <Avatar name={t?.name ?? "?"} kind={t?.kind} seed={t?.seed} />
                    </span>
                    <span className="font-mono text-lg font-semibold">{soles(x.amount)}</span>
                  </div>
                  <p className="mt-1 text-sm text-ink-muted">
                    {f?.name} le paga a {t?.name}
                    {x.from === cliente && x.to === empresa ? " · reembolso del cliente: va en su informe" : ""}
                  </p>
                  {canPay(x.from) && <PaymentForm eventId={id} kind="pago" from={x.from} to={x.to} amount={x.amount} members={active} methods={methods} fixed />}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="mt-6">
        <h2 className="etiqueta-mando mb-2 text-ice-300">{full ? "Saldos" : "Tu saldo"}</h2>
        <ul className="grid gap-1 rounded-card bg-surface-100 p-4">
          {s.balances.map((b) => {
            const m = byId[b.member];
            return (
              <li key={b.member} className="flex items-center justify-between gap-2 py-1">
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar name={m?.name ?? "?"} kind={m?.kind} seed={m?.seed} />
                  <span className="truncate">{m?.name}</span>
                </span>
                <span className={`font-mono text-sm ${b.balance > 0 ? "text-ok" : b.balance < 0 ? "text-[#ff8a1f]" : "text-ink-muted"}`}>{balanceWords(b.balance, b.member === s.me)}</span>
              </li>
            );
          })}
        </ul>
      </section>

      {open && (
        <div className="mt-3 flex flex-wrap gap-2">
          <PaymentForm eventId={id} kind="pago" members={active} methods={methods} />
          {full && <PaymentForm eventId={id} kind="adelanto" members={active} methods={methods} />}
        </div>
      )}

      <section className="mt-6">
        <h2 className="etiqueta-mando mb-2 text-ice-300">Pagos y adelantos registrados</h2>
        {payments.length === 0 ? (
          <Empty>Aún no hay pagos registrados.</Empty>
        ) : (
          <ul className="grid gap-2">
            {payments.map((p, i) => {
              const t = byId[p.to_member];
              const voided = Boolean(p.void_reason);
              return (
                <li key={p.id} className={`rounded-card bg-surface-100 p-3 ${voided ? "opacity-60" : ""}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={voided ? "line-through" : ""}>
                      {p.kind === "adelanto" ? "Adelanto «por rendir»: " : ""}
                      {byId[p.from_member]?.name} → {t?.name}
                    </span>
                    <span className={`font-mono ${voided ? "line-through" : ""}`}>{soles(p.amount)}</span>
                  </div>
                  <p className="mt-1 text-sm text-ink-muted">
                    {p.method} · {formatDate(p.paid_at, tz)} {formatTime(p.paid_at, tz)}
                    {p.note ? ` · «${p.note}»` : ""}
                    {voided ? ` · anulado: «${p.void_reason}»` : p.confirmed_at ? " · ✓ confirmado" : " · sin confirmar"}
                  </p>
                  {proofs[i] && (
                    <a href={proofs[i]!} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm text-ice-300 underline underline-offset-4">
                      Ver constancia
                    </a>
                  )}
                  {open && !voided && (
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      {!p.confirmed_at && (t?.profile === ctx.user.id || (t?.kind !== "persona" && full)) && <ConfirmPayment paymentId={p.id} />}
                      {(s.role === "aprueba" || (p.created_by === ctx.user.id && !p.confirmed_at)) && <VoidPayment paymentId={p.id} />}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
