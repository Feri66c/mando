"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { tocarNivel, type Direccion, type Nivel } from "@/lib/sonidos";

/**
 * Sonido de tablero: un toque corto al presionar ("up") y otro al soltar ("down").
 * Suena el sonido que la persona eligió para ese nivel en Mi perfil (decisión 144); las piezas son nivel 2.
 */
export function playTap(direction: Direccion, nivel: Nivel = 2) {
  tocarNivel(nivel, direction);
}

/** Pieza del tablero: se enciende y sobresale al presionarla, con su sonido de subida y bajada. */
export function Pieza({
  href,
  label,
  done = false,
  canal,
  children,
}: {
  href?: string;
  label?: string;
  done?: boolean;
  /** Canal de color de la pieza (decisión 142). */
  canal?: string;
  children: React.ReactNode;
}) {
  const [pressed, setPressed] = useState(false);
  const down = useRef(false);
  const press = () => {
    down.current = true;
    setPressed(true);
    playTap("up");
  };
  const release = () => {
    if (!down.current) return;
    down.current = false;
    setPressed(false);
    playTap("down");
  };
  const props = {
    className: "pieza",
    "data-presionada": pressed ? "" : undefined,
    "data-lista": done ? "" : undefined,
    "data-canal": canal,
  };
  if (!href) return <div {...props} data-cerrada="">{children}</div>;
  return (
    <Link href={href} aria-label={label} {...props} onPointerDown={press} onPointerUp={release} onPointerLeave={release} onPointerCancel={release}>
      {children}
    </Link>
  );
}
