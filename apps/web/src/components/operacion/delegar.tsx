"use client";

import { useState } from "react";
import { createDelegationAction, reviewDelegationAction, revokeDelegationAction } from "@/app/actions/delegar";
import type { Delegation } from "@/lib/data";
import { formatDay, formatTime } from "@mando/core/time";
import { buttonPrimary, buttonSecondary, inputClass } from "./ui";

export type Candidate = {
  id: string;
  kind: "requirement" | "alert";
  title: string;
  hint: string;
  dueText: string | null;
  /** «Delegado a Rosa»: ya tiene un enlace vivo. */
  busy: string | null;
};

const STATUS_TEXT: Record<Delegation["items"][number]["status"], string> = {
  pending: "Esperando archivo",
  submitted: "Por aprobar",
  approved: "Aprobado",
  rejected: "Pidió corregir",
};
const STATUS_TONE: Record<Delegation["items"][number]["status"], string> = {
  pending: "text-ink-muted",
  submitted: "text-gold-300",
  approved: "text-ok",
  rejected: "text-[var(--naranja)]",
};

function Alert({ text, tone = "error" }: { text: string; tone?: "error" | "ok" }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`mt-3 border px-3 py-2 text-sm ${tone === "error" ? "border-critical/40 bg-critical/10" : "border-ok/40 bg-ok/10"}`}>
      {text}
    </p>
  );
}

// ---------------------------------------------------------------------------
// La imagen del encargo (JPG): solo las tareas elegidas, el enlace y hasta cuándo vale.
// ---------------------------------------------------------------------------

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  // Un enlace no tiene espacios: se corta por letras para que no se salga de la imagen.
  const pieces = words.flatMap((w) => {
    if (ctx.measureText(w).width <= width) return [w];
    const parts: string[] = [];
    let part = "";
    for (const ch of w) {
      if (ctx.measureText(part + ch).width > width && part) {
        parts.push(part);
        part = ch;
      } else part += ch;
    }
    return part ? [...parts, part] : parts;
  });
  for (const w of pieces) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > width && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

export async function taskImage(opts: {
  helper: string;
  eventName: string;
  producer: string;
  tasks: { title: string; hint: string }[];
  link: string;
  until: string;
}): Promise<Blob> {
  const W = 1080;
  const pad = 72;
  const inner = W - pad * 2;
  const font = (weight: number, size: number) => `${weight} ${size}px "IBM Plex Sans", system-ui, -apple-system, sans-serif`;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Este navegador no puede armar la imagen.");

  // Primero se mide todo para saber el alto.
  type Line = { text: string; font: string; color: string; gap: number; size: number };
  const lines: Line[] = [];
  const add = (text: string, f: string, size: number, color: string, gap: number) => {
    ctx.font = f;
    wrap(ctx, text, inner).forEach((t, i) => lines.push({ text: t, font: f, color, gap: i === 0 ? gap : 8, size }));
  };
  add("MANDO · ENCARGO", font(600, 30), 30, "#e4c65b", 0);
  add(`Para ${opts.helper}`, font(700, 64), 64, "#ffffff", 24);
  add(opts.eventName, font(500, 36), 36, "#a9cce8", 18);
  opts.tasks.forEach((t, i) => {
    add(`${i + 1}. ${t.title}`, font(700, 42), 42, "#ffffff", i === 0 ? 56 : 36);
    if (t.hint) add(t.hint, font(400, 32), 32, "#c7d2e0", 10);
  });
  add("Sube cada archivo aquí, sin cuenta:", font(600, 32), 32, "#e4c65b", 64);
  add(opts.link, font(500, 30), 30, "#ffffff", 14);
  add(`Vale hasta el ${opts.until}. Te lo pide ${opts.producer}.`, font(400, 30), 30, "#c7d2e0", 28);

  const height = pad * 2 + lines.reduce((h, l) => h + l.gap + l.size * 1.2, 0) + 40;
  canvas.width = W;
  canvas.height = Math.ceil(height);
  ctx.fillStyle = "#061428";
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.fillStyle = "#e4c65b";
  ctx.fillRect(0, 0, W, 14);
  let y = pad;
  for (const l of lines) {
    y += l.gap + l.size;
    ctx.font = l.font;
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, pad, y);
    y += l.size * 0.2;
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo armar la imagen."))), "image/jpeg", 0.92),
  );
}

// ---------------------------------------------------------------------------
// Nuevo encargo
// ---------------------------------------------------------------------------

export function DelegarForm({
  eventId,
  eventName,
  timeZone,
  producer,
  candidates,
  preselected,
}: {
  eventId: string;
  eventName: string;
  timeZone: string;
  producer: string;
  candidates: Candidate[];
  preselected: string[];
}) {
  const [picked, setPicked] = useState<string[]>(() => preselected.filter((id) => candidates.some((c) => c.id === id && !c.busy)));
  const [helper, setHelper] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ link: string; until: string; image: Blob; imageUrl: string | null; text: string } | null>(null);
  const [shared, setShared] = useState<string | null>(null);

  if (candidates.length === 0) {
    return <p className="rounded-card bg-surface-100 px-4 py-3 text-ink-muted">No hay pendientes para delegar: el expediente está al día y no hay alertas abiertas.</p>;
  }

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  async function create() {
    setBusy(true);
    setError(null);
    const chosen = candidates.filter((c) => picked.includes(c.id));
    const result = await createDelegationAction({
      eventId,
      helper,
      requirementIds: chosen.filter((c) => c.kind === "requirement").map((c) => c.id),
      alertIds: chosen.filter((c) => c.kind === "alert").map((c) => c.id),
    });
    if (!result.ok || !result.token || !result.expiresAt) {
      setBusy(false);
      return setError(result.error ?? "No se pudo crear el enlace.");
    }
    const link = `${window.location.origin}/delegado/${result.token}`;
    const until = `${formatDay(result.expiresAt, timeZone)} a las ${formatTime(result.expiresAt, timeZone)}`;
    const name = helper.trim();
    const text =
      `Hola ${name.split(" ")[0]}, te paso ${chosen.length === 1 ? "este pendiente" : `estos ${chosen.length} pendientes`} de «${eventName}»:\n` +
      chosen.map((c, i) => `${i + 1}. ${c.title}`).join("\n") +
      `\n\nSube cada archivo aquí, sin cuenta: ${link}\nEl enlace vale hasta el ${until}.`;
    try {
      const image = await taskImage({
        helper: name,
        eventName,
        producer,
        tasks: chosen.map((c) => ({ title: c.title, hint: c.kind === "requirement" ? c.hint : "" })),
        link,
        until,
      });
      setMade({ link, until, image, imageUrl: URL.createObjectURL(image), text });
    } catch {
      setMade({ link, until, image: new Blob(), imageUrl: null, text });
    }
    setPicked([]);
    setHelper("");
    setBusy(false);
  }

  async function share() {
    if (!made) return;
    const file = new File([made.image], "encargo-mando.jpg", { type: "image/jpeg" });
    try {
      if (made.image.size > 0 && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: made.text });
        return setShared("Listo. Si lo mandaste por WhatsApp, ya le llegó.");
      }
      if (navigator.share) {
        await navigator.share({ text: made.text });
        return setShared("Listo.");
      }
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(made.text)}`, "_blank", "noopener");
  }

  if (made) {
    const imageUrl = made.imageUrl;
    return (
      <div className="corte bg-surface-100 p-5">
        <p className="font-mono text-xs uppercase tracking-[0.16em] text-ok">Enlace listo · vale hasta el {made.until}</p>
        <p className="mt-2 text-lg font-medium">Ahora mándaselo. Este enlace solo se muestra esta vez.</p>
        {imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="Imagen del encargo con las tareas y el enlace" className="mt-4 w-full border border-line" />
        )}
        <button type="button" onClick={share} className={`${buttonPrimary} mt-4 w-full`}>
          Compartir por WhatsApp
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => navigator.clipboard?.writeText(made.text).then(() => setShared("Mensaje copiado."), () => setShared(made.link))}
            className={buttonSecondary}
          >
            Copiar mensaje
          </button>
          {imageUrl ? (
            <a href={imageUrl} download="encargo-mando.jpg" className={buttonSecondary}>
              Guardar imagen
            </a>
          ) : (
            <span />
          )}
        </div>
        {shared && <Alert text={shared} tone="ok" />}
        <button type="button" onClick={() => setMade(null)} className="mt-4 min-h-11 text-sm font-medium text-ice-300 underline underline-offset-4">
          Hacer otro encargo
        </button>
      </div>
    );
  }

  return (
    <div>
      <fieldset>
        <legend className="sr-only">Pendientes para delegar</legend>
        <ul className="grid gap-2">
          {candidates.map((c) => (
            <li key={c.id}>
              <label className={`flex min-h-14 items-start gap-3 rounded-card bg-surface-100 px-4 py-3 ${c.busy ? "opacity-60" : "cursor-pointer"}`}>
                <input
                  type="checkbox"
                  className="mt-1 size-5 shrink-0 accent-[var(--gold-300)]"
                  checked={picked.includes(c.id)}
                  disabled={Boolean(c.busy)}
                  onChange={() => toggle(c.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium leading-snug">{c.title}</span>
                  <span className="mt-0.5 block text-sm text-ink-muted">
                    {c.kind === "alert" ? "Alerta · " : ""}
                    {c.busy ?? c.hint}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <label htmlFor="tramitador" className="mt-5 block font-medium">
        ¿Quién lo va a tramitar?
      </label>
      <input
        id="tramitador"
        value={helper}
        maxLength={80}
        onChange={(e) => setHelper(e.target.value)}
        placeholder="Nombre, por ejemplo Rosa Quispe"
        className={`${inputClass} mt-2`}
        autoComplete="off"
      />
      {error && <Alert text={error} />}
      <button type="button" onClick={create} disabled={busy || picked.length === 0 || !helper.trim()} className={`${buttonPrimary} mt-4 w-full`}>
        {busy ? "Creando el enlace…" : picked.length > 0 ? `Delegar ${picked.length} y crear enlace de 48 h` : "Elige al menos un pendiente"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Lo delegado: qué espera archivo, qué está por aprobar
// ---------------------------------------------------------------------------

function ReviewItem({ item }: { item: Delegation["items"][number] }) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function review(approve: boolean) {
    setBusy(true);
    setError(null);
    const result = await reviewDelegationAction({ itemId: item.id, approve, note });
    setBusy(false);
    if (!result.ok) setError(result.error);
  }

  return (
    <div className="mt-3 border-l-2 border-gold-300 pl-3">
      {item.fileUrl && (
        <a href={item.fileUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-medium text-ice-300 underline underline-offset-4">
          Ver lo que subió{item.fileName ? `: ${item.fileName}` : ""}
        </a>
      )}
      {item.helperNote && <p className="text-sm text-ink-muted">Nota: «{item.helperNote}»</p>}
      {asking ? (
        <div className="mt-2">
          <label htmlFor={`corregir-${item.id}`} className="block text-sm font-medium">
            ¿Qué tiene que corregir?
          </label>
          <textarea id={`corregir-${item.id}`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={`${inputClass} mt-1`} />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => review(false)} disabled={busy || !note.trim()} className={buttonPrimary}>
              Enviar
            </button>
            <button type="button" onClick={() => setAsking(false)} className={buttonSecondary}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => review(true)} disabled={busy} className={buttonPrimary}>
            {busy ? "Un momento…" : "Aprobar"}
          </button>
          <button type="button" onClick={() => setAsking(true)} disabled={busy} className={buttonSecondary}>
            Pedir corregir
          </button>
        </div>
      )}
      {!asking && <p className="mt-1 text-xs text-ink-muted">Al aprobar, respondes por el documento bajo declaración jurada.</p>}
      {error && <Alert text={error} />}
    </div>
  );
}

export function DelegationsBoard({ delegations, timeZone }: { delegations: Delegation[]; timeZone: string }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <ul className="grid gap-3">
      {delegations.map((d) => {
        const left = d.items.filter((i) => i.status !== "approved").length;
        return (
          <li key={d.id} id={`encargo-${d.id}`} className="corte bg-surface-100 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="font-display text-xl font-bold">{d.helper}</p>
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
                {d.revoked ? "Enlace anulado" : d.live ? `Vence ${formatDay(d.expiresAt, timeZone)} ${formatTime(d.expiresAt, timeZone)}` : "Enlace vencido"}
              </p>
            </div>
            <ul className="mt-2 divide-y divide-line">
              {d.items.map((i) => (
                <li key={i.id} id={`tarea-${i.id}`} className="py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 flex-1 font-medium leading-snug">{i.title}</p>
                    <span className={`shrink-0 font-mono text-xs font-semibold uppercase tracking-wider ${STATUS_TONE[i.status]}`}>{STATUS_TEXT[i.status]}</span>
                  </div>
                  {i.status === "rejected" && i.reviewNote && <p className="mt-1 text-sm text-ink-muted">Le pediste: «{i.reviewNote}»</p>}
                  {i.status === "submitted" && <ReviewItem item={i} />}
                </li>
              ))}
            </ul>
            {d.live && left > 0 && (
              <button
                type="button"
                onClick={async () => {
                  const r = await revokeDelegationAction(d.id);
                  setError(r.ok ? null : r.error);
                }}
                className="mt-2 min-h-11 text-sm font-medium text-[var(--naranja)] underline underline-offset-4"
              >
                Anular enlace
              </button>
            )}
          </li>
        );
      })}
      {error && <Alert text={error} />}
    </ul>
  );
}
