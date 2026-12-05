import { helpFor } from "@mando/core/help";

/**
 * Ayuda profesional debajo de cada ítem técnico o documento (decisión 143):
 * qué significa siempre a la vista; qué adjuntar y un ejemplo al tocar «Cómo llenarlo».
 */
export function ItemAyuda({ title, category }: { title: string; category?: string | null }) {
  const help = helpFor(title, category);
  if (!help) return null;
  return (
    <div className="ayuda mt-2">
      <p className="text-[15px] leading-snug text-ink-muted">{help.que_es}</p>
      <details className="group mt-1">
        <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-2 font-mono text-[13px] font-semibold uppercase tracking-wider text-ice-300 [&::-webkit-details-marker]:hidden">
          <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">
            ▸
          </span>
          Cómo llenarlo · ejemplo
        </summary>
        <div className="mb-1 grid gap-2 border-l-2 border-ice-300/40 pl-3 text-[15px] leading-snug">
          <p>
            <strong className="text-ink">Qué adjuntar.</strong> <span className="text-ink-muted">{help.adjunta}</span>
          </p>
          <p>
            <strong className="text-ink">Ejemplo.</strong> <span className="text-ink-muted italic">{help.ejemplo}</span>
          </p>
        </div>
      </details>
    </div>
  );
}
