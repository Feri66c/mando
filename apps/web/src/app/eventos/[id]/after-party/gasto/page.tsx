import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getEventContext } from "@/lib/data";
import { getApSummary, getClientRequests, getEventOrg, getProviders } from "@/lib/after-party";
import { PageTitle } from "@/components/operacion/ui";
import { ExpenseForm } from "@/components/after-party/expense-form";

export const metadata: Metadata = { title: "Nuevo gasto" };

export default async function NewExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  const s = await getApSummary(id);
  if (!ctx || !s.open) notFound();
  if (s.status === "cerrado") redirect(`/eventos/${id}/after-party`);
  const org = await getEventOrg(id);
  const [providers, requests] = await Promise.all([getProviders(id, org), getClientRequests(id)]);
  return (
    <>
      <PageTitle>Nuevo gasto</PageTitle>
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
      />
    </>
  );
}
