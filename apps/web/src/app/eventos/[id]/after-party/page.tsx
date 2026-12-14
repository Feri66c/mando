import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { balanceWords, readyToClose, soles } from "@mando/core/after-party";
import { formatDate, formatTime } from "@mando/core/time";
import { getEventContext } from "@/lib/data";
import { headers } from "next/headers";
import { getApSummary, getEventOrg, getExpenses, getOrgPeople, getPartyView } from "@/lib/after-party";
import { PartyHome } from "@/components/after-party/party-home";
import { buttonPrimary } from "@/components/operacion/ui";
import { Countdown, ExpenseChip } from "@/components/after-party/ui";

export const metadata: Metadata = { title: "After Party" };

export default async function AfterPartyHome({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ item?: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  const s = await getApSummary(id);
  if (!ctx || !s.open) notFound();
  // Modo fiesta (decisión 160): la reunión del equipo, en una sola pantalla.
  const party = await getPartyView(id);
  if (party) {
    const [{ item }, org, h] = await Promise.all([searchParams, getEventOrg(id), headers()]);
    const invited = new Set(party.members.map((m) => m.profile).filter(Boolean));
    const team = party.role === "aprueba" && org ? (await getOrgPeople(org)).filter((p) => !invited.has(p.id)) : [];
    const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host") ?? ""}`;
    return <PartyHome party={party} eventId={id} timezone={ctx.event.timezone} team={team} origin={origin} itemId={item ?? null} />;
  }
  const tz = ctx.event.timezone;
  const mine = s.balances.find((b) => b.member === s.me)?.balance ?? 0;
  const expenses = await getExpenses(id);
  const pending = expenses.filter((e) => e.status === "por_aprobar" || e.status === "observado");
  const base = `/eventos/${id}/after-party`;
  const tiles = [
    { href: `${base}/libro`, title: "Libro", hint: `${expenses.filter((e) => e.status !== "anulado").length} gastos`, color: "text-ice-300" },
    { href: `${base}/cuentas`, title: "Cuentas claras", hint: `${s.suggestions.length} ${s.suggestions.length === 1 ? "pago" : "pagos"} por hacer`, color: "text-ok" },
    ...(s.role !== "registra" ? [{ href: `${base}/presupuesto`, title: "Presupuesto vs real", hint: "Desvíos por rubro", color: "text-gold-300" }] : []),
    { href: `${base}/proveedores`, title: "Proveedores", hint: "Saldo, entrega y estrellas", color: "text-[#ff8a1f]" },
  ];
  const closed = s.status === "cerrado";
  return (
    <>
      <div className="rounded-card bg-surface-100 p-4">
        {closed ? (
          <p className="font-display text-xl font-bold text-ok">Cerrado el {s.closed_at ? `${formatDate(s.closed_at, tz)} a las ${formatTime(s.closed_at, tz)}` : ""}: cuentas en cero e informe enviado.</p>
        ) : (
          <>
            <p className="text-sm text-ink-muted">Para cerrar cuentas</p>
            <Countdown deadline={s.deadline_at} />
            <p className="mt-1 text-sm text-ink-muted">
              Plazo {s.settings.close_hours} h · vence el {formatDate(s.deadline_at, tz)} a las {formatTime(s.deadline_at, tz)}
            </p>
          </>
        )}
      </div>

      <div className="mt-3 grid gap-1 rounded-card bg-surface-100 p-4 font-mono text-sm">
        {s.me && (
          <p className="flex justify-between gap-2">
            <span className="font-sans text-ink-muted">Tu saldo</span>
            <span className={mine > 0 ? "text-ok" : mine < 0 ? "text-[#ff8a1f]" : ""}>{balanceWords(mine)}</span>
          </p>
        )}
        {s.total !== null && (
          <p className="flex justify-between gap-2">
            <span className="font-sans text-ink-muted">Gastos aprobados del evento</span>
            <span>{soles(s.total)}</span>
          </p>
        )}
        {s.pending !== null && (
          <p className="flex justify-between gap-2">
            <span className="font-sans text-ink-muted">Por aprobar</span>
            <span className="text-[#ff8a1f]">{s.pending}</span>
          </p>
        )}
        {s.lights && (
          <p className="flex justify-between gap-2">
            <span className="font-sans text-ink-muted">Semáforo de cierre</span>
            <span className={readyToClose(s.lights) ? "text-ok" : "text-[#ff8a1f]"}>{readyToClose(s.lights) ? "verde" : "falta"}</span>
          </p>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {tiles.map((t) => (
          <Link key={t.href} href={t.href} className="min-h-24 rounded-card bg-surface-100 p-3 hover:bg-surface-200">
            <span className={`block font-display text-base font-bold ${t.color}`}>{t.title}</span>
            <span className="mt-1 block text-sm text-ink-muted">{t.hint}</span>
          </Link>
        ))}
      </div>

      {!closed && (
        <Link href={`${base}/gasto`} className={`${buttonPrimary} mt-4 w-full font-display text-lg`}>
          ＋ GASTO EN 30 S
        </Link>
      )}

      {s.role === "aprueba" && pending.length > 0 && (
        <section className="mt-6">
          <h2 className="etiqueta-mando mb-2 text-ice-300">Esperan tu aprobación</h2>
          <ul className="grid gap-2">
            {pending.slice(0, 8).map((e) => (
              <li key={e.id}>
                <Link href={`${base}/libro/${e.id}`} className="flex items-center justify-between gap-2 rounded-card bg-surface-100 p-3">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">
                      #{String(e.number).padStart(3, "0")} {e.provider_name ?? e.category}
                    </span>
                    <span className="block text-sm text-ink-muted">{e.category}</span>
                  </span>
                  <span className="text-right">
                    <span className="block font-mono">{soles(e.amount_pen)}</span>
                    <ExpenseChip status={e.status} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
