"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { addEventFileAction, moveEventFileAction, removeEventFileAction } from "@/app/actions/documentos";
import { getBrowserClient } from "@/lib/supabase/browser";
import { sha256Hex } from "@mando/core/evidence";
import { MAX_ARCHIVE_BYTES, safeFileName } from "@mando/core/master-docs";
import { Card, Empty, SectionTitle, buttonGhost, buttonPrimary, inputClass } from "@/components/operacion/ui";

type FileRow = {
  id: string;
  category: string;
  title: string;
  mime: string | null;
  sizeBytes: number | null;
  uploadedBy: string | null;
  uploadedByName: string | null;
  url: string | null;
  when: string;
};

function size(bytes: number | null) {
  if (!bytes) return "";
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Archivo del evento (decisión 144): se sube el día a día y queda ordenado por tipo. */
export function FileArchive({
  eventId,
  files,
  categories,
  canRemoveAll,
  me,
}: {
  eventId: string;
  files: FileRow[];
  categories: { key: string; label: string }[];
  canRemoveAll: boolean;
  me: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<File[]>([]);
  const [category, setCategory] = useState("contratos");
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload() {
    if (!picked.length) return setStatus("Elige uno o varios archivos.");
    const supabase = getBrowserClient();
    if (!supabase) return setStatus("La app aún no está conectada a Supabase.");
    setBusy(true);
    let done = 0;
    try {
      for (const file of picked) {
        if (file.size > MAX_ARCHIVE_BYTES) throw new Error(`«${file.name}» pesa más de 25 MB.`);
        setStatus(`Subiendo ${done + 1} de ${picked.length}…`);
        const sha = await sha256Hex(await file.arrayBuffer());
        const path = `${eventId}/archivo/${crypto.randomUUID()}-${safeFileName(file.name)}`;
        const { error } = await supabase.storage.from("documentos").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
        if (error) throw new Error(/row-level|policy|permission/i.test(error.message) ? "No tienes permiso para subir aquí." : /bucket/i.test(error.message) ? "Falta instalar la pieza 44 de la base de datos." : error.message);
        const r = await addEventFileAction({
          eventId,
          path,
          title: picked.length === 1 && title.trim() ? title : file.name,
          category,
          mime: file.type,
          size: file.size,
          sha256: sha,
        });
        if (!r.ok) throw new Error(r.error ?? "No se pudo registrar.");
        done++;
      }
      setStatus(`${done === 1 ? "Archivo guardado" : `${done} archivos guardados`} con hora del servidor y huella.`);
      setPicked([]);
      setTitle("");
      if (input.current) input.current.value = "";
      router.refresh();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Algo falló.");
    } finally {
      setBusy(false);
    }
  }

  async function move(id: string, cat: string) {
    const r = await moveEventFileAction(id, cat);
    if (!r.ok) setStatus(r.error);
    router.refresh();
  }

  async function remove(id: string, name: string) {
    if (!window.confirm(`¿Quitar «${name}» del archivo? Queda la constancia en la bitácora.`)) return;
    const r = await removeEventFileAction(id);
    if (!r.ok) setStatus(r.error);
    router.refresh();
  }

  return (
    <>
      <SectionTitle>Subir al archivo</SectionTitle>
      <Card>
        <div className="grid gap-3">
          <input
            ref={input}
            type="file"
            multiple
            aria-label="Archivos"
            className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-full file:border-0 file:bg-surface-200 file:px-4 file:font-semibold file:text-ink"
            onChange={(e) => setPicked(Array.from(e.target.files ?? []))}
          />
          <label className="grid gap-1 text-sm">
            <span>Tipo</span>
            <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          {picked.length <= 1 && (
            <label className="grid gap-1 text-sm">
              <span>Nombre (opcional)</span>
              <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej.: Contrato proveedor de luces" />
            </label>
          )}
          <button type="button" className={buttonPrimary} disabled={busy} onClick={upload}>
            {busy ? "Subiendo…" : picked.length > 1 ? `Subir ${picked.length} archivos` : "Subir"}
          </button>
          {status && (
            <p role="status" className="text-sm text-ink-muted">
              {status}
            </p>
          )}
        </div>
      </Card>

      {files.length === 0 && (
        <>
          <SectionTitle>Archivo</SectionTitle>
          <Empty>Aún no hay archivos. Sube contratos, permisos, facturas, planos o actas firmadas en papel.</Empty>
        </>
      )}
      {categories.map((c) => {
        const list = files.filter((f) => f.category === c.key);
        if (!list.length) return null;
        return (
          <section key={c.key}>
            <SectionTitle>
              {c.label} ({list.length})
            </SectionTitle>
            <ul className="grid gap-2">
              {list.map((f) => (
                <li key={f.id} className="rounded-card bg-surface-100 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      {f.url ? (
                        <a href={f.url} target="_blank" rel="noopener" className="font-semibold underline underline-offset-4 [overflow-wrap:anywhere]">
                          {f.title}
                        </a>
                      ) : (
                        <span className="font-semibold">{f.title}</span>
                      )}
                      <p className="text-xs text-ink-muted">
                        {f.when}
                        {f.uploadedByName ? ` · ${f.uploadedByName}` : ""}
                        {f.sizeBytes ? ` · ${size(f.sizeBytes)}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <select aria-label="Mover a" className="min-h-10 rounded-full border border-line bg-surface-000 px-3 text-sm" value={f.category} onChange={(e) => move(f.id, e.target.value)}>
                      {categories.map((o) => (
                        <option key={o.key} value={o.key}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    {(canRemoveAll || f.uploadedBy === me) && (
                      <button type="button" className={buttonGhost} onClick={() => remove(f.id, f.title)}>
                        Quitar
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
