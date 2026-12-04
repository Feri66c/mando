import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Eyebrow, PanelShell } from "@/components/panel/kit";
import { Card, Empty, buttonGhost } from "@/components/operacion/ui";
import { CostUploader, DeleteCostSource } from "@/components/panel/costos";
import { getAdminOrgs, getCostSources, getCostStats, getCurrentUser, getMyLook, getMyOrgBrand } from "@/lib/data";
import { usdRates } from "@/lib/fx";
import { ORIGINS, statInCurrency } from "@mando/core/cost-library";
import { BUDGET_CURRENCY, formatMoney } from "@mando/core/planning";
import { rubroName } from "@mando/core/breakdown";
import { formatDate } from "@mando/core/time";

export const metadata: Metadata = { title: "Biblioteca de costos" };

/**
 * Biblioteca de costos (decisión 136): el know-how de costos de la productora. Solo el productor general
 * la ve; la base lo exige (cost_sources, cost_items y cost_library_stats revisan is_org_admin).
 */
export default async function CostLibraryPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const user = await getCurrentUser();
  const orgs = await getAdminOrgs(user.id);
  if (orgs.length === 0) redirect("/eventos");
  const org = orgs[0];
  const { tipo } = await searchParams;
  const type = tipo?.trim() || null;
  let sources: Awaited<ReturnType<typeof getCostSources>> = [];
  let missing = false;
  try {
    sources = await getCostSources(org.id);
  } catch {
    missing = true;
  }
  const [stats, fx, brand, look] = await Promise.all([getCostStats(org.id, type), usdRates(), getMyOrgBrand(user.id), getMyLook(user.id)]);
  const rate = fx.rates[BUDGET_CURRENCY] ?? 1;
  const types = [...new Set(sources.map((s) => s.eventType).filter((t): t is string => Boolean(t)))].sort();

  return (
    <PanelShell userName={user.fullName} brand={brand} face={look.faceUrl}>
      <Link href="/panel" className="text-sm text-ink-muted underline">
        ← Panel
      </Link>
      <Eyebrow className="mt-4">{org.name} · Privado</Eyebrow>
      <h1 className="mt-2 font-display text-3xl font-semibold leading-tight">Biblioteca de costos</h1>
      <p className="mt-2 max-w-2xl text-ink-muted">
        Tu know-how de costos. Carga presupuestos pasados o de referencia: la IA los separa en partidas y MANDO calcula el mínimo, el promedio y el máximo de
        mercado. Con eso, cada presupuesto nuevo te sugiere rangos y te avisa si estás por debajo. Solo tú lo ves: ni productores, ni el cliente, ni las
        exportaciones.
      </p>

      {missing && (
        <div role="alert" className="mt-6 border border-[#e8b84a] bg-[#e8b84a]/10 p-4 text-sm">
          Falta instalar la pieza 41 de la base (Biblioteca de costos). Hasta entonces no se puede guardar nada.
        </div>
      )}

      <h2 className="mb-3 mt-8 font-display text-lg font-semibold">Cargar presupuestos</h2>
      <Card>
        <CostUploader />
      </Card>

      <h2 className="mb-3 mt-10 font-display text-lg font-semibold">Costos de mercado</h2>
      {types.length > 0 && (
        <nav aria-label="Tipo de evento" className="mb-3 flex flex-wrap gap-2">
          <Link href="/panel/costos" className={`${buttonGhost} ${type ? "" : "bg-surface-200"}`}>
            Todos
          </Link>
          {types.map((t) => (
            <Link key={t} href={`/panel/costos?tipo=${encodeURIComponent(t)}`} className={`${buttonGhost} ${type === t ? "bg-surface-200" : ""}`}>
              {t}
            </Link>
          ))}
        </nav>
      )}
      {stats.length === 0 ? (
        <Empty>Todavía no hay partidas. Carga tu primer presupuesto arriba.</Empty>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table aria-label="Costos de mercado" className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left font-mono text-xs uppercase tracking-wider text-ink-muted">
                  <th className="py-2 pr-2">Partida</th>
                  <th className="py-2 pr-2">Rubro</th>
                  <th className="py-2 pr-2 text-right">Mínimo</th>
                  <th className="py-2 pr-2 text-right">Promedio</th>
                  <th className="py-2 pr-2 text-right">Máximo</th>
                  <th className="py-2 text-right">Datos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {stats.map((s) => {
                  const m = statInCurrency(s, rate);
                  return (
                    <tr key={s.conceptKey}>
                      <td className="py-1.5 pr-2">
                        {s.concept} <span className="text-xs text-ink-muted">por {s.unit}</span>
                      </td>
                      <td className="py-1.5 pr-2 text-ink-muted">{rubroName(s.rubro)}</td>
                      <td className="py-1.5 pr-2 text-right font-mono">{formatMoney(m.min)}</td>
                      <td className="py-1.5 pr-2 text-right font-mono font-semibold">{formatMoney(m.avg)}</td>
                      <td className="py-1.5 pr-2 text-right font-mono">{formatMoney(m.max)}</td>
                      <td className="py-1.5 text-right font-mono text-ink-muted">
                        {s.samples} · {s.sources} ppto.
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            Precio de una unidad por día, sin impuestos, ya ajustado a tu mercado. En soles con el tipo de cambio de {fx.source}.
          </p>
        </Card>
      )}

      <h2 className="mb-3 mt-10 font-display text-lg font-semibold">Presupuestos cargados</h2>
      {sources.length === 0 ? (
        <Empty>Ninguno todavía.</Empty>
      ) : (
        <ul className="grid gap-2">
          {sources.map((s) => (
            <li key={s.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{s.title}</p>
                    <p className="text-sm text-ink-muted">
                      {[s.eventType, s.country, s.budgetYear, s.currency, `${s.itemCount} partidas`, s.adjustPct !== 100 ? `ajuste ${s.adjustPct} %` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {ORIGINS[s.origin]} · cargado el {formatDate(s.createdAt, "America/Lima")}
                      {s.fileName ? ` · ${s.fileName}` : ""}
                    </p>
                  </div>
                  <DeleteCostSource id={s.id} title={s.title} />
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </PanelShell>
  );
}
