import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getEventContext } from "@/lib/data";
import { getApSummary, getClientReport, getReportPreview } from "@/lib/after-party";
import { Empty, PageTitle } from "@/components/operacion/ui";
import { ClosingReport } from "@/components/after-party/report";
import { SendReport } from "@/components/after-party/forms";
import { LIGHT_LABEL, readyToClose, type Lights } from "@mando/core/after-party";

export const metadata: Metadata = { title: "Informe al cliente" };

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  const s = await getApSummary(id);
  if (!ctx || !s.open) notFound();
  if (s.role !== "aprueba") return <Empty>El informe al cliente lo prepara quien aprueba.</Empty>;
  const closed = s.status === "cerrado";
  const report = closed ? await getClientReport(id) : await getReportPreview(id);
  if (!report) return <Empty>No se encontró el informe enviado.</Empty>;
  const lights = report.lights as Lights | undefined;
  const ready = readyToClose(lights);
  return (
    <>
      <PageTitle>{closed ? "Informe enviado" : "Informe al cliente"}</PageTitle>
      {!closed && lights && (
        <ul className="no-imprimir mt-3 grid grid-cols-2 gap-2 rounded-card bg-surface-100 p-4 text-sm">
          {(Object.keys(LIGHT_LABEL) as (keyof typeof LIGHT_LABEL)[]).map((k) => (
            <li key={k} className={lights[k] ? "text-ok" : "text-[#ff8a1f]"}>
              ● {LIGHT_LABEL[k]}
            </li>
          ))}
        </ul>
      )}
      <p className="no-imprimir mt-2 text-sm text-ink-muted">Solo lo que le toca al cliente: resumen y gastos reembolsables con comprobante. Nunca las cuentas internas del equipo.</p>
      <ClosingReport report={report} timezone={ctx.event.timezone} />
      {!closed && <SendReport eventId={id} ready={ready} />}
    </>
  );
}
