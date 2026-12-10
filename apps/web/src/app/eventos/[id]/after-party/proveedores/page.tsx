import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DELIVERED_LABEL, soles } from "@mando/core/after-party";
import { getEventContext } from "@/lib/data";
import { getApProviders, getApSummary } from "@/lib/after-party";
import { Empty, PageTitle } from "@/components/operacion/ui";
import { CommitmentForm, RateProvider } from "@/components/after-party/forms";

export const metadata: Metadata = { title: "Proveedores" };

export default async function ProvidersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  const s = await getApSummary(id);
  if (!ctx || !s.open) notFound();
  const list = await getApProviders(id);
  const full = s.role !== "registra";
  const open = s.status === "abierto";
  return (
    <>
      <PageTitle>Proveedores</PageTitle>
      <p className="mt-1 text-sm text-ink-muted">Saldo pendiente, lo prometido contra lo entregado, y una calificación para el próximo evento.</p>
      {list.length === 0 ? (
        <div className="mt-3">
          <Empty>Este evento aún no tiene proveedores. Aparecen al asignarlos al evento o al registrar un gasto con proveedor.</Empty>
        </div>
      ) : (
        <ul className="mt-3 grid gap-2">
          {list.map((p) => {
            const balance = p.agreed !== null && p.paid !== null ? p.agreed - p.paid : null;
            return (
              <li key={p.id} className="rounded-card bg-surface-100 p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold">{p.name}</span>
                  {balance !== null && <span className={`whitespace-nowrap font-mono text-sm ${balance > 0.009 ? "text-[#ff8a1f]" : "text-ok"}`}>Saldo {soles(Math.max(0, balance))}</span>}
                </div>
                {full && p.paid !== null && (
                  <p className="text-sm text-ink-muted">
                    Pagado {soles(p.paid)}
                    {p.agreed !== null ? ` de ${soles(p.agreed)}` : ""}
                  </p>
                )}
                <p className="mt-1 text-sm">
                  {p.promised ? `Prometido: ${p.promised} · ` : ""}
                  <span className={p.delivered === "completo" ? "text-ok" : p.delivered === "pendiente" ? "text-ink-muted" : "text-[#ff8a1f]"}>
                    {DELIVERED_LABEL[p.delivered] ?? p.delivered}
                  </span>
                </p>
                {p.note && full && <p className="text-sm text-ink-muted">«{p.note}»</p>}
                {p.avg_stars !== null && <p className="text-sm text-gold-300">Promedio del equipo: {p.avg_stars} ★</p>}
                {open && full && <CommitmentForm eventId={id} providerId={p.id} promised={p.promised} agreed={p.agreed} delivered={p.delivered} note={p.note} />}
                {open && <RateProvider eventId={id} providerId={p.id} stars={p.my_stars} rehire={p.my_rehire} />}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
