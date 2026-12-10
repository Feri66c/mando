import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { AP_ROLE_HINT, AP_ROLE_LABEL } from "@mando/core/after-party";
import { getEventContext } from "@/lib/data";
import { getApSummary, getEventOrg, getOrgPeople } from "@/lib/after-party";
import { PageTitle } from "@/components/operacion/ui";
import { Avatar } from "@/components/after-party/ui";
import { AddMember, FreelanceLink, MemberRole } from "@/components/after-party/forms";

export const metadata: Metadata = { title: "Quién está en el After Party" };

export default async function ApTeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  const s = await getApSummary(id);
  if (!ctx || !s.open) notFound();
  const approver = s.role === "aprueba" && s.status === "abierto";
  const org = approver ? await getEventOrg(id) : null;
  const inside = new Set(s.members.map((m) => m.profile).filter(Boolean));
  const people = org ? (await getOrgPeople(org)).filter((p) => !inside.has(p.id)) : [];
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host") ?? ""}`;
  return (
    <>
      <PageTitle>Quién está y qué ve</PageTitle>
      <p className="mt-1 text-sm text-ink-muted">El After Party es privado: solo entra quien invitas. El cliente nunca entra; recibe su informe final.</p>
      <ul className="mt-3 grid gap-2">
        {s.members.map((m, i) => (
          <li key={m.id} className={`rounded-card bg-surface-100 p-3 ${m.active ? "" : "opacity-50"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2">
                <Avatar name={m.name} kind={m.kind} seed={i} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{m.name}</span>
                  <span className="block text-sm text-ink-muted">
                    {m.kind === "empresa"
                      ? "La empresa: paga con su cuenta o tarjeta"
                      : m.kind === "cliente"
                        ? "Fuera: solo recibe su informe y paga lo reembolsable"
                        : m.profile
                          ? (m.role && AP_ROLE_HINT[m.role]) || ""
                          : "Freelance sin cuenta: solo ve su saldo con su enlace"}
                  </span>
                </span>
              </span>
              {m.role && <span className="shrink-0 border border-gold-500 px-2 py-0.5 text-xs font-bold text-gold-300">{AP_ROLE_LABEL[m.role]}</span>}
            </div>
            {approver && m.kind === "persona" && m.profile && <MemberRole memberId={m.id} role={m.role ?? "registra"} active={m.active} />}
            {approver && m.token && <FreelanceLink url={`${origin}/after-party/${m.token}`} phone={m.phone} name={m.name} />}
          </li>
        ))}
      </ul>
      {approver && (
        <section className="mt-6 rounded-card bg-surface-100 p-4">
          <h2 className="etiqueta-mando mb-3 text-ice-300">Invitar al After Party</h2>
          <AddMember eventId={id} people={people} />
        </section>
      )}
    </>
  );
}
