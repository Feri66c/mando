import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DOC_TYPE_LABEL, SPLIT_LABEL, soles } from "@mando/core/after-party";
import { formatDate, formatTime } from "@mando/core/time";
import { getEventContext } from "@/lib/data";
import { getApSummary, getExpense, getNames } from "@/lib/after-party";
import { PageTitle, buttonGhost } from "@/components/operacion/ui";
import { ExpenseChip } from "@/components/after-party/ui";
import { ReviewExpense, VoidExpense } from "@/components/after-party/forms";

export const metadata: Metadata = { title: "Gasto" };

const MONEY_FIELDS: Record<string, string> = { amount: "monto", amount_pen: "monto en soles", category: "categoría", payment_method: "medio de pago", doc_type: "comprobante", provider_name: "proveedor", comment: "comentario", split_method: "reparto" };

export default async function ExpensePage({ params }: { params: Promise<{ id: string; gid: string }> }) {
  const { id, gid } = await params;
  const ctx = await getEventContext(id);
  const s = await getApSummary(id);
  if (!ctx || !s.open) notFound();
  const found = await getExpense(id, gid);
  if (!found) notFound();
  const { expense: e, history, receiptUrl } = found;
  const tz = ctx.event.timezone;
  const members = Object.fromEntries(s.members.map((m) => [m.id, m.name]));
  const people = await getNames([...history.map((h) => h.actor_id ?? ""), e.responsible_id ?? "", e.created_by]);
  const open = s.status === "abierto";
  const canEdit = open && (e.status === "por_aprobar" || e.status === "observado") && (e.created_by === ctx.user.id || s.role === "aprueba");
  const canVoid = open && e.status !== "anulado" && (s.role === "aprueba" || (e.created_by === ctx.user.id && e.status !== "aprobado"));
  const changes = (before: Record<string, unknown> | null, after: Record<string, unknown> | null) =>
    before && after
      ? Object.entries(MONEY_FIELDS)
          .filter(([k]) => String(before[k] ?? "") !== String(after[k] ?? ""))
          .map(([k, label]) => `${label} ${before[k] ?? "—"} → ${after[k] ?? "—"}`)
      : [];
  return (
    <>
      <PageTitle aside={<ExpenseChip status={e.status} />}>Gasto #{String(e.number).padStart(3, "0")}</PageTitle>
      <div className="mt-3 rounded-card bg-surface-100 p-4">
        <p className={`font-mono text-3xl font-semibold ${e.status === "anulado" ? "line-through opacity-60" : ""}`}>{soles(e.amount_pen)}</p>
        {e.currency === "USD" && <p className="text-sm text-ink-muted">US$ {e.amount.toFixed(2)} × {e.fx_rate}</p>}
        <p className="mt-1 text-sm text-ink-muted">
          {e.category} · {e.provider_name ?? "Sin proveedor"} · {DOC_TYPE_LABEL[e.doc_type]}
          {e.doc_number ? ` ${e.doc_number}` : ""}
          {e.ruc ? ` · RUC ${e.ruc}` : ""} · {e.payment_method}
        </p>
        {e.igv_amount > 0 && <p className="text-sm text-ink-muted">IGV {soles(e.igv_amount)}</p>}
        {e.status === "anulado" && <p className="mt-2 text-critical">Anulado: «{e.void_reason}»</p>}
        {e.status === "observado" && e.review_note && <p className="mt-2 text-[#ff8a1f]">Observado: «{e.review_note}»</p>}
      </div>

      <div className="mt-3 rounded-card bg-surface-100 p-4">
        {receiptUrl ? (
          <a href={receiptUrl} target="_blank" rel="noreferrer" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={receiptUrl} alt={`Comprobante del gasto ${e.number}`} className="max-h-72 w-full object-contain" />
          </a>
        ) : (
          <p className="text-sm text-ink-muted">{e.doc_type === "sin_comprobante" ? "Sin comprobante: con declaración." : "Comprobante no disponible."}</p>
        )}
        <p className="mt-2 text-xs text-ink-muted">
          Registrado a las {formatTime(e.created_at, tz)} del {formatDate(e.created_at, tz)} (hora del servidor)
          {e.receipt_sha256 ? ` · huella ${e.receipt_sha256.slice(0, 12)}…` : ""}
        </p>
      </div>

      <div className="mt-3 grid gap-1 rounded-card bg-surface-100 p-4 text-sm">
        <p>
          <span className="text-ink-muted">Pagó:</span> {members[e.paid_by] ?? "—"}
        </p>
        <p>
          <span className="text-ink-muted">Responsable:</span> {e.responsible_id ? people[e.responsible_id] : "—"}
        </p>
        <p className="mt-2 text-ink-muted">Reparto · {SPLIT_LABEL[e.split_method]}</p>
        <ul>
          {e.shares
            .filter((sh) => sh.amount > 0)
            .map((sh) => (
              <li key={sh.member_id} className="flex justify-between gap-2 font-mono">
                <span className="font-sans">{members[sh.member_id] ?? "—"}</span>
                <span>{soles(sh.amount)}</span>
              </li>
            ))}
        </ul>
        {e.comment && <p className="mt-2">«{e.comment}»</p>}
      </div>

      <section className="mt-3 rounded-card bg-surface-100 p-4">
        <h2 className="etiqueta-mando mb-2 text-ice-300">Historial</h2>
        <ol className="grid gap-1 text-sm">
          {history.map((h) => (
            <li key={h.id}>
              <span className="font-mono text-ink-muted">{formatTime(h.at, tz)}</span> {h.actor_id ? people[h.actor_id] : "MANDO"} {h.action}
              {changes(h.before, h.after).length > 0 && <span className="text-ink-muted"> ({changes(h.before, h.after).join("; ")})</span>}
              {h.reason && <span className="text-ink-muted"> «{h.reason}»</span>}
            </li>
          ))}
        </ol>
      </section>

      {open && s.role === "aprueba" && (e.status === "por_aprobar" || e.status === "observado") && <ReviewExpense expenseId={e.id} />}
      <div className="mt-3 flex flex-wrap gap-2">
        {canEdit && (
          <Link href={`/eventos/${id}/after-party/libro/${e.id}/editar`} className={buttonGhost}>
            Editar
          </Link>
        )}
        {canVoid && <VoidExpense expenseId={e.id} />}
      </div>
      <p className="mt-2 text-xs text-ink-muted">Nadie borra un gasto: se anula con motivo. Un gasto aprobado ya no se edita.</p>
    </>
  );
}
