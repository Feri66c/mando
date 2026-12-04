"use client";

// «Imprimir» de cada componente (decisión 128). Lo decide el backend antes de dar el mando:
// apagado, solo el backend imprime o exporta lo de ese componente; encendido, quien lo vea tiene el botón de imprimir.

import { playTap } from "@/components/operacion/pieza";

export function PrinterIcon({ off = false }: { off?: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 9V3h10v6" />
      <rect x="3" y="9" width="18" height="8" rx="2" />
      <path d="M7 14h10v7H7z" />
      {off && <path d="M2 2l20 20" />}
    </svg>
  );
}

/** El botón a la derecha de cada componente: «Imprimir: Sí» o «Imprimir: No». */
export function PrintSwitch({
  name,
  on,
  onToggle,
  disabled,
  hint,
}: {
  /** Nombre del componente, para quien usa lector de pantalla. */
  name: string;
  on: boolean;
  onToggle: () => void;
  disabled?: boolean;
  /** Por qué está apagado sin poder tocarse (por ejemplo, el componente no está marcado). */
  hint?: string;
}) {
  return (
    <button
      type="button"
      className="imprimir-switch"
      data-on={on ? "" : undefined}
      aria-pressed={on}
      aria-label={`Imprimir ${name}: ${on ? "sí, quien lo vea lo puede imprimir" : "no, solo el backend"}`}
      title={hint ?? (on ? "Quien lo vea lo puede imprimir o exportar" : "Solo el backend lo imprime o exporta")}
      disabled={disabled}
      onClick={() => {
        playTap(on ? "down" : "up");
        onToggle();
      }}
    >
      <PrinterIcon off={!on} />
      <span className="imprimir-switch-texto">{on ? "Imprime" : "Privado"}</span>
    </button>
  );
}

/** Botón de imprimir de una pantalla, para quien tiene el permiso. Lo que no se puede imprimir no sale en el papel. */
export function PrintButton({ label = "Imprimir", className }: { label?: string; className?: string }) {
  return (
    <button
      type="button"
      className={`${className ?? ""} no-imprimir inline-flex items-center gap-2`}
      onClick={() => {
        playTap("up");
        window.print();
      }}
    >
      <PrinterIcon />
      {label}
    </button>
  );
}
