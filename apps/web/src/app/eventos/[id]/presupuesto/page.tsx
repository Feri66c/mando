import type { Metadata } from "next";
import { agruparPorCanal } from "@/lib/canales";
import { notFound } from "next/navigation";
import { BudgetDecision, BudgetForm, BudgetLineForm, RemoveBudgetLine } from "@/components/operacion/planificacion";
import { BudgetExtraDecision, BudgetExtrasRequest, BudgetExtrasToggle } from "@/components/operacion/ajustes";
import { Card, Empty, PageTitle, SectionTitle, buttonSecondary } from "@/components/operacion/ui";
import { COST_REFERENCES, budgetLinesTotal, budgetWarnings, formatMoney } from "@mando/core/planning";
import { BUDGET_EXTRA_LABEL } from "@mando/core/data";
import { formatDate, formatTime } from "@mando/core/time";
import { ApplyBreakdownButton } from "@/components/operacion/desglose";
import { getAdminOrgs, getBudget, getCostStatsForEvent, getCurrentUser, getEventContext, getEventOrganization, getLatestBreakdown, getPrintSettings } from "@/lib/data";
import { usdRates } from "@/lib/fx";
import { marketChecks, statInCurrency } from "@mando/core/cost-library";
import { InvestmentEstimate } from "@/components/panel/costos";
import { savedEventEstimate } from "@/app/actions/costos";
import { budgetPartsWithPrint, canPrintBudget } from "@mando/core/custom-event";
import { PrintButton } from "@/components/panel/imprimir";

export const metadata: Metadata = { title: "Presupuesto" };

const STATUS = {
  sent: { label: "Por aprobar", color: "text-gold-300" },
  approved: { label: "✓ Aprobado por el cliente", color: "text-[#8fe0b8]" },
  changes_requested: { label: "El cliente pidió un cambio", color: "text-[#ff6f86]" },
} as const;

/**
 * Presupuesto del evento. El cliente aprueba el monto global. La productora ve el global y, solo si el productor
 * general lo habilita, el desglose. Coordinación y técnicos no ven montos.
 */
export default async function BudgetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  if (!ctx) notFound();
  const { event } = ctx;
  const isClient = event.role === "viewer";
  const isBackend = event.role === "backend";
  if (!isClient && !(event.level !== null && event.level <= 2)) notFound();
  const closed = event.status === "closed";
  const [budget, print, breakdown] = await Promise.all([
    getBudget(id),
    getPrintSettings(id).catch(() => ({ template: null, modules: [] as string[], printable: [] as string[] })),
    isBackend ? getLatestBreakdown(id) : Promise.resolve(null),
  ]);
  // Decisión 136: la biblioteca de costos es privada del productor general (administrador de la organización).
  const libraryOrg = isBackend ? await libraryOrgFor(id) : null;
  const [library, fx] = libraryOrg ? await Promise.all([getCostStatsForEvent(libraryOrg, event.eventType), usdRates()]) : [null, null];
  const savedEstimate = libraryOrg ? await savedEventEstimate(id) : null;
  const libraryRate = budget && fx ? (budget.currency === "USD" ? 1 : (fx.rates[budget.currency] ?? 0)) : 0;
  const market = library && libraryRate > 0 ? marketChecks(budget?.lines ?? [], library.stats, libraryRate) : [];
  const marketBy = new Map(market.map((m) => [m.title, m]));
  const libraryConcepts =
    library && libraryRate > 0
      ? library.stats.map((s) => ({ clave: s.conceptKey, nombre: `${s.concept} · mercado ${formatMoney(statInCurrency(s, libraryRate).avg, budget?.currency)}`, unidad: s.unit }))
      : [];
  // Decisión 128: fuera del backend, el presupuesto se imprime solo si «Presupuesto desglosado» está en «Imprime».
  const mayPrint = canPrintBudget(print.template, event.role);
  const customParts = isClient ? [] : budgetPartsWithPrint(print.template, event.role);
  const lines = budget?.lines ?? [];
  const warnings = budgetWarnings(lines);
  const linesTotal = budgetLinesTotal(lines);
  const pendingExtras = (budget?.extras ?? []).filter((x) => x.status === "requested");

  return (
    <>
      {!mayPrint && (
        <p className="hidden print:block">Este presupuesto es privado: solo el productor general lo imprime o exporta.</p>
      )}
      <div className={mayPrint ? undefined : "no-imprimir-otros"}>
      <PageTitle>Presupuesto</PageTitle>
      {budget && mayPrint && (
        <div className="mb-2 flex justify-end">
          <PrintButton label="Imprimir el presupuesto" className={buttonSecondary} />
        </div>
      )}
      <p className="mb-3 mt-1 text-sm text-ink-muted">
        {isClient ? "El monto de tu evento. Apruébalo o pide un cambio." : isBackend ? "Carga el monto, decide si la productora ve el desglose y espera la aprobación del cliente." : "El monto con el que trabajas en este evento."}
      </p>

      {!budget ? (
        <Empty>{isBackend ? "Todavía no hay presupuesto. Cárgalo abajo." : "El productor general todavía no carga el presupuesto."}</Empty>
      ) : (
        <Card>
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-ink-muted">{isClient ? "Monto global" : "Presupuesto asignado"}</p>
          <p className="mt-1 font-mono text-3xl font-semibold">{formatMoney(budget.total, budget.currency)}</p>
          <p className={`mt-2 font-mono text-xs font-semibold uppercase tracking-wider ${STATUS[budget.status].color}`}>
            {STATUS[budget.status].label}
            {budget.status !== "sent" && budget.decidedAt ? ` · ${formatTime(budget.decidedAt, event.timezone)}` : ""}
          </p>
          {budget.status !== "sent" && budget.decisionNote && <p className="mt-1 text-sm">«{budget.decisionNote}»</p>}
          {!closed && (isClient || isBackend) && (
            <div className="mt-3">
              <BudgetDecision key={budget.status} eventId={id} status={budget.status} onBehalf={isBackend} />
            </div>
          )}
        </Card>
      )}

      {customParts.length > 0 && (
        <section aria-label="Partidas del armado" className="mt-4">
          <p className="font-mono text-sm font-bold uppercase tracking-[0.14em] text-gold-300">Partidas que pide tu armado</p>
          <div className="canales mt-3">
            {agruparPorCanal(customParts, (p) => p.part).map((g) => (
              <div key={g.canal} data-canal={g.canal}>
                <p className="canal-rotulo">
                  <i aria-hidden />
                  {g.nombre}
                  <span>{g.items.length}</span>
                </p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {g.items.map((p, i) => (
                    <li
                      key={p.part}
                      className={`canal-ficha${p.printable ? "" : " no-imprimir-otros"}`}
                      style={{ "--i": i } as React.CSSProperties}
                    >
                      {p.part}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {budget && !isClient && (isBackend || budget.breakdownVisible) && (
        <>
          <SectionTitle>Desglose</SectionTitle>
          {isBackend && market.some((m) => m.below) && (
            <ul aria-label="Avisos de tu biblioteca" className="mb-2 grid gap-2 print:hidden">
              {market
                .filter((m) => m.below)
                .map((m) => (
                  <li key={m.title} className="rounded-card border border-[#ff6f86]/50 bg-surface-100 px-4 py-3 text-sm">
                    <span className="font-semibold text-[#ff6f86]">Por debajo del mercado. </span>
                    «{m.title}» a {formatMoney(m.unitCost, budget.currency)}: en tu biblioteca va de {formatMoney(m.min, budget.currency)} a{" "}
                    {formatMoney(m.max, budget.currency)} (promedio {formatMoney(m.avg, budget.currency)}, {m.stat.samples} dato(s)).
                  </li>
                ))}
            </ul>
          )}
          {warnings.length > 0 && (
            <ul aria-label="Avisos del presupuesto" className="mb-2 grid gap-2">
              {warnings.map((w) => (
                <li key={w.title} className="rounded-card border border-[#ff6f86]/50 bg-surface-100 px-4 py-3 text-sm">
                  <span className="font-semibold text-[#ff6f86]">Por debajo del mercado. </span>
                  {w.message}
                </li>
              ))}
            </ul>
          )}
          {lines.length === 0 ? (
            <Empty>Todavía no hay partidas.</Empty>
          ) : (
            <Card>
              <ul aria-label="Partidas" className="divide-y divide-line">
                {lines.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium leading-snug">{l.title}</p>
                      <p className="font-mono text-xs text-ink-muted">
                        {l.quantity} × {formatMoney(l.unitCost, budget.currency)}
                      </p>
                      {isBackend && marketBy.has(l.title) && (
                        <p className="font-mono text-xs text-ice-300 print:hidden">
                          Mercado: {formatMoney(marketBy.get(l.title)!.min, budget.currency)} – {formatMoney(marketBy.get(l.title)!.max, budget.currency)}
                        </p>
                      )}
                    </div>
                    <p className="shrink-0 font-mono text-sm">{formatMoney(l.quantity * l.unitCost, budget.currency)}</p>
                    {isBackend && !closed && <RemoveBudgetLine lineId={l.id} title={l.title} />}
                  </li>
                ))}
              </ul>
              <p className="mt-2 border-t border-line pt-2 text-right font-mono text-sm">
                Suma de partidas: <span className="font-semibold">{formatMoney(linesTotal, budget.currency)}</span>
              </p>
              {Math.abs(linesTotal - budget.total) >= 0.01 && (
                <p className="mt-1 text-right text-xs text-gold-300">
                  {linesTotal > budget.total ? "Las partidas superan el monto global por " : "Faltan partidas por "}
                  {formatMoney(Math.abs(linesTotal - budget.total), budget.currency)}.
                </p>
              )}
            </Card>
          )}
        </>
      )}

      {budget && !isClient && !closed && (isBackend || budget.extrasOpen) && (
        <>
          <SectionTitle>Adicionales</SectionTitle>
          <Card>
            {isBackend ? (
              <>
                <p className="mb-3 text-sm text-ink-muted">
                  {budget.extrasOpen ? "La productora puede solicitar adicionales de personal, técnica o locación." : "Ábrelos si la productora puede pedir más personal, técnica o locación."}
                </p>
                <BudgetExtrasToggle eventId={id} open={budget.extrasOpen} />
                {pendingExtras.length > 0 && (
                  <ul aria-label="Adicionales solicitados" className="mt-4 divide-y divide-line">
                    {pendingExtras.map((x) => (
                      <li key={x.id} className="py-3">
                        <p className="font-medium">{BUDGET_EXTRA_LABEL[x.kind]}</p>
                        {x.note && <p className="text-sm text-ink-muted">«{x.note}»</p>}
                        <BudgetExtraDecision extraId={x.id} label={BUDGET_EXTRA_LABEL[x.kind]} />
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <BudgetExtrasRequest eventId={id} extras={budget.extras} />
            )}
          </Card>
        </>
      )}

      {isBackend && !closed && (
        <>
          <SectionTitle>{budget ? "Cambiar el presupuesto" : "Cargar el presupuesto"}</SectionTitle>
          <Card>
            <BudgetForm eventId={id} total={budget?.total ?? null} breakdownVisible={budget?.breakdownVisible ?? false} />
          </Card>
          {breakdown && (
            <>
              <SectionTitle>Desglose para cotizar</SectionTitle>
              <Card>
                <p className="text-sm">
                  {breakdown.itemCount} ítems, armado por la IA de MANDO el {formatDate(breakdown.createdAt, event.timezone)} a las {formatTime(breakdown.createdAt, event.timezone)}.
                  {breakdown.appliedAt ? ` Ya lo pasaste al presupuesto el ${formatDate(breakdown.appliedAt, event.timezone)}.` : ""}
                </p>
                {breakdown.fileUrl && (
                  <a href={breakdown.fileUrl} className="mt-2 inline-block text-sm underline">
                    Descargar el Excel{breakdown.fileName ? ` (${breakdown.fileName})` : ""}
                  </a>
                )}
                {budget ? (
                  <ApplyBreakdownButton breakdownId={breakdown.id} applied={Boolean(breakdown.appliedAt)} />
                ) : (
                  <p className="mt-2 text-sm text-ink-muted">Carga primero el presupuesto global; después pasas el desglose a las partidas.</p>
                )}
              </Card>
            </>
          )}
          {libraryOrg && (
            <div className="print:hidden">
              <SectionTitle>Rango de inversión</SectionTitle>
              <Card>
                <p className="mb-3 text-sm text-ink-muted">
                  La IA de MANDO lee el brief, arma las partidas y les pone precio con tu biblioteca de costos. Te da el piso y el techo para responderle al
                  cliente cuánto va a invertir. Privado: solo tú lo ves.
                </p>
                <InvestmentEstimate eventId={id} eventName={event.name} initial={savedEstimate} />
                {library && library.stats.length === 0 && (
                  <p className="mt-2 text-xs text-ink-muted">
                    Tu biblioteca está vacía: todo lo va a estimar la IA de MANDO. Carga presupuestos en Panel → Biblioteca de costos.
                  </p>
                )}
              </Card>
            </div>
          )}
          {budget && (
            <>
              <SectionTitle>Agregar partida</SectionTitle>
              <Card>
                <BudgetLineForm eventId={id} concepts={[...COST_REFERENCES, ...libraryConcepts.filter((c) => !COST_REFERENCES.some((r) => r.clave === c.clave))]} />
              </Card>
            </>
          )}
        </>
      )}
      </div>
    </>
  );
}

/** La organización del evento, si quien mira es su productor general (administrador). */
async function libraryOrgFor(eventId: string): Promise<string | null> {
  const [user, orgId] = await Promise.all([getCurrentUser(), getEventOrganization(eventId)]);
  if (!orgId) return null;
  return (await getAdminOrgs(user.id)).some((o) => o.id === orgId) ? orgId : null;
}
