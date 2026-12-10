import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getEventContext } from "@/lib/data";
import { getClientReport } from "@/lib/after-party";
import { ClosingReport } from "@/components/after-party/report";

export const metadata: Metadata = { title: "Informe de cierre" };

/** El informe de cierre que el cliente recibe al terminar el After Party (decisión 151). */
export default async function ClientReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  if (!ctx || ctx.event.role === "producer") notFound();
  const report = await getClientReport(id);
  if (!report) notFound();
  return (
    <div className="mx-auto min-h-dvh max-w-3xl bg-white px-5 py-8 text-[#061428]">
      <Link href={`/cliente/${id}`} className="no-imprimir text-sm underline underline-offset-4">
        ← Volver a tu evento
      </Link>
      <ClosingReport report={report} timezone={ctx.event.timezone} />
    </div>
  );
}
