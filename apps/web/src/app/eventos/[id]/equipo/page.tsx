import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NodoEquipo, Organigrama, estiloArea } from "@/components/operacion/equipo";
import { Empty, PageTitle, buttonPrimary, buttonGhost } from "@/components/operacion/ui";
import { areaSummary, commandTree, seesAll } from "@mando/core/command";
import { getCommandChain, getEventContext, getFaces } from "@/lib/data";

export const metadata: Metadata = { title: "Equipo" };

/**
 * Equipo (decisión 145): el organigrama vivo del evento. Quién responde a quién, con cara, cargo y área.
 * Se arma con la cadena de mando que la base ya filtró: un submando solo ve a su mando, a sí mismo y a los suyos.
 * Dos vistas: por jerarquía (el árbol) y por área.
 */
export default async function TeamPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ vista?: string }> }) {
  const { id } = await params;
  const { vista } = await searchParams;
  const ctx = await getEventContext(id);
  if (!ctx || !ctx.isTeam) notFound();
  const { event, user } = ctx;
  const chain = await getCommandChain(id).catch(() => []);
  const faces = await getFaces(chain.map((m) => m.profileId)).catch(() => ({}) as Record<string, string>);
  const tree = commandTree(chain);
  const full = seesAll(event.role, event.visibility);
  const byArea = vista === "area";
  const summary = areaSummary(chain);
  const canCommand = event.status !== "closed" && (event.role === "backend" || (full && event.level === 2));
  const base = `/eventos/${id}/equipo`;

  // Vista por área: las áreas en orden, y dentro de cada una la jerarquía (nivel y nombre).
  const groups = summary.map((s) => ({
    area: s.area,
    people: tree.filter((n) => (n.areaName ?? "Sin área") === s.area).sort((a, b) => (a.level ?? 9) - (b.level ?? 9) || a.fullName.localeCompare(b.fullName, "es")),
  }));

  return (
    <>
      <PageTitle>Equipo</PageTitle>
      <p className="mb-4 mt-1 text-base text-ink-muted">
        {full ? "Quién responde a quién en este evento. Se actualiza solo cuando cambia la cadena de mando." : "Tu mando, tú y tu gente en este evento."}
      </p>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-baseline gap-2">
          <span className="font-mono text-[40px] font-semibold leading-none text-gold-300">{chain.length}</span>
          <span className="text-lg font-semibold">{chain.length === 1 ? "persona" : "personas"}</span>
        </p>
        <nav aria-label="Cómo ver el equipo" className="org-vistas">
          <Link href={base} aria-current={!byArea ? "page" : undefined}>Jerarquía</Link>
          <Link href={`${base}?vista=area`} aria-current={byArea ? "page" : undefined}>Por área</Link>
        </nav>
      </div>

      {summary.length > 0 && (
        <ul aria-label="Personas por área" className="org-resumen mb-5">
          {summary.map((s) => (
            <li key={s.area} className="org-chip" style={estiloArea(s.area === "Sin área" ? null : s.area)}>
              <i aria-hidden />
              {s.area} <b>{s.count}</b>
            </li>
          ))}
        </ul>
      )}

      {chain.length === 0 ? (
        <Empty>Todavía no hay nadie en la cadena de mando de este evento.</Empty>
      ) : byArea ? (
        <div className="org-areas">
          {groups.map((g) => (
            <section key={g.area} aria-label={g.area} style={estiloArea(g.area === "Sin área" ? null : g.area)}>
              <h2 className="org-area-titulo">
                <i aria-hidden />
                {g.area}
                <span>{g.people.length}</span>
              </h2>
              <ul className="grid gap-2">
                {g.people.map((n, i) => (
                  <li key={n.profileId}>
                    <NodoEquipo node={n} face={faces[n.profileId]} me={n.profileId === user.id} index={i} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <Organigrama tree={tree} faces={faces} userId={user.id} />
      )}

      <div className="mt-7 grid gap-2 sm:grid-cols-2">
        <Link href={`/eventos/${id}/creditos`} className={buttonPrimary}>
          🎬 Ver los créditos
        </Link>
        <Link href={`/eventos/${id}/mando`} className={buttonGhost}>
          {canCommand ? "Editar la cadena de mando" : "Ver la cadena de mando"}
        </Link>
      </div>
      <p className="mt-3 flex items-center gap-2 text-sm text-ink-muted">
        <span aria-hidden className="inline-block size-2 rounded-full bg-[#1cf2a0]" /> Activo
        <span aria-hidden className="ml-3 inline-block size-2 rounded-full bg-[#ffc400]" /> Aún no entra al evento
      </p>
    </>
  );
}
