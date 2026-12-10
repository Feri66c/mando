import { DOC_TYPE_LABEL, reportCsv, soles } from "@mando/core/after-party";
import { formatDate } from "@mando/core/time";
import type { ReportContent } from "@/lib/after-party";
import { signed } from "@/lib/after-party";
import { buttonSecondary } from "@/components/operacion/ui";
import { DownloadButton, PrintPdfButton } from "./ui";

/** El informe de cierre que recibe el cliente. Se ve igual en pantalla, en PDF y (las filas) en CSV. */
export async function ClosingReport({ report, timezone }: { report: ReportContent; timezone: string }) {
  const urls = await Promise.all(report.reimbursables.map((r) => signed(r.receipt)));
  const csv = reportCsv(
    report.reimbursables.map((r) => ({ ...r, amount: Number(r.amount), igv: Number(r.igv) })),
    (iso) => formatDate(iso, timezone),
  );
  const e = report.event;
  return (
    <article className="mt-4 rounded-card bg-[#f3f6fa] p-5 text-[#061428] print:bg-white print:p-0">
      <p className="text-sm font-semibold uppercase tracking-[0.12em] text-[#46586f]">{report.company ?? "Informe de cierre"}</p>
      <h2 className="mt-1 font-display text-2xl font-bold leading-tight">Informe de cierre · {e.name}</h2>
      <p className="mt-1 text-sm text-[#46586f]">
        {e.client ? `${e.client} · ` : ""}
        {e.venue ? `${e.venue} · ` : ""}
        {e.starts_at ? formatDate(e.starts_at, timezone) : ""}
        {e.code ? ` · ${e.code}` : ""}
      </p>
      <h3 className="mt-4 font-display text-lg font-bold">Resumen</h3>
      <ul className="mt-1 text-sm">
        <li>
          Momentos críticos resueltos: {report.moments.done} de {report.moments.total}
        </li>
        <li>
          Incidencias informadas: {report.alerts.total} ({report.alerts.resolved} resueltas)
        </li>
        <li>Evidencias compartidas: {report.evidences}</li>
      </ul>
      <h3 className="mt-4 font-display text-lg font-bold">Gastos reembolsables</h3>
      {report.reimbursables.length === 0 ? (
        <p className="mt-1 text-sm">No hay gastos reembolsables en este evento.</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#c9d5e3] text-left">
                <th className="py-1 pr-2">N.°</th>
                <th className="py-1 pr-2">Rubro y motivo</th>
                <th className="py-1 pr-2">Comprobante</th>
                <th className="py-1 text-right">Monto</th>
              </tr>
            </thead>
            <tbody>
              {report.reimbursables.map((r, i) => (
                <tr key={r.number} className="border-b border-[#dfe7f0] align-top">
                  <td className="py-1.5 pr-2 font-mono">#{String(r.number).padStart(3, "0")}</td>
                  <td className="py-1.5 pr-2">
                    {r.category}
                    {r.provider ? ` · ${r.provider}` : ""}
                    {r.reason && <span className="block text-[#46586f]">{r.reason}</span>}
                  </td>
                  <td className="py-1.5 pr-2">
                    {DOC_TYPE_LABEL[r.doc_type]} {r.doc_number ?? ""}
                    {r.ruc ? <span className="block text-[#46586f]">RUC {r.ruc}</span> : null}
                    {urls[i] && (
                      <a href={urls[i]!} target="_blank" rel="noreferrer" className="no-imprimir block text-[#0b5d9e] underline">
                        Ver comprobante
                      </a>
                    )}
                  </td>
                  <td className="whitespace-nowrap py-1.5 text-right font-mono">{soles(r.amount)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={3} className="py-2 text-right font-semibold">
                  Total reembolsable
                </td>
                <td className="whitespace-nowrap py-2 text-right font-mono font-semibold">{soles(report.reimbursable_total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {report.sent_at && (
        <p className="mt-3 text-xs text-[#46586f]">
          Enviado el {formatDate(report.sent_at, timezone)} · versión {report.version} · sello {report.sha256?.slice(0, 16)}
        </p>
      )}
      <div className="no-imprimir mt-4 flex flex-wrap gap-2">
        <PrintPdfButton className={buttonSecondary} />
        <DownloadButton name={`informe-${e.name.replace(/[^\w-]+/g, "-").toLowerCase()}.csv`} content={csv} label="CSV" className={buttonSecondary} />
      </div>
    </article>
  );
}
