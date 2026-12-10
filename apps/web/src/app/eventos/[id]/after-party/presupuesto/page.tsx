import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { deviation, soles } from "@mando/core/after-party";
import { getEventContext } from "@/lib/data";
import { getApSummary, getBudgetVsReal } from "@/lib/after-party";
import { Empty, PageTitle } from "@/components/operacion/ui";
import { BudgetCategory } from "@/components/after-party/forms";

export const metadata: Metadata = { title: "Presupuesto vs real" };

const COLOR = { rojo: "#ff2d55", naranja: "#ff8a1f", verde: "#1cf2a0", sin_presupuesto: "#3dd6ff" } as const;

export default async function BudgetVsRealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  const s = await getApSummary(id);
  if (!ctx || !s.open) notFound();
  if (s.role === "registra") return <Empty>Presupuesto contra real lo ve quien aprueba o paga.</Empty>;
  const b = await getBudgetVsReal(id);
  const planned = b.budget_total ?? b.rows.reduce((a, r) => a + r.planned, 0);
  const total = deviation(planned, b.real_total - b.reimbursable_total);
  const rows = [...b.rows].sort((x, y) => (deviation(y.planned, y.real - y.reimbursable).pct ?? 0) - (deviation(x.planned, x.real - x.reimbursable).pct ?? 0));
  return (
    <>
      <PageTitle>Presupuesto vs real</PageTitle>
      <div className="mt-3 grid gap-1 rounded-card bg-surface-100 p-4 font-mono text-sm">
        <p className="flex justify-between gap-2">
          <span className="font-sans text-ink-muted">Aprobado</span>
          <span>{planned > 0 ? soles(planned) : "Sin presupuesto"}</span>
        </p>
        <p className="flex justify-between gap-2">
          <span className="font-sans text-ink-muted">Gastado (sin lo reembolsable)</span>
          <span style={{ color: COLOR[total.level] }}>
            {soles(b.real_total - b.reimbursable_total)}
            {total.pct !== null ? ` · ${total.pct > 0 ? "+" : ""}${total.pct.toFixed(1)}%` : ""}
          </span>
        </p>
        <p className="flex justify-between gap-2">
          <span className="font-sans text-ink-muted">Reembolsable (lo paga el cliente)</span>
          <span className="text-ice-300">{soles(b.reimbursable_total)}</span>
        </p>
      </div>
      <p className="mt-2 text-xs text-ink-muted">Rojo pasa de 10 %, naranja de 5 %. Usa los rubros del presupuesto aprobado.</p>
      {rows.length === 0 ? (
        <div className="mt-3">
          <Empty>Aún no hay gastos aprobados ni líneas de presupuesto con rubro.</Empty>
        </div>
      ) : (
        <ul className="mt-3 grid gap-2">
          {rows.map((r) => {
            const own = r.real - r.reimbursable;
            const d = deviation(r.planned, own);
            const width = r.planned > 0 ? Math.min(100, (own / r.planned) * 100) : 100;
            return (
              <li key={r.category} className="rounded-card bg-surface-100 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold">{r.category}</span>
                  <span className="whitespace-nowrap font-mono text-sm" style={{ color: COLOR[d.level] }}>
                    {d.pct !== null ? `${d.pct > 0 ? "+" : ""}${d.pct.toFixed(0)}%` : r.planned > 0 ? "" : "fuera de presupuesto"}
                  </span>
                </div>
                <div className="mt-1.5 h-2 bg-surface-200">
                  <div className="h-full" style={{ width: `${width}%`, background: COLOR[d.level] }} />
                </div>
                <p className="mt-1 text-sm text-ink-muted">
                  {soles(own)} de {r.planned > 0 ? soles(r.planned) : "sin presupuesto"}
                  {r.reimbursable > 0 ? ` · + ${soles(r.reimbursable)} reembolsable` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {b.unassigned.length > 0 && s.role === "aprueba" && s.status === "abierto" && (
        <section className="mt-6">
          <h2 className="etiqueta-mando mb-2 text-ice-300">Líneas del presupuesto sin rubro</h2>
          <ul className="grid gap-2">
            {b.unassigned.map((u) => (
              <li key={u.id} className="rounded-card bg-surface-100 p-3">
                <p className="flex justify-between gap-2">
                  <span>{u.title}</span>
                  <span className="font-mono text-sm">{soles(u.amount)}</span>
                </p>
                <BudgetCategory lineId={u.id} categories={s.settings.categories} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
