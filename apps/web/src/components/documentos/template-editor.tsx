"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { resetTemplateAction, saveTemplateAction } from "@/app/actions/documentos";
import { getBrowserClient } from "@/lib/supabase/browser";
import { cleanPrefix, safeFileName, MAX_ARCHIVE_BYTES } from "@mando/core/master-docs";
import { Card, SectionTitle, buttonGhost, buttonPrimary, inputClass } from "@/components/operacion/ui";

const CUSTOM_PLACEHOLDERS = [
  { key: "entrega_nombre", label: "Parte 1: nombre" },
  { key: "entrega_doc", label: "Parte 1: documento" },
  { key: "entrega_empresa", label: "Parte 1: empresa" },
  { key: "recibe_nombre", label: "Parte 2: nombre" },
  { key: "recibe_doc", label: "Parte 2: documento" },
  { key: "recibe_empresa", label: "Parte 2: empresa" },
  { key: "detalle", label: "Detalle" },
  { key: "observaciones", label: "Observaciones" },
];

/** Editor de moldes (decisión 146): texto con {{campos}}, prefijo del número y archivo Word o PDF propio. */
export function TemplateEditor({
  eventId,
  orgId,
  templateKey,
  builtin,
  customized,
  initial,
  placeholders,
}: {
  eventId: string;
  orgId: string;
  templateKey: string | null;
  builtin: boolean;
  customized: boolean;
  initial: { title: string; prefix: string; summary: string; clauses: string; active: boolean; fileName: string | null };
  placeholders: { key: string; label: string }[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [prefix, setPrefix] = useState(initial.prefix);
  const [summary, setSummary] = useState(initial.summary);
  const [clauses, setClauses] = useState(initial.clauses);
  const [active, setActive] = useState(initial.active);
  const [file, setFile] = useState<File | null>(null);
  const [dropFile, setDropFile] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fields = builtin ? placeholders : CUSTOM_PLACEHOLDERS;

  async function save() {
    setBusy(true);
    setStatus(null);
    try {
      let fileInfo: { path: string; name: string } | null | undefined;
      if (file) {
        if (file.size > MAX_ARCHIVE_BYTES) throw new Error("El archivo pesa más de 25 MB.");
        const supabase = getBrowserClient();
        if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
        const path = `org/${orgId}/moldes/${crypto.randomUUID()}-${safeFileName(file.name)}`;
        const { error } = await supabase.storage.from("documentos").upload(path, file, { contentType: file.type || "application/octet-stream" });
        if (error) throw new Error(/bucket/i.test(error.message) ? "Falta instalar la pieza 45 de la base de datos." : error.message);
        fileInfo = { path, name: file.name };
      } else if (dropFile) {
        fileInfo = null;
      }
      const r = await saveTemplateAction({ orgId, key: templateKey, title, prefix, summary, clauses, active, file: fileInfo });
      if (!r.ok) throw new Error(r.error ?? "No se pudo guardar.");
      router.push(`/eventos/${eventId}/documentos`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Algo falló.");
      setBusy(false);
    }
  }

  async function reset() {
    if (!templateKey) return;
    const question = builtin ? "¿Volver al texto original de MANDO? Se pierden tus ajustes." : "¿Quitar este molde propio? Los documentos ya generados se quedan.";
    if (!window.confirm(question)) return;
    const r = await resetTemplateAction(orgId, templateKey);
    if (!r.ok) return setStatus(r.error);
    router.push(`/eventos/${eventId}/documentos`);
  }

  return (
    <div className="mt-2">
      <SectionTitle>Molde</SectionTitle>
      <Card>
        <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
          <label className="grid gap-1 text-sm">
            <span>Nombre</span>
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej.: Acta de vigilancia nocturna" />
          </label>
          <label className="grid gap-1 text-sm">
            <span>Prefijo del número</span>
            <input className={`${inputClass} font-mono`} value={prefix} disabled={builtin} onChange={(e) => setPrefix(cleanPrefix(e.target.value))} placeholder="VIG" />
          </label>
          <label className="grid gap-1 text-sm sm:col-span-2">
            <span>Para qué sirve (una línea)</span>
            <input className={inputClass} value={summary} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="size-5" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Mostrar este molde en los eventos
          </label>
        </div>
      </Card>

      <SectionTitle>Texto del documento</SectionTitle>
      <Card>
        <textarea className={`${inputClass} min-h-72 py-2 font-mono text-sm`} value={clauses} onChange={(e) => setClauses(e.target.value)} />
        <p className="mt-2 text-xs text-ink-muted">Toca un campo para sumarlo al final. MANDO también pone {"{{evento}}"} y {"{{fecha}}"} (hora del servidor).</p>
        <div className="mt-2 flex flex-wrap gap-1">
          {[{ key: "evento", label: "Evento" }, { key: "fecha", label: "Fecha y hora" }, ...fields].map((p) => (
            <button key={p.key} type="button" className="rounded-full border border-line px-3 py-1 text-xs" onClick={() => setClauses((c) => `${c}{{${p.key}}}`)}>
              {p.label}
            </button>
          ))}
        </div>
      </Card>

      <SectionTitle>Tu propio archivo (opcional)</SectionTitle>
      <Card>
        <p className="text-sm text-ink-muted">Si ya tienes este formato en Word o PDF, súbelo: el equipo lo baja tal cual desde «Moldes de rigor».</p>
        {initial.fileName && !dropFile && !file && (
          <p className="mt-2 text-sm">
            Archivo actual: <strong>{initial.fileName}</strong>{" "}
            <button type="button" className="ml-2 text-ink-muted underline underline-offset-4" onClick={() => setDropFile(true)}>
              Quitar
            </button>
          </p>
        )}
        <input
          type="file"
          accept=".doc,.docx,.pdf,.odt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="mt-2 block w-full text-sm file:mr-3 file:min-h-11 file:rounded-full file:border-0 file:bg-surface-200 file:px-4 file:font-semibold file:text-ink"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </Card>

      {status && (
        <p role="alert" className="mt-4 text-sm text-critical">
          {status}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={buttonPrimary} disabled={busy} onClick={save}>
          {busy ? "Guardando…" : "Guardar molde"}
        </button>
        {templateKey && (builtin ? customized : true) && (
          <button type="button" className={buttonGhost} onClick={reset}>
            {builtin ? "Volver al texto de MANDO" : "Quitar este molde"}
          </button>
        )}
      </div>
    </div>
  );
}
