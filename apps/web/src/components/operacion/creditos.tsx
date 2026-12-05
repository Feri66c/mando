"use client";

import "./equipo.css";
import { useState, type CSSProperties } from "react";
import type { CreditSection } from "@mando/core/credits";
import { buttonPrimary, buttonSecondary } from "./ui";

export type CreditBrand = { id: string; name: string; logoUrl: string | null };

/** Lo que se lee en la rueda y en la hoja del PDF: título, cada sección con su gente, marcas y gracias. */
function Rueda({ eventName, when, venue, sections, brands, tonos }: Omit<Props, "seconds" | "shareText">) {
  return (
    <>
      <p className="creditos-presenta">MANDO presenta</p>
      <p className="creditos-titulo">{eventName}</p>
      {when && <p className="creditos-fecha">{when}</p>}
      {venue && <p className="mt-1 text-base text-ink-muted">{venue}</p>}
      {sections.map((s) => (
        <section key={s.key} className="creditos-seccion" style={tonos[s.key] ? ({ "--tono-area": tonos[s.key] } as CSSProperties) : undefined}>
          <h2 className="creditos-seccion-titulo">{s.title}</h2>
          {s.people.map((p) => (
            <div key={p.profileId} className="creditos-persona">
              <p className="creditos-cargo">{p.cargo}</p>
              <p className="creditos-nombre">{p.fullName}</p>
            </div>
          ))}
        </section>
      ))}
      {brands.length > 0 && (
        <div className="creditos-marcas" aria-label="Para">
          {brands.map((b) =>
            b.logoUrl ? (
              // Logo del cubo privado, con enlace firmado.
              // eslint-disable-next-line @next/next/no-img-element
              <img key={b.id} src={b.logoUrl} alt={b.name} />
            ) : (
              <span key={b.id}>{b.name}</span>
            ),
          )}
        </div>
      )}
      <p className="creditos-gracias">Gracias, equipo.</p>
      <p className="creditos-firma">Hecho con MANDO</p>
    </>
  );
}

type Props = {
  eventName: string;
  when: string;
  venue: string | null;
  sections: CreditSection[];
  brands: CreditBrand[];
  /** Color de cada sección de área, por su clave. */
  tonos: Record<string, string>;
  seconds: number;
  shareText: string;
};

/**
 * Créditos de cierre (decisión 144): la rueda sube lenta como al final de una película. Tocar la pantalla pausa
 * o sigue; «Desde el inicio» la vuelve a correr. «Guardar como PDF» imprime la hoja quieta y «Compartir por
 * WhatsApp» manda el texto. Con «reducir movimiento» se lee quieta, deslizando.
 */
export function Creditos(props: Props) {
  const [run, setRun] = useState(0); // 0: quieta; cada número nuevo vuelve a correr la rueda desde abajo
  const [paused, setPaused] = useState(false);
  const rolling = run > 0;
  const start = () => {
    setPaused(false);
    setRun((n) => n + 1);
  };

  return (
    <>
      <div className="creditos-pantalla">
        <div
          key={run}
          className="creditos-escenario"
          data-rodando={rolling ? "" : undefined}
          data-pausa={rolling && paused ? "" : undefined}
          style={{ "--duracion": `${props.seconds}s` } as CSSProperties}
          onClick={() => rolling && setPaused((p) => !p)}
          onAnimationEnd={() => setRun(0)}
          role="region"
          aria-label="Créditos del evento"
        >
          <div className="creditos-rueda">
            <Rueda {...props} />
          </div>
          {rolling && <p className="creditos-pista" aria-live="polite">{paused ? "En pausa · toca para seguir" : "Toca para pausar"}</p>}
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button type="button" onClick={start} className={buttonPrimary}>
            {rolling ? "↺ Desde el inicio" : "▶ Correr los créditos"}
          </button>
          <a href={`https://wa.me/?text=${encodeURIComponent(props.shareText)}`} target="_blank" rel="noreferrer" className={buttonSecondary}>
            Compartir por WhatsApp
          </a>
          <button type="button" onClick={() => window.print()} className={`${buttonSecondary} sm:col-span-2`}>
            Guardar como PDF
          </button>
        </div>
      </div>

      <div className="creditos-hoja">
        <Rueda {...props} />
      </div>
    </>
  );
}
