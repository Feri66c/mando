"use client";

import Link from "next/link";
import { useState } from "react";

/** Barra del brief en PDF: guardar como PDF o imprimir. No sale en el papel. */
export function PrintBar({ backHref }: { backHref: string }) {
  const [tip, setTip] = useState(false);
  return (
    <div className="hoja-barra no-imprimir">
      <Link href={backHref} className="hoja-volver">
        ← Volver al panel
      </Link>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="hoja-boton hoja-boton-oro boton-vivo"
          onClick={() => {
            setTip(true);
            setTimeout(() => window.print(), 50);
          }}
        >
          Guardar como PDF
        </button>
        <button type="button" className="hoja-boton" onClick={() => window.print()}>
          Imprimir
        </button>
      </div>
      {tip && (
        <p className="hoja-tip">
          En la ventana que se abre, elige «Guardar como PDF» como destino. En el iPhone: toca Compartir y luego «Guardar en Archivos» o WhatsApp.
        </p>
      )}
    </div>
  );
}
