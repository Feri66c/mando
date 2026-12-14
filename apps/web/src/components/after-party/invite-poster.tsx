"use client";

// La invitación con foto del After Party (decisión 162).
// En pantalla es una tarjeta con la foto y el texto encima; «Descargar imagen» la arma en 1080 × 1350 para WhatsApp.

import { useRef, useState } from "react";
import { buttonGhost, buttonSecondary } from "@/components/operacion/ui";

export type PosterData = {
  photo: string;
  alt: string;
  phrase: string;
  event: string;
  text: string;
  when: string | null;
  place: string | null;
};

const W = 1080;
const H = 1350;
const GOLD = "#ffd60a";

/** Parte un texto en renglones que caben en el ancho, sin cortar palabras. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > max) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

async function draw(data: PosterData, fonts: { display: string; body: string }): Promise<Blob> {
  const img = new Image();
  img.src = data.photo;
  await img.decode();
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Este navegador no puede armar la imagen.");
  ctx.drawImage(img, 0, 0, W, H);
  // Velo oscuro arriba y abajo: el texto se lee sobre cualquier foto.
  const top = ctx.createLinearGradient(0, 0, 0, H * 0.66);
  top.addColorStop(0, "rgba(5,7,12,0.94)");
  top.addColorStop(0.6, "rgba(5,7,12,0.8)");
  top.addColorStop(1, "rgba(5,7,12,0)");
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, H * 0.66);
  const bottom = ctx.createLinearGradient(0, H * 0.72, 0, H);
  bottom.addColorStop(0, "rgba(5,7,12,0)");
  bottom.addColorStop(1, "rgba(5,7,12,0.9)");
  ctx.fillStyle = bottom;
  ctx.fillRect(0, H * 0.72, W, H * 0.28);

  const pad = 76;
  const max = W - pad * 2;
  ctx.textBaseline = "top";
  ctx.shadowColor = "rgba(0,0,0,0.75)";
  ctx.shadowBlur = 14;
  let y = 84;
  ctx.fillStyle = GOLD;
  ctx.font = `700 30px ${fonts.display}`;
  ctx.fillText("AFTER PARTY · " + data.event.toLocaleUpperCase("es"), pad, y, max);
  y += 64;
  ctx.fillStyle = "#ffffff";
  let size = 104;
  let lines: string[] = [];
  for (; size >= 64; size -= 8) {
    ctx.font = `700 ${size}px ${fonts.display}`;
    lines = wrap(ctx, data.phrase, max);
    if (lines.length <= 3) break;
  }
  for (const line of lines) {
    ctx.fillText(line, pad, y);
    y += size * 1.06;
  }
  y += 26;
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = `400 34px ${fonts.body}`;
  for (const line of wrap(ctx, data.text, max).slice(0, 7)) {
    ctx.fillText(line, pad, y);
    y += 48;
  }
  // Día y lugar, abajo.
  const foot = [data.when, data.place].filter(Boolean) as string[];
  let fy = H - 84 - foot.length * 54;
  for (const [i, line] of foot.entries()) {
    ctx.fillStyle = i === 0 ? GOLD : "#ffffff";
    ctx.font = `${i === 0 ? 700 : 500} ${i === 0 ? 44 : 36}px ${i === 0 ? fonts.display : fonts.body}`;
    ctx.fillText(line, pad, fy, max);
    fy += 54;
  }
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo armar la imagen."))), "image/jpeg", 0.9));
}

export function InvitePoster({ data, canShare }: { data: PosterData; canShare: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function build(): Promise<File> {
    const el = ref.current;
    const display = el ? getComputedStyle(el.querySelector("[data-frase]") ?? el).fontFamily : "sans-serif";
    const body = el ? getComputedStyle(el).fontFamily : "sans-serif";
    const blob = await draw(data, { display, body });
    return new File([blob], "invitacion-after-party.jpg", { type: "image/jpeg" });
  }

  async function run(share: boolean) {
    setBusy(true);
    setError(null);
    try {
      const file = await build();
      if (share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: data.phrase });
      } else {
        const url = URL.createObjectURL(file);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message || "No se pudo armar la imagen.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div ref={ref} className="relative isolate aspect-[4/5] w-full overflow-hidden border border-gold-500 bg-black text-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={data.photo} alt={data.alt} className="absolute inset-0 -z-20 size-full object-cover" />
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_bottom,rgba(5,7,12,0.94)_0%,rgba(5,7,12,0.8)_40%,rgba(5,7,12,0)_66%,rgba(5,7,12,0)_76%,rgba(5,7,12,0.9)_100%)]" />
        <div className="flex h-full flex-col justify-between p-5 [text-shadow:0_1px_10px_rgba(0,0,0,0.75)]">
          <div>
            <p className="font-display text-[13px] font-bold uppercase tracking-[0.14em] text-gold-300">After Party · {data.event}</p>
            <p data-frase className="mt-2 font-display text-4xl font-bold leading-[1.05] sm:text-5xl">
              {data.phrase}
            </p>
            <p className="mt-3 whitespace-pre-line text-[15px] leading-snug text-white/90">{data.text}</p>
          </div>
          {(data.when || data.place) && (
            <div>
              {data.when && <p className="font-display text-xl font-bold text-gold-300">{data.when}</p>}
              {data.place && <p className="text-base">{data.place}</p>}
            </div>
          )}
        </div>
      </div>
      {canShare && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => run(true)} className={buttonSecondary}>
            {busy ? "Armando…" : "Compartir la imagen"}
          </button>
          <button type="button" disabled={busy} onClick={() => run(false)} className={buttonGhost}>
            Descargar imagen
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-[var(--naranja)]">
          {error}
        </p>
      )}
    </div>
  );
}
