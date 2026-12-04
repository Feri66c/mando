"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { customLogoStorageKey } from "@mando/core/brief-export";

/** Espera a que carguen las imágenes de la hoja (logos, mapa), sin pasar de unos segundos. */
async function imagesReady(root: HTMLElement, maxMs = 5000) {
  const pending = [...root.querySelectorAll("img")].filter((img) => !img.complete);
  await Promise.race([
    Promise.all(
      pending.map(
        (img) =>
          new Promise((done) => {
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
          }),
      ),
    ),
    new Promise((done) => setTimeout(done, maxMs)),
  ]);
}

/** Baja la hoja del brief como imagen JPG (decisión 135), para mandarla por WhatsApp. */
async function downloadJpg() {
  const sheet = document.querySelector<HTMLElement>(".hoja");
  if (!sheet) throw new Error("No se encontró la hoja del brief.");
  await imagesReady(sheet);
  const { toJpeg } = await import("html-to-image");
  const url = await toJpeg(sheet, {
    quality: 0.92,
    pixelRatio: 2,
    backgroundColor: "#ffffff",
    // Un logo o un mapa que no se pueda copiar queda en blanco en vez de romper la imagen.
    imagePlaceholder: "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==",
  });
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(document.title || "Brief").replace(/[\\/:*?"<>|]+/g, " ").trim()}.jpg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** El logo adjuntado al exportar: vive solo en este navegador, no se sube a ninguna parte. */
export function CustomLogo({ eventId }: { eventId: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    try {
      // Se lee una vez al abrir la hoja; el valor vive en el navegador, fuera de React.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSrc(localStorage.getItem(customLogoStorageKey(eventId)));
    } catch {
      setSrc(null);
    }
  }, [eventId]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="Logo adjuntado" /> : null;
}

/** Barra del brief: guardar como PDF, bajar en JPG o imprimir. No sale en el papel. */
export function PrintBar({ backHref, auto = null }: { backHref: string; auto?: "pdf" | "jpg" | null }) {
  const [tip, setTip] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  function pdf() {
    setTip(true);
    setTimeout(() => window.print(), 50);
  }

  async function jpg() {
    setBusy(true);
    setError(null);
    try {
      await downloadJpg();
    } catch {
      setError("No se pudo armar el JPG. Intenta de nuevo o usa «Guardar como PDF».");
    } finally {
      setBusy(false);
    }
  }

  // Llegó desde «Exportar»: la hoja se guarda sola en el formato elegido.
  useEffect(() => {
    if (!auto || started.current) return;
    started.current = true;
    const sheet = document.querySelector<HTMLElement>(".hoja");
    void (sheet ? imagesReady(sheet) : Promise.resolve()).then(() => (auto === "pdf" ? pdf() : jpg()));
  }, [auto]);

  return (
    <div className="hoja-barra no-imprimir">
      <Link href={backHref} className="hoja-volver">
        ← Volver al panel
      </Link>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="hoja-boton hoja-boton-oro boton-vivo" onClick={pdf}>
          Guardar como PDF
        </button>
        <button type="button" className="hoja-boton" disabled={busy} onClick={jpg}>
          {busy ? "Armando el JPG…" : "Bajar en JPG"}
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
      {error && <p className="hoja-tip">{error}</p>}
    </div>
  );
}
