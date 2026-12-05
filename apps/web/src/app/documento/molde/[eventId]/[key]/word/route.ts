import type { NextRequest } from "next/server";
import { blankTemplateWord } from "@/lib/documentos-word";

export const dynamic = "force-dynamic";

/** Word editable de un molde vacío (decisión 144). */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ eventId: string; key: string }> }) {
  const { eventId, key } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(eventId) || !/^[a-z0-9-]{2,60}$/.test(key)) return new Response("No encontrado", { status: 404 });
  return blankTemplateWord(eventId, key);
}
