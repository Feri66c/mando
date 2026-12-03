"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ItemStatus } from "@mando/core/labels";
import { StatusChip } from "./ui";

export type StageCard = { id: string; title: string; when: string; status: ItemStatus };

/**
 * Etapas del evento como tarjetas que se deslizan con el dedo (pedido de Fer).
 * El título cuenta «Etapa X de N» según la tarjeta que está a la vista, los tramos llevan a cada una
 * y cada tarjeta abre el Modo En Vivo en esa etapa.
 */
export function StagesCarousel({ stages, currentId, base }: { stages: StageCard[]; currentId: string | null; base: string }) {
  const doneCount = stages.filter((s) => s.status === "done").length;
  const start = Math.max(0, currentId ? stages.findIndex((s) => s.id === currentId) : Math.min(doneCount, stages.length - 1));
  const [shown, setShown] = useState(start);
  const rail = useRef<HTMLDivElement>(null);

  function goTo(i: number, smooth = true) {
    const box = rail.current;
    const el = box?.children[i] as HTMLElement | undefined;
    if (box && el) box.scrollTo({ left: el.offsetLeft - 16, behavior: smooth ? "smooth" : "auto" });
  }

  // Al abrir, la tarjeta de la etapa en curso queda a la vista.
  useEffect(() => {
    const box = rail.current;
    const el = box?.children[start] as HTMLElement | undefined;
    if (box && el) box.scrollTo({ left: el.offsetLeft - 16 });
  }, [start]);

  function onScroll() {
    const box = rail.current;
    if (!box) return;
    const width = (box.children[0] as HTMLElement | undefined)?.offsetWidth ?? box.clientWidth;
    const i = Math.round(box.scrollLeft / (width + 10));
    setShown(Math.max(0, Math.min(stages.length - 1, i)));
  }

  if (stages.length === 0) {
    return (
      <section aria-label="Avance del evento">
        <p className="font-display text-xl font-bold uppercase tracking-[0.06em] text-ice-300">Sin hoja de ruta</p>
      </section>
    );
  }

  return (
    <section aria-label="Etapas del evento">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-xl font-bold uppercase tracking-[0.06em] text-ice-300" aria-live="polite">
          Etapa <span className="luz-blanca font-mono text-2xl">{shown + 1}</span> de {stages.length}
        </p>
        {stages.length > 1 && <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-muted">Desliza ⟷</p>}
      </div>
      <div className="mt-2.5 flex gap-[3px]">
        {stages.map((s, i) => (
          <button
            key={s.id}
            type="button"
            onClick={() => goTo(i)}
            aria-label={`Ver etapa ${i + 1}: ${s.title}`}
            className="tramo min-h-3 cursor-pointer outline-offset-4"
            data-estado={s.status === "done" ? "hecho" : s.id === currentId ? "ahora" : "falta"}
            style={i === shown ? { outline: "2px solid var(--ice-300)" } : undefined}
          />
        ))}
      </div>
      <div
        ref={rail}
        onScroll={onScroll}
        className="relative -mx-4 mt-3 flex snap-x snap-mandatory gap-2.5 overflow-x-auto scroll-px-4 px-4 pb-2 [scrollbar-width:none]"
      >
        {stages.map((s, i) => (
          <Link
            key={s.id}
            href={`${base}/en-vivo?etapa=${s.id}`}
            className={`corte flex w-[82%] shrink-0 snap-start flex-col bg-surface-100 p-4 ${s.id === currentId ? "border border-gold-300/70" : ""}`}
          >
            <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-gold-300">
              Etapa {i + 1} de {stages.length}
              {s.id === currentId ? " · ahora" : ""}
            </span>
            <span className="mt-1.5 line-clamp-2 font-display text-[22px] font-bold leading-[1.08]">{s.title}</span>
            <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="font-mono text-[15px]">{s.when}</span>
              <StatusChip status={s.status} />
            </span>
            <span className="mt-3 text-sm font-medium text-ice-300">Abrir en Modo En Vivo ›</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
