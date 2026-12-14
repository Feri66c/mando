import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Eyebrow, PanelShell } from "@/components/panel/kit";
import { Card, Empty, buttonGhost } from "@/components/operacion/ui";
import {
  BulkUploader,
  DeleteCostSource,
  FoldAll,
  OutlierRow,
  QueueProgress,
  RereadCostFile,
  ReviewItem,
  SourceItems,
  SuggestMergesButton,
  SuggestionActions,
  type DraftItemDb,
  type DraftSource,
} from "@/components/panel/costos";
import { costQueueProgress } from "@/app/actions/costos";
import {
  getAdminOrgs,
  getCostBreakdown,
  getCostLeftOut,
  getCostMarket,
  getCostOutliers,
  getCostReviewFiles,
  getCostSources,
  getCostSuggestions,
  getCurrentUser,
  getMyLook,
  getMyOrgBrand,
} from "@/lib/data";
import { usdRates } from "@/lib/fx";
import { ORIGINS, statInCurrency } from "@mando/core/cost-library";
import { BUDGET_CURRENCY, formatMoney } from "@mando/core/planning";
import { rubroName } from "@mando/core/breakdown";
import { formatDate } from "@mando/core/time";

export const metadata: Metadata = { title: "Biblioteca de costos" };
// Con la página abierta, el navegador ayuda a leer la cola: cada lectura con IA puede tardar.
export const maxDuration = 300;

/** Una sección que se amplía o comprime (decisión 139). Las listas largas empiezan comprimidas. */
function Fold({ title, count, open, id, children }: { title: string; count?: number; open: boolean; id?: string; children: ReactNode }) {
  return (
    <details id={id} open={open} data-fold className="group mt-10 scroll-mt-6">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 border-b border-line pb-2 [&::-webkit-details-marker]:hidden">
        <h2 className="font-display text-lg font-semibold">
          {title}
          {count != null ? ` · ${count}` : ""}
        </h2>
        <span className="flex items-center gap-1 text-sm text-ink-muted">
          <span className="group-open:hidden">Ampliar</span>
          <span className="hidden group-open:inline">Comprimir</span>
          <span aria-hidden className="inline-block transition-transform group-open:rotate-180">
            ▾
          </span>
        </span>
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

type Search = { tipo?: string; ciudad?: string; anio?: string; partida?: string };

function href(base: Search, change: Partial<Search>): string {
  const q = new URLSearchParams();
  const next = { ...base, ...change };
  for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `/panel/costos?${s}` : "/panel/costos";
}

/**
 * Biblioteca de costos (decisiones 136 y 137): el know-how de costos de la productora. Solo el productor general
 * la ve; la base lo exige (todas las tablas y funciones revisan is_org_admin).
 */
export default async function CostLibraryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await getCurrentUser();
  const orgs = await getAdminOrgs(user.id);
  if (orgs.length === 0) redirect("/eventos");
  const org = orgs[0];
  const sp = await searchParams;
  const filters: Search = {
    tipo: sp.tipo?.trim() || undefined,
    ciudad: sp.ciudad?.trim() || undefined,
    anio: /^\d{4}$/.test(sp.anio ?? "") ? sp.anio : undefined,
    partida: /^[a-z0-9][a-z0-9-]{0,79}$/.test(sp.partida ?? "") ? sp.partida : undefined,
  };

  let sources: Awaited<ReturnType<typeof getCostSources>> = [];
  let missing = false;
  try {
    sources = await getCostSources(org.id);
  } catch {
    missing = true;
  }
  const [market, review, leftOut, suggestions, outliers, progress, breakdown, fx, brand, look] = await Promise.all([
    getCostMarket(org.id, { eventType: filters.tipo, city: filters.ciudad, year: filters.anio ? Number(filters.anio) : null }),
    getCostReviewFiles(org.id),
    getCostLeftOut(org.id),
    getCostSuggestions(org.id),
    getCostOutliers(org.id),
    costQueueProgress(),
    filters.partida ? getCostBreakdown(org.id, filters.partida) : Promise.resolve([]),
    usdRates(),
    getMyOrgBrand(user.id),
    getMyLook(user.id),
  ]);
  const rate = fx.rates[BUDGET_CURRENCY] ?? 1;
  const money = (usd: number) => formatMoney(Math.round(usd * rate));
  const uniq = (xs: (string | number | null)[]) => [...new Set(xs.filter((x): x is string | number => x != null && x !== ""))];
  const types = uniq(sources.map((s) => s.eventType)).map(String).sort();
  const cities = uniq(sources.map((s) => s.city)).map(String).sort();
  const years = uniq(sources.map((s) => s.budgetYear)).map(Number).sort((a, b) => b - a);
  const concept = filters.partida ? market.find((m) => m.conceptKey === filters.partida) : null;
  const nameOf = new Map(market.map((m) => [m.conceptKey, m.concept]));
  const avgOf = new Map(market.map((m) => [m.conceptKey, m.avgUsd]));
  const conceptOptions = market.map((m) => ({ key: m.conceptKey, name: m.concept })).sort((a, b) => a.name.localeCompare(b.name, "es"));

  return (
    <PanelShell userName={user.fullName} brand={brand} face={look.faceUrl}>
      <Link href="/panel" className="text-sm text-ink-muted underline">
        ← Panel
      </Link>
      <Eyebrow className="mt-4">{org.name} · Privado</Eyebrow>
      <h1 className="mt-2 font-display text-3xl font-semibold leading-tight">Biblioteca de costos</h1>
      <p className="mt-2 max-w-2xl text-ink-muted">
        Tu know-how de costos. Sube cientos de presupuestos a la vez (archivos, una carpeta o un ZIP): la IA de MANDO los lee en segundo plano, une las partidas que
        son la misma, aparta los precios raros y te pregunta solo lo que no tiene claro. Solo tú lo ves: ni productores, ni el cliente, ni las exportaciones.
      </p>

      <div className="mt-4">
        <FoldAll />
      </div>

      {missing && (
        <div role="alert" className="mt-6 border border-[#e8b84a] bg-[#e8b84a]/10 p-4 text-sm">
          Falta instalar la pieza 41 de la base (Biblioteca de costos). Hasta entonces no se puede guardar nada.
        </div>
      )}

      <h2 className="mb-3 mt-8 font-display text-lg font-semibold">Cargar presupuestos</h2>
      <Card>
        <BulkUploader />
      </Card>
      <div className="mt-3">
        <QueueProgress initial={progress} />
      </div>

      {review.length > 0 && (
        <Fold title="Dudas" count={review.length} open={review.length <= 5}>
          <p className="mb-3 text-sm text-ink-muted">La IA de MANDO leyó estos archivos pero quiere tu ojo antes de sumarlos. Revisa, corrige y guarda, o descarta.</p>
          <div className="grid gap-3">
            {review.map((f) => (
              <ReviewItem
                key={f.id}
                fileId={f.id}
                name={f.name}
                folder={f.folder}
                doubts={f.doubts}
                draft={f.draft as { source: DraftSource | null; items: DraftItemDb[] } | null}
              />
            ))}
          </div>
        </Fold>
      )}

      {leftOut.length > 0 && (
        <Fold id="no-entraron" title="No entraron" count={leftOut.length} open={leftOut.length <= 5}>
          <p className="mb-3 text-sm text-ink-muted">
            Estos archivos no están en tu biblioteca. «Volver a leer» los manda otra vez a la IA de MANDO sin subirlos de nuevo; si vuelve a dudar, aparecen en
            «Dudas» para que corrijas los precios a mano.
          </p>
          <Card>
            <ul className="divide-y divide-line">
              {leftOut.map((f) => (
                <li key={f.id} className="flex flex-wrap items-start justify-between gap-3 py-2">
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-semibold">{f.name}</p>
                    <p className="text-xs text-ink-muted">
                      {f.status === "error" ? "Con error" : "Descartado por ti"}
                      {f.folder ? ` · ${f.folder}` : ""} · {formatDate(f.at, "America/Lima")}
                    </p>
                    <p className="mt-1 text-xs">{f.reason}</p>
                  </div>
                  <RereadCostFile fileId={f.id} />
                </li>
              ))}
            </ul>
          </Card>
        </Fold>
      )}

      <Fold title="Tablero de cruces" open>
      <div className="mb-3 grid gap-2">
        {[
          { label: "Tipo", key: "tipo" as const, values: types.map((t) => ({ v: t, l: t })) },
          { label: "Ciudad", key: "ciudad" as const, values: cities.map((c) => ({ v: c, l: c })) },
          { label: "Año", key: "anio" as const, values: years.map((y) => ({ v: String(y), l: String(y) })) },
        ]
          .filter((g) => g.values.length > 0)
          .map((g) => (
            <nav key={g.key} aria-label={g.label} className="flex flex-wrap items-center gap-2">
              <span className="w-14 font-mono text-xs uppercase tracking-wider text-ink-muted">{g.label}</span>
              <Link href={href(filters, { [g.key]: undefined, partida: undefined })} className={`${buttonGhost} ${filters[g.key] ? "" : "bg-surface-200"}`}>
                Todos
              </Link>
              {g.values.map((x) => (
                <Link
                  key={x.v}
                  href={href(filters, { [g.key]: x.v, partida: undefined })}
                  className={`${buttonGhost} ${filters[g.key] === x.v ? "bg-surface-200" : ""}`}
                >
                  {x.l}
                </Link>
              ))}
            </nav>
          ))}
      </div>
      {market.length === 0 ? (
        <Empty>{filters.tipo || filters.ciudad || filters.anio ? "No hay partidas con esos filtros." : "Todavía no hay partidas. Carga tus presupuestos arriba."}</Empty>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table aria-label="Costos de mercado" className="w-full min-w-[680px] text-sm">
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
                {market.map((s) => {
                  const m = statInCurrency(s, rate);
                  return (
                    <tr key={s.conceptKey} className={filters.partida === s.conceptKey ? "bg-surface-200" : ""}>
                      <td className="py-1.5 pr-2">
                        <Link href={href(filters, { partida: filters.partida === s.conceptKey ? undefined : s.conceptKey })} className="underline decoration-dotted">
                          {s.concept}
                        </Link>{" "}
                        <span className="text-xs text-ink-muted">por {s.unit}</span>
                      </td>
                      <td className="py-1.5 pr-2 text-ink-muted">{rubroName(s.rubro)}</td>
                      <td className="py-1.5 pr-2 text-right font-mono">{formatMoney(m.min)}</td>
                      <td className="py-1.5 pr-2 text-right font-mono font-semibold">{formatMoney(m.avg)}</td>
                      <td className="py-1.5 pr-2 text-right font-mono">{formatMoney(m.max)}</td>
                      <td className="py-1.5 text-right font-mono text-ink-muted">
                        {s.samples} · {s.sources} ppto.{s.outliers > 0 ? ` · ${s.outliers} raro${s.outliers === 1 ? "" : "s"}` : ""}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            Precio de una unidad por día, sin impuestos, ya ajustado a tu mercado y sin precios raros. En soles con el tipo de cambio de {fx.source}. Toca una
            partida para verla por tipo de evento, ciudad y año.
          </p>
        </Card>
      )}

      {filters.partida && (
        <div className="mt-4">
          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-semibold">{concept?.concept ?? filters.partida} · por tipo, ciudad y año</h3>
              <Link href={href(filters, { partida: undefined })} className="text-sm text-ink-muted underline">
                Cerrar
              </Link>
            </div>
            {breakdown.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">Sin datos para esta partida.</p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table aria-label="Cruces de la partida" className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="text-left font-mono text-xs uppercase tracking-wider text-ink-muted">
                      <th className="py-2 pr-2">Tipo de evento</th>
                      <th className="py-2 pr-2">Ciudad</th>
                      <th className="py-2 pr-2">Año</th>
                      <th className="py-2 pr-2 text-right">Mínimo</th>
                      <th className="py-2 pr-2 text-right">Promedio</th>
                      <th className="py-2 pr-2 text-right">Máximo</th>
                      <th className="py-2 text-right">Datos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {breakdown.map((b, i) => (
                      <tr key={i}>
                        <td className="py-1.5 pr-2">{b.eventType}</td>
                        <td className="py-1.5 pr-2">{b.city}</td>
                        <td className="py-1.5 pr-2 font-mono">{b.year ?? "—"}</td>
                        <td className="py-1.5 pr-2 text-right font-mono">{money(b.minUsd)}</td>
                        <td className="py-1.5 pr-2 text-right font-mono font-semibold">{money(b.avgUsd)}</td>
                        <td className="py-1.5 pr-2 text-right font-mono">{money(b.maxUsd)}</td>
                        <td className="py-1.5 text-right font-mono text-ink-muted">{b.samples}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      </Fold>

      <Fold title="Unificar partidas" count={suggestions.length || undefined} open>
      <p className="mb-3 text-sm text-ink-muted">
        Cada presupuesto llama distinto a lo mismo («sonido», «audio», «equipo de sonido»). La IA de MANDO propone unirlas; tú decides.
      </p>
      <Card>
        <SuggestMergesButton />
        {suggestions.length > 0 && (
          <ul className="mt-4 grid gap-3">
            {suggestions.map((sg) => (
              <li key={sg.id} className="border-t border-line pt-3">
                <p className="text-sm">
                  {sg.fromKeys.map((k) => nameOf.get(k) ?? k).join(" + ")} → <span className="font-semibold">{sg.toName}</span>
                </p>
                {sg.reason && <p className="text-xs text-ink-muted">{sg.reason}</p>}
                <div className="mt-2">
                  <SuggestionActions id={sg.id} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      </Fold>

      {outliers.length > 0 && (
        <Fold title="Precios raros" count={outliers.length} open={outliers.length <= 8}>
          <p className="mb-3 text-sm text-ink-muted">
            Más del triple o menos de un tercio de lo normal para esa partida. No entran al promedio, salvo que digas que sí cuentan. Si el dato está mal
            leído, tócalo con «Editar» y corrígelo: MANDO lo vuelve a revisar.
          </p>
          <Card>
            <ul className="divide-y divide-line">
              {outliers.map((o) => {
                const normal = avgOf.get(o.conceptKey);
                return (
                  <OutlierRow
                    key={o.id}
                    item={o}
                    priceLabel={money(o.unitCostUsd)}
                    normalLabel={normal != null ? money(normal) : null}
                    concepts={conceptOptions}
                  />
                );
              })}
            </ul>
          </Card>
        </Fold>
      )}

      <Fold title="Presupuestos cargados" count={sources.length} open={sources.length <= 8}>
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
                      {[s.eventType, s.city, s.country, s.budgetYear, s.currency, `${s.itemCount} partidas`, s.adjustPct !== 100 ? `ajuste ${s.adjustPct} %` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {ORIGINS[s.origin]} · cargado el {formatDate(s.createdAt, "America/Lima")}
                      {s.folder ? ` · ${s.folder}` : ""}
                      {s.fileName ? ` · ${s.fileName}` : ""}
                    </p>
                  </div>
                  <DeleteCostSource id={s.id} title={s.title} />
                </div>
                <SourceItems sourceId={s.id} />
              </Card>
            </li>
          ))}
        </ul>
      )}
      </Fold>
    </PanelShell>
  );
}
