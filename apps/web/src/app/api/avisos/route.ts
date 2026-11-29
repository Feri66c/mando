import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { mandoMailbox, sendMail } from "@/lib/mail";

/**
 * Correo de red flags (decisión 108). La base de datos llama aquí cuando se levanta una alerta de nivel 4
 * o más, con la clave compartida en «x-mando-clave» (AVISOS_SECRET en Vercel, avisos_secret en la base).
 * Sin clave configurada no manda nada. Solo manda a los correos del equipo que la base eligió.
 */
export const dynamic = "force-dynamic";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  const secret = process.env.AVISOS_SECRET ?? "";
  if (secret.length < 16 || !sameSecret(request.headers.get("x-mando-clave") ?? "", secret)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let body: { event?: unknown; title?: unknown; body?: unknown; level?: unknown; to?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "json" }, { status: 400 });
  }
  const to = (Array.isArray(body.to) ? body.to : [])
    .map((x) => String(x ?? "").trim().toLowerCase())
    .filter((x) => EMAIL.test(x))
    .slice(0, 30);
  if (to.length === 0) return NextResponse.json({ ok: true, sent: false });
  const event = String(body.event ?? "").slice(0, 160);
  const title = String(body.title ?? "Red flag").slice(0, 200);
  const detail = String(body.body ?? "").slice(0, 2000);
  const level = Number(body.level) || 4;
  const sent = await sendMail({
    to,
    bcc: [mandoMailbox()],
    subject: `MANDO · Red flag (nivel ${level}) · ${event}`.slice(0, 200),
    text:
      `Se levantó una red flag en ${event}.\n\n${title}\n${detail ? `\n${detail}\n` : ""}\n` +
      "Entra a MANDO para verla y resolverla. Este aviso lo manda MANDO solo; no respondas a este correo.",
  });
  return NextResponse.json({ ok: true, sent });
}
