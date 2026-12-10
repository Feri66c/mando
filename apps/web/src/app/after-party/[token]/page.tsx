import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Logo } from "@/components/brand";
import { createClient } from "@/lib/supabase/server";
import { balanceWords, soles } from "@mando/core/after-party";

export const metadata: Metadata = { title: "Tu saldo", robots: { index: false, follow: false } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type View = {
  name: string;
  event: string;
  status: string;
  balance: number;
  suggestions: { from_name: string; to_name: string; amount: number; from: string }[];
  expenses: { number: number; category: string; amount: number; status: string; paid_by_me: boolean; my_share: number | null }[];
};

/** Enlace privado del freelance sin cuenta (decisión 151): solo su saldo y lo que le toca. */
export default async function FreelanceBalancePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!UUID.test(token)) notFound();
  const supabase = await createClient();
  if (!supabase) notFound();
  const { data } = await supabase.rpc("ap_member_view", { p_token: token });
  const v = data as View | null;
  if (!v) notFound();
  const balance = Number(v.balance);
  return (
    <div className="tema-operacion flex min-h-dvh flex-col">
      <header className="mx-auto w-full max-w-md px-5 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <Logo className="h-9 w-auto" />
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-5 pb-8 pt-6">
        <p className="font-display text-sm font-bold uppercase tracking-[0.14em] text-gold-300">After Party · {v.event}</p>
        <h1 className="mt-2 font-display text-3xl font-bold">Hola, {v.name.split(" ")[0]}</h1>
        <div className="mt-4 rounded-card bg-surface-100 p-4">
          <p className="text-sm text-ink-muted">Tu saldo</p>
          <p className={`font-mono text-3xl font-semibold ${balance > 0 ? "text-ok" : balance < 0 ? "text-[#ff8a1f]" : ""}`}>{balanceWords(balance)}</p>
          {v.status === "cerrado" && <p className="mt-1 text-sm text-ok">Las cuentas del evento ya se cerraron.</p>}
        </div>
        {v.suggestions.length > 0 && (
          <ul className="mt-3 grid gap-2">
            {v.suggestions.map((s, i) => (
              <li key={i} className="rounded-card bg-surface-100 p-3">
                {s.from_name} le paga a {s.to_name}: <span className="font-mono">{soles(s.amount)}</span>
              </li>
            ))}
          </ul>
        )}
        <h2 className="etiqueta-mando mb-2 mt-6 text-ice-300">Tus gastos</h2>
        <ul className="grid gap-2">
          {v.expenses.map((e) => (
            <li key={e.number} className="flex justify-between gap-2 rounded-card bg-surface-100 p-3 text-sm">
              <span>
                #{String(e.number).padStart(3, "0")} {e.category}
                <span className="block text-ink-muted">
                  {e.paid_by_me ? "Lo pagaste tú" : "Repartido contigo"} · {e.status === "aprobado" ? "aprobado" : "por aprobar"}
                </span>
              </span>
              <span className="text-right font-mono">
                {soles(e.amount)}
                {e.my_share ? <span className="block text-ink-muted">tu parte {soles(e.my_share)}</span> : null}
              </span>
            </li>
          ))}
          {v.expenses.length === 0 && <li className="text-sm text-ink-muted">Aún no hay gastos a tu nombre.</li>}
        </ul>
        <p className="mt-6 text-xs text-ink-muted">MANDO no mueve dinero: solo registra lo que se paga por fuera. Este enlace es solo tuyo.</p>
      </main>
    </div>
  );
}
