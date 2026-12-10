"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { countdown, MAX_AP_FILE_BYTES, apFilePath, type ExpenseStatus } from "@mando/core/after-party";
import { sha256Hex } from "@mando/core/evidence";
import { getBrowserClient } from "@/lib/supabase/browser";
import type { ApState } from "@/app/actions/after-party";

export const INITIAL: ApState = { ok: false, error: null };

export function Feedback({ state }: { state: ApState }) {
  if (state.error)
    return (
      <p role="alert" className="mt-2 rounded-2xl bg-[#3a1620] px-3 py-2 text-sm text-[#ffd3c9]">
        {state.error}
      </p>
    );
  if (state.ok && state.message)
    return (
      <p role="status" className="mt-2 text-sm text-ok">
        {state.message}
      </p>
    );
  return null;
}

const STATUS_STYLE: Record<ExpenseStatus, string> = {
  por_aprobar: "border-[#ff8a1f] text-[#ff8a1f]",
  aprobado: "border-ok text-ok",
  observado: "border-[#ff8a1f] text-[#ff8a1f]",
  anulado: "border-critical text-critical",
};
const STATUS_WORD: Record<ExpenseStatus, string> = { por_aprobar: "por aprobar", aprobado: "aprobado", observado: "observado", anulado: "anulado" };

export function ExpenseChip({ status }: { status: ExpenseStatus }) {
  return <span className={`inline-block whitespace-nowrap border px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>{STATUS_WORD[status]}</span>;
}

const AV_COLORS = ["#ffd60a", "#3dd6ff", "#1cf2a0", "#ff8a1f", "#ff2d55", "#c3c9d6", "#b48ee0"];
export function Avatar({ name, kind, seed = 0 }: { name: string; kind?: string; seed?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  const bg = kind === "empresa" ? "#ffd60a" : kind === "cliente" ? "#3dd6ff" : AV_COLORS[(seed % (AV_COLORS.length - 2)) + 2];
  return (
    <span aria-hidden className="inline-grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold text-black" style={{ background: bg }}>
      {initials || "?"}
    </span>
  );
}

/** Pestañas del After Party. Cada quien ve las que su papel permite. */
export function ApTabs({ eventId, role }: { eventId: string; role: string }) {
  const path = usePathname();
  const base = `/eventos/${eventId}/after-party`;
  const tabs = [
    { href: base, label: "Inicio" },
    { href: `${base}/libro`, label: "Libro" },
    { href: `${base}/cuentas`, label: "Cuentas claras" },
    ...(role !== "registra" ? [{ href: `${base}/presupuesto`, label: "Presupuesto vs real" }] : []),
    { href: `${base}/proveedores`, label: "Proveedores" },
    { href: `${base}/retro`, label: "Retro" },
    { href: `${base}/equipo`, label: "Quién está" },
    ...(role === "aprueba" ? [{ href: `${base}/informe`, label: "Informe al cliente" }] : []),
  ];
  return (
    <nav aria-label="After Party" className="no-imprimir -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
      {tabs.map((t) => {
        const on = t.href === base ? path === base : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={`shrink-0 whitespace-nowrap border px-3 py-2 text-sm font-semibold ${on ? "border-gold-500 bg-gold-500 text-black" : "border-line text-ink"}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Cuenta regresiva del plazo, en vivo. */
export function Countdown({ deadline }: { deadline: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  if (now === null) return <span className="font-mono text-3xl font-semibold text-gold-300">--:--:--</span>;
  const c = countdown(deadline, now);
  return <span className={`font-mono text-3xl font-semibold ${c.expired ? "text-critical" : "text-gold-300"}`}>{c.text}</span>;
}

/** Sube una foto (comprobante o constancia) al cubo privado con su huella. Devuelve la ruta y la huella. */
export async function uploadApFile(eventId: string, file: File): Promise<{ path: string; sha: string }> {
  if (file.size > MAX_AP_FILE_BYTES) throw new Error("La foto pesa más de 15 MB.");
  const supabase = getBrowserClient();
  if (!supabase) throw new Error("La app aún no está conectada a Supabase.");
  const sha = await sha256Hex(await file.arrayBuffer());
  const path = apFilePath(eventId, crypto.randomUUID(), file.name || "foto.jpg");
  const { error } = await supabase.storage.from("after-party").upload(path, file, { contentType: file.type || "image/jpeg", upsert: false });
  if (error) throw new Error(/row-level|policy|permission/i.test(error.message) ? "No tienes permiso para subir fotos a este After Party." : `No se pudo subir: ${error.message}`);
  return { path, sha };
}

/** Descarga un texto como archivo (CSV). */
export function DownloadButton({ name, content, label, className }: { name: string; content: string; label: string; className: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        const blob = new Blob(["﻿" + content], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }}
    >
      {label}
    </button>
  );
}

export function PrintPdfButton({ className }: { className: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={`${className} no-imprimir`}>
      PDF
    </button>
  );
}

export function CopyButton({ text, label, className }: { text: string; label: string; className: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          setDone(false);
        }
      }}
    >
      {done ? "Copiado ✓" : label}
    </button>
  );
}
