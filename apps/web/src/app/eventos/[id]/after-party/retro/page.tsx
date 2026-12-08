import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RETRO_QUESTIONS } from "@mando/core/after-party";
import { formatTime } from "@mando/core/time";
import { getEventContext } from "@/lib/data";
import { getApSummary, getNames, getRetro } from "@/lib/after-party";
import { PageTitle } from "@/components/operacion/ui";
import { RetroQuestion } from "@/components/after-party/forms";

export const metadata: Metadata = { title: "Retro del equipo" };

export default async function RetroPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getEventContext(id);
  const s = await getApSummary(id);
  if (!ctx || !s.open) notFound();
  const tz = ctx.event.timezone;
  const r = await getRetro(id, ctx.user.id);
  const options = [
    ...r.moments.map((m) => ({ value: `m:${m.id}`, label: `${m.opened_at ? formatTime(m.opened_at, tz) + " " : ""}${m.title}` })),
    ...r.alerts.map((a) => ({ value: `a:${a.id}`, label: `${formatTime(a.raised_at, tz)} Alerta ${a.level}: ${a.title}` })),
  ];
  const labelOf = Object.fromEntries(options.map((o) => [o.value, o.label]));
  const names = await getNames(r.others.map((o) => o.profile_id));
  const open = s.status === "abierto";
  return (
    <>
      <PageTitle>Retro del equipo</PageTitle>
      <p className="mt-1 text-sm text-ink-muted">Tres preguntas al cerrar, enlazadas a los momentos críticos de la bitácora.</p>
      <div className="mt-3 grid gap-3">
        {([1, 2, 3] as const).map((q) => {
          const a = r.mine.find((x) => x.question === q);
          return open ? (
            <RetroQuestion
              key={q}
              eventId={id}
              question={q}
              answer={a?.answer ?? ""}
              linked={[...(a?.moment_ids ?? []).map((m) => `m:${m}`), ...(a?.alert_ids ?? []).map((x) => `a:${x}`)]}
              options={options}
            />
          ) : (
            <div key={q} className="rounded-card bg-surface-100 p-4">
              <p className="font-display text-lg font-bold">
                {q}. {RETRO_QUESTIONS[q - 1]}
              </p>
              <p className="mt-1">{a?.answer ?? "Sin respuesta."}</p>
            </div>
          );
        })}
      </div>
      {s.role === "aprueba" && r.others.length > 0 && (
        <section className="mt-6">
          <h2 className="etiqueta-mando mb-2 text-ice-300">Lo que respondió el equipo</h2>
          <ul className="grid gap-2">
            {r.others
              .sort((a, b) => a.question - b.question)
              .map((o) => (
                <li key={`${o.profile_id}-${o.question}`} className="rounded-card bg-surface-100 p-3 text-sm">
                  <p className="text-ink-muted">
                    {names[o.profile_id]} · {RETRO_QUESTIONS[o.question - 1]}
                  </p>
                  <p className="mt-1">{o.answer}</p>
                  {[...o.moment_ids.map((m) => `m:${m}`), ...o.alert_ids.map((x) => `a:${x}`)].map((k) => (
                    <p key={k} className="text-xs text-ice-300">
                      ↳ {labelOf[k] ?? "Momento de la bitácora"}
                    </p>
                  ))}
                </li>
              ))}
          </ul>
        </section>
      )}
    </>
  );
}
