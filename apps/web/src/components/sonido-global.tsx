"use client";

import { useEffect } from "react";
import { nivelDe, tocarNivel, type Nivel } from "@/lib/sonidos";

const SELECTOR =
  'button, a.rounded-full, a.mesa-pieza, summary, [role="button"], input[type="checkbox"], input[type="radio"], [data-sonido]';

/**
 * Sonido de tablero en todos los botones de MANDO (decisión 144): suena al presionar y al soltar,
 * con el sonido que la persona eligió para el nivel del botón. Las piezas del tablero llevan el suyo.
 */
export function SonidoGlobal() {
  useEffect(() => {
    let pressed: Nivel | null = null;
    const down = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.(SELECTOR);
      if (!el || el.closest(".pieza") || (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return;
      const nivel = nivelDe(el);
      if (!nivel) return;
      pressed = nivel;
      tocarNivel(nivel, "up");
    };
    const up = () => {
      if (!pressed) return;
      tocarNivel(pressed, "down");
      pressed = null;
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
    };
  }, []);
  return null;
}
