"use client";

// «Exportar» el brief (decisión 135): un solo botón que pregunta el formato (PDF, Word o JPG) y qué logos
// van en la cabecera. El PDF y el JPG salen de la hoja del brief; el Word se arma en el servidor.

import { useRef, useState } from "react";
import { exportBriefDocx, type Recommendation } from "@/app/actions/brief-ia";
import { playTap } from "@/components/operacion/pieza";
import { EXPORT_FORMATS, MAX_CUSTOM_LOGO_BYTES, customLogoStorageKey, type ExportFormat, type ExportLogo } from "@mando/core/brief-export";

function download(file: { name: string; base64: string; mime: string }) {
  const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("No se pudo leer el logo."));
    r.readAsDataURL(file);
  });
}

export function BriefExport({
  eventId,
  logos,
  word,
  buttonClassName = "revision-accion",
}: {
  eventId: string;
  /** Logos disponibles: la productora y las marcas del evento que tienen logo. */
  logos: ExportLogo[];
  /** Lo que va en el Word: el brief tal como está en pantalla. */
  word: { brief: string; synopsis: string; recommendations?: Recommendation[]; documents?: string[] };
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [chosen, setChosen] = useState<string[]>(() => logos.map((l) => l.key));
  const [custom, setCustom] = useState<{ name: string; dataUrl: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function attach(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) return setError("El logo tiene que ser una imagen PNG o JPG.");
    if (file.size > MAX_CUSTOM_LOGO_BYTES) return setError("El logo pesa más de 2 MB. Usa una versión más liviana.");
    try {
      setCustom({ name: file.name, dataUrl: await readDataUrl(file) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo leer el logo.");
    }
  }

  async function run() {
    playTap("up");
    setError(null);
    setNote(null);
    if (format === "word") {
      setBusy(true);
      try {
        const r = await exportBriefDocx({ eventId, ...word, logos: chosen, customLogo: custom?.dataUrl ?? null });
        if (!r.ok) return setError(r.error);
        download(r);
        setNote(
          "Listo: el brief en Word se descargó." +
            (r.skippedLogos ? " Algún logo no entró porque no es PNG ni JPG; súbelo en ese formato si lo necesitas." : ""),
        );
      } catch {
        setError("Algo falló. Intenta de nuevo.");
      } finally {
        setBusy(false);
      }
      return;
    }
    // PDF y JPG: la hoja del brief se abre en otra pestaña con los logos elegidos.
    try {
      if (custom) localStorage.setItem(customLogoStorageKey(eventId), custom.dataUrl);
    } catch {
      // Sin almacenamiento del navegador, la hoja sale sin el logo adjuntado.
    }
    const params = new URLSearchParams({ logos: chosen.join(","), auto: format });
    if (custom) params.set("propio", "1");
    window.open(`/panel/${eventId}/brief?${params}`, "_blank");
    setNote(format === "pdf" ? "Se abrió la hoja del brief: elige «Guardar como PDF»." : "Se abrió la hoja del brief: el JPG se descarga en unos segundos.");
  }

  const label = EXPORT_FORMATS.find((f) => f.clave === format)?.nombre ?? "PDF";

  return (
    <div className="grid gap-2">
      <button
        type="button"
        className={buttonClassName}
        aria-expanded={open}
        onClick={() => {
          playTap("up");
          setOpen((v) => !v);
        }}
      >
        Exportar
      </button>
      {open && (
        <div className="exportar" role="group" aria-label="Opciones para exportar el brief">
          <p className="exportar-titulo">¿En qué formato?</p>
          <div className="exportar-formatos">
            {EXPORT_FORMATS.map((f) => (
              <label key={f.clave} className="exportar-formato" data-activo={format === f.clave || undefined}>
                <input type="radio" name={`formato-${eventId}`} value={f.clave} checked={format === f.clave} onChange={() => setFormat(f.clave)} className="sr-only" />
                <strong>{f.nombre}</strong>
                <span>{f.detalle}</span>
              </label>
            ))}
          </div>

          <p className="exportar-titulo">Logo en la cabecera</p>
          {logos.map((l) => (
            <label key={l.key} className="exportar-logo">
              <input
                type="checkbox"
                className="size-5"
                checked={chosen.includes(l.key)}
                onChange={(e) => setChosen((c) => (e.target.checked ? [...c, l.key] : c.filter((k) => k !== l.key)))}
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={l.url} alt="" />
              <span>{l.label}</span>
            </label>
          ))}
          {custom ? (
            <div className="exportar-logo">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={custom.dataUrl} alt="" />
              <span className="min-w-0 flex-1 truncate">{custom.name}</span>
              <button type="button" className="underline underline-offset-4" onClick={() => setCustom(null)}>
                Quitar
              </button>
            </div>
          ) : (
            <button type="button" className="leer-brief" onClick={() => fileInput.current?.click()}>
              Adjuntar un logo (PNG o JPG)
            </button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            onChange={(e) => {
              void attach(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <p className="text-xs text-ink-muted">
            {logos.length === 0 && "Ni tu productora ni las marcas del evento tienen logo cargado. "}
            El logo adjuntado se usa solo en esta exportación.
            {format !== "word" && " El PDF y el JPG salen con el último brief guardado."}
          </p>

          <button type="button" className="revision-accion" disabled={busy} onClick={run}>
            {busy ? `Armando el ${label}…` : `Exportar en ${label}`}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="border border-critical/40 bg-critical/10 px-3 py-2 text-sm">
          {error}
        </p>
      )}
      {note && <p className="text-sm text-ink-muted">{note}</p>}
    </div>
  );
}
