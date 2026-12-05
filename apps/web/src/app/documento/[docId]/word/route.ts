import type { NextRequest } from "next/server";
import { generatedDocWord } from "@/lib/documentos-word";

export const dynamic = "force-dynamic";

/** Word editable de un documento generado (decisión 146). */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ docId: string }> }) {
  const { docId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(docId)) return new Response("No encontrado", { status: 404 });
  return generatedDocWord(docId);
}
