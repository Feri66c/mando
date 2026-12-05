"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { annulDocumentAction, signDocumentAction } from "@/app/actions/documentos";
import { SignaturePad } from "./signature-pad";

async function sheetJpeg(): Promise<Blob> {
  const sheet = document.querySelector<HTMLElement>(".hoja");
  if (!sheet) throw new Error("No se encontró la hoja.");
  const { toJpeg } = await import("html-to-image");
  const url = await toJpeg(sheet, {
    quality: 0.92,
    pixelRatio: 2,
    backgroundColor: "#ffffff",
    imagePlaceholder: "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==",
  });
  return (await fetch(url)).blob();
}

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/**
 * Barra del documento (no sale en el papel): PDF, imprimir, Word editable y WhatsApp.
 * En un documento generado también deja firmar los espacios vacíos y anular.
 */
export function DocBar({
  backHref,
  wordHref,
  fileBase,
  shareText,
  pending = [],
  docId = null,
  canAnnul = false,
}: {
  backHref: string;
  wordHref: string;
  fileBase: string;
  shareText: string;
  pending?: { role: string; label: string; name: string }[];
  docId?: string | null;
  canAnnul?: boolean;
}) {
  const router = useRouter();
  const [tip, setTip] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signing, setSigning] = useState<string | null>(null);
  const [sigName, setSigName] = useState("");
  const [sigPng, setSigPng] = useState<string | null>(null);
  const [annulOpen, setAnnulOpen] = useState(false);
  const [reason, setReason] = useState("");

  function pdf() {
    setTip("En la ventana que se abre, elige «Guardar como PDF». En el iPhone: Compartir → «Guardar en Archivos» o WhatsApp.");
    setTimeout(() => window.print(), 50);
  }

  async function whatsapp() {
    setBusy(true);
    setTip(null);
    try {
      const blob = await sheetJpeg();
      const file = new File([blob], `${fileBase}.jpg`, { type: "image/jpeg" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: shareText });
      } else {
        download(blob, `${fileBase}.jpg`);
        window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, "_blank", "noopener");
        setTip("Bajé la imagen del documento: adjúntala en el chat de WhatsApp que se abrió.");
      }
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setTip("No se pudo armar la imagen. Usa «Guardar como PDF» y compártelo.");
    } finally {
      setBusy(false);
    }
  }

  async function sign(role: string) {
    if (!docId || !sigPng) return setTip("Firma en el recuadro con el dedo.");
    if (!sigName.trim()) return setTip("Escribe el nombre de quien firma.");
    setBusy(true);
    const r = await signDocumentAction(docId, role, { name: sigName, image: sigPng });
    setBusy(false);
    if (!r.ok) return setTip(r.error);
    setSigning(null);
    setSigPng(null);
    setTip("Firma guardada con la hora del servidor.");
    router.refresh();
  }

  async function annul() {
    if (!docId) return;
    setBusy(true);
    const r = await annulDocumentAction(docId, reason);
    setBusy(false);
    if (!r.ok) return setTip(r.error);
    setAnnulOpen(false);
    router.refresh();
  }

  return (
    <div className="hoja-barra no-imprimir">
      <Link href={backHref} className="hoja-volver">
        ← Documentos máster
      </Link>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="hoja-boton hoja-boton-oro boton-vivo" onClick={pdf}>
          Guardar como PDF
        </button>
        <button type="button" className="hoja-boton" onClick={() => window.print()}>
          Imprimir
        </button>
        <a className="hoja-boton inline-flex items-center" href={wordHref}>
          Word editable
        </a>
        <button type="button" className="hoja-boton" disabled={busy} onClick={whatsapp}>
          {busy ? "Armando…" : "Enviar por WhatsApp"}
        </button>
      </div>
      {pending.length > 0 && (
        <div className="w-full rounded-2xl bg-white p-3 text-sm text-slate-800 shadow-sm">
          <p className="font-semibold">Falta firmar: {pending.map((p) => p.label).join(" y ")}</p>
          {!signing && (
            <div className="mt-2 flex flex-wrap gap-2">
              {pending.map((p) => (
                <button
                  key={p.role}
                  type="button"
                  className="hoja-boton"
                  onClick={() => {
                    setSigning(p.role);
                    setSigName(p.name);
                    setSigPng(null);
                  }}
                >
                  Firmar como «{p.label}»
                </button>
              ))}
            </div>
          )}
          {signing && (
            <div className="mt-2 grid gap-2">
              <label className="grid gap-1">
                <span>Nombre de quien firma</span>
                <input className="min-h-11 rounded-xl border border-slate-300 px-3" value={sigName} onChange={(e) => setSigName(e.target.value)} />
              </label>
              <SignaturePad label={pending.find((p) => p.role === signing)?.label ?? "Firma"} onChange={setSigPng} />
              <div className="flex gap-2">
                <button type="button" className="hoja-boton hoja-boton-oro" disabled={busy} onClick={() => sign(signing)}>
                  Guardar firma
                </button>
                <button type="button" className="hoja-boton" onClick={() => setSigning(null)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {canAnnul && (
        <div className="w-full text-sm">
          {!annulOpen ? (
            <button type="button" className="text-slate-600 underline underline-offset-4" onClick={() => setAnnulOpen(true)}>
              Anular este documento
            </button>
          ) : (
            <div className="grid gap-2 rounded-2xl bg-white p-3 text-slate-800 shadow-sm">
              <label className="grid gap-1">
                <span>¿Por qué se anula? No se borra: queda marcado «Anulado» con tu motivo y en la bitácora.</span>
                <input className="min-h-11 rounded-xl border border-slate-300 px-3" value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              <div className="flex gap-2">
                <button type="button" className="hoja-boton" disabled={busy} onClick={annul}>
                  Anular
                </button>
                <button type="button" className="hoja-boton" onClick={() => setAnnulOpen(false)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {tip && <p className="hoja-tip">{tip}</p>}
    </div>
  );
}
