import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getEventContext } from "@/lib/data";
import { getApSummary, getClientRequests, getEventOrg, getExpense, getProviders } from "@/lib/after-party";
import { PageTitle } from "@/components/operacion/ui";
import { ExpenseForm } from "@/components/after-party/expense-form";

export const metadata: Metadata = { title: "Editar gasto" };

export default async function EditExpensePage({ params }: { params: Promise<{ id: string; gid: string }> }) {
  const { id, gid } = await params;
  const ctx = await getEventContext(id);
  const s = await getApSummary(id);
  if (!ctx || !s.open) notFound();
  const found = await getExpense(id, gid);
  if (!found) notFound();
  const e = found.expense;
  const back = `/eventos/${id}/after-party/libro/${gid}`;
  if (s.status === "cerrado" || !(e.status === "por_aprobar" || e.status === "observado")) redirect(back);
  if (e.created_by !== ctx.user.id && s.role !== "aprueba") redirect(back);
  const org = await getEventOrg(id);
  const [providers, requests] = await Promise.all([getProviders(id, org), getClientRequests(id)]);
  return (
    <>
      <PageTitle>Editar gasto #{String(e.number).padStart(3, "0")}</PageTitle>
      <ExpenseForm
        eventId={id}
        role={s.role}
        me={s.me}
        members={s.members}
        categories={s.settings.categories}
        methods={s.settings.payment_methods}
        igvRate={Number(s.settings.igv_rate)}
        noReceiptMax={Number(s.settings.no_receipt_max)}
        providers={providers}
        requests={requests}
        edit={{
          id: e.id,
          initial: {
            amount: e.amount,
            currency: e.currency === "USD" ? "USD" : "PEN",
            fx_rate: e.currency === "USD" ? e.fx_rate : null,
            category: e.category,
            payment_method: e.payment_method,
            doc_type: e.doc_type,
            doc_number: e.doc_number,
            ruc: e.ruc,
            declaration: e.doc_type === "sin_comprobante",
            provider_id: e.provider_id,
            provider_name: e.provider_name,
            paid_by: e.paid_by,
            receipt_path: e.receipt_path,
            comment: e.comment,
            split_method: e.split_method,
            shares: e.shares.map((sh) => ({ member: sh.member_id, value: sh.value })),
            client_request_id: e.client_request_id,
          },
        }}
      />
    </>
  );
}
