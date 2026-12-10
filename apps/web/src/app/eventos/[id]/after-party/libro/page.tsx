import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { soles } from "@mando/core/after-party";
import { formatDate } from "@mando/core/time";
import { getEventContext } from "@/lib/data";
import { getApSummary, getExpenses } from "@/lib/after-party";
import { Empty, PageTitle } from "@/components/operacion/ui";
import { ExpenseChip } from "@/components/after-party/ui";

export const metadata: Metadata = { title: "Libro del evento" };

const FILTERS = [
  { key: "todos", label: "Todos" },
  { key: "por_aprobar", label: "Por aprobar" },
  { key: "mios", label: "Míos" },
  { key: "reembolsables", label: "Reembolsables" },
  { key: "anulados", label: "Anulados" },
] as const;

export default async function BookPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ver?: string }> }) {
  const { id } = await params;
  const { ver = "todos" } = await searchParams;
  const ctx = await getEventContext(id);
  const s = await getApSummary(id);
  if (!ctx || !s.open) notFound();
  const all = await getExpenses(id);
  const names = Object.fromEntries(s.members.map((m) => [m.id, m.name]));
  const list = all.filter((e) =>
    ver === "por_aprobar"
      ? e.status === "por_aprobar" || e.status === "observado"
      : ver === "mios"
        ? e.created_by === ctx.user.id || e.paid_by === s.me
        : ver === "reembolsables"
          ? e.reimbursable && e.status !== "anulado"
          : ver === "anulados"
            ? e.status === "anulado"
            : true,
  );
  return (
    <>
      <PageTitle aside={<span className="font-mono text-sm text-ink-muted">{all.length}</span>}>Libro del evento</PageTitle>
      <nav aria-label="Filtros" className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={f.key === "todos" ? `?` : `?ver=${f.key}`}
            aria-current={ver === f.key ? "page" : undefined}
            className={`shrink-0 border px-3 py-1.5 text-sm ${ver === f.key ? "border-gold-500 bg-gold-500 font-semibold text-black" : "border-line"}`}
          >
            {f.label}
          </Link>
        ))}
      </nav>
      {list.length === 0 ? (
        <div className="mt-3">
          <Empty>{all.length === 0 ? "Aún no hay gastos. Toca «＋ Gasto en 30 s» en el inicio." : "Nada con este filtro."}</Empty>
        </div>
      ) : (
        <ul className="mt-3 grid gap-2">
          {list.map((e) => {
            const voided = e.status === "anulado";
            return (
              <li key={e.id}>
                <Link href={`/eventos/${id}/after-party/libro/${e.id}`} className="block rounded-card bg-surface-100 p-3 hover:bg-surface-200">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`min-w-0 truncate font-semibold ${voided ? "line-through opacity-60" : ""}`}>
                      #{String(e.number).padStart(3, "0")} {e.provider_name ?? e.comment ?? e.category}
                    </span>
                    <span className={`whitespace-nowrap font-mono ${voided ? "line-through opacity-60" : ""}`}>{soles(e.amount_pen)}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-sm text-ink-muted">
                    <span className="min-w-0 truncate">
                      {voided ? `Anulado: «${e.void_reason}»` : `${e.category} · pagó ${names[e.paid_by] ?? "—"} · ${formatDate(e.spent_at, ctx.event.timezone)}`}
                    </span>
                    <span className="flex shrink-0 gap-1">
                      {e.reimbursable && !voided && <span className="border border-ice-300 px-2 py-0.5 text-xs font-semibold text-ice-300">reembolsable</span>}
                      <ExpenseChip status={e.status} />
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
