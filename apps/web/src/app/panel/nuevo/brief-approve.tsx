"use client";

import { useState } from "react";
import { playTap } from "@/components/operacion/pieza";
import { inputClass } from "@/components/operacion/ui";
import { customModule } from "@mando/core/custom-event";
import { BRIEF_SECTIONS, composeBrief, type BriefSection } from "@mando/core/brief-approval";

export type OrganizedBrief = {
  source: "ia" | "palabras";
  name: string;
  sections: BriefSection[];
  hits: { clave: string; palabra: string }[];
  note?: string;
};

const moduleName = (k: string) => customModule(k)?.nombre ?? k;

/**
 * Vista previa del brief ordenado por la IA (decisión 130): cada sección se edita aquí,
 * los componentes se marcan o desmarcan, y con «Aprobar el brief» queda listo para crear el evento.
 */
export function BriefApprove({
  result,
  typeName,
  onTypeName,
  selected,
  onToggle,
  onApprove,
  onDiscard,
}: {
  result: OrganizedBrief;
  typeName: string;
  onTypeName: (v: string) => void;
  selected: ReadonlySet<string>;
  onToggle: (key: string) => void;
  onApprove: (brief: string) => void;
  onDiscard: () => void;
}) {
  // Todas las secciones se muestran: las que la IA no llenó quedan vacías para completarlas a mano.
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(BRIEF_SECTIONS.map((s) => [s.clave, result.sections.find((x) => x.clave === s.clave)?.texto ?? ""])),
  );
  const [name, setName] = useState(typeName.trim() ? typeName : result.name);
  const sections: BriefSection[] = BRIEF_SECTIONS.map((s) => ({ clave: s.clave, titulo: s.titulo, texto: texts[s.clave] ?? "" }));
  const composed = composeBrief(sections);
  const empty = composed.trim().length === 0;

  return (
    <section aria-label="Vista previa del brief" className="aprobar-brief">
      <div>
        <p className="bloque-titulo">Así quedó tu brief</p>
        <p className="mt-1 text-sm text-ink-muted">
          {result.source === "ia"
            ? "La IA de MANDO lo ordenó. Corrige lo que haga falta y apruébalo: recién entonces se crea el evento."
            : "Revisa y ordena tu brief aquí. Al aprobarlo se puede crear el evento."}
        </p>
        {result.note && <p className="mt-1 text-sm text-ink-muted">{result.note}</p>}
      </div>

      <label className="block">
        <span className="aprobar-brief-titulo">Nombre del evento</span>
        <input
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ejemplo: Lanzamiento de producto en Jockey Plaza"
          className={`${inputClass} mt-1 text-base`}
        />
      </label>

      {BRIEF_SECTIONS.map((s) => (
        <label key={s.clave} className="block">
          <span className="aprobar-brief-titulo">{s.titulo}</span>
          <textarea
            rows={Math.min(8, Math.max(2, (texts[s.clave] ?? "").split("\n").length + 1))}
            value={texts[s.clave] ?? ""}
            onChange={(e) => setTexts((prev) => ({ ...prev, [s.clave]: e.target.value }))}
            placeholder={`${s.pista} (vacío si no aplica)`}
            className={`${inputClass} mt-1 py-2 text-base`}
          />
        </label>
      ))}

      {result.hits.length > 0 && (
        <div>
          <span className="aprobar-brief-titulo">Componentes que pide el brief</span>
          <ul className="aprobar-brief-componentes">
            {result.hits.map((h) => {
              const on = selected.has(h.clave);
              return (
                <li key={h.clave}>
                  <button
                    type="button"
                    aria-pressed={on}
                    data-on={on ? "" : undefined}
                    onClick={() => {
                      playTap(on ? "down" : "up");
                      onToggle(h.clave);
                    }}
                  >
                    <span className="font-semibold">{moduleName(h.clave)}</span>
                    {h.palabra && <span className="block text-xs text-ink-muted">{h.palabra}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-1 text-xs text-ink-muted">Toca para quitar o volver a marcar. Abajo puedes sumar otros.</p>
        </div>
      )}

      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button
          type="button"
          className="aprobar-brief-si"
          disabled={empty}
          onClick={() => {
            playTap("up");
            if (name.trim()) onTypeName(name.trim());
            onApprove(composed);
          }}
        >
          Aprobar el brief
        </button>
        <button
          type="button"
          className="revision-accion"
          onClick={() => {
            playTap("down");
            onDiscard();
          }}
        >
          Cerrar
        </button>
      </div>
    </section>
  );
}
