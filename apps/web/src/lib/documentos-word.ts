import "server-only";

// Word editable de los documentos máster (decisión 144), generado o en blanco.

import { buildMasterDocx, type DocLogo } from "@/lib/office";
import { getDocEvent, getDocument, getTemplates, orgLogoBytes } from "@/lib/documentos";
import { getEventContext } from "@/lib/data";
import { builtinByKey, formatDateEs, renderClauses } from "@mando/core/master-docs";
import { fitLogo, imageInfo } from "@mando/core/brief-export";
import { formatTime, zonedDate, zoneLabel } from "@mando/core/time";

function toLogo(bytes: Uint8Array, maxW: number, maxH: number): DocLogo | null {
  const info = imageInfo(bytes);
  if (!info) return null;
  return { data: Buffer.from(bytes), type: info.type, ...fitLogo(info, maxW, maxH) };
}

function dataUrlLogo(dataUrl: string): DocLogo | null {
  const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl);
  return m ? toLogo(Buffer.from(m[1], "base64"), 200, 80) : null;
}

const stamp = (iso: string, tz: string) => `${formatDateEs(zonedDate(iso, tz))}, ${formatTime(iso, tz)} (${zoneLabel(tz)})`;

function fileResponse(buffer: Buffer, name: string) {
  const safe = name.replace(/[\\/:*?"<>|]+/g, " ").trim();
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${safe.replace(/[^\x20-\x7e]/g, "_")}.docx"; filename*=UTF-8''${encodeURIComponent(safe)}.docx`,
      "Cache-Control": "private, no-store",
    },
  });
}

const notFound = () => new Response("No encontrado", { status: 404 });

export async function generatedDocWord(docId: string): Promise<Response> {
  const doc = await getDocument(docId);
  if (!doc) return notFound();
  const [ctx, event] = await Promise.all([getEventContext(doc.eventId), getDocEvent(doc.eventId)]);
  if (!ctx?.isTeam || !event) return notFound();
  const { templates } = await getTemplates(event.orgId, true);
  const t = templates.find((x) => x.key === doc.templateKey) ?? builtinByKey(doc.templateKey);
  const logoRaw = await orgLogoBytes(event.orgId).catch(() => null);
  const tz = event.timezone;
  const buffer = await buildMasterDocx({
    logo: logoRaw ? toLogo(logoRaw.data, 150, 52) : null,
    orgName: event.orgName,
    eventName: event.name,
    serviceCode: event.serviceCode,
    title: doc.templateTitle,
    number: doc.number,
    dateLabel: stamp(doc.createdAt, tz),
    body: doc.body,
    items: t?.items || doc.items.length ? doc.items : null,
    signers: doc.signers.map((s) => {
      const sig = doc.signatures[s.role];
      return {
        label: s.label,
        name: sig?.name ?? doc.data[`${s.role}_nombre`] ?? "",
        image: sig ? dataUrlLogo(sig.image) : null,
        signedAt: sig?.signed_at ? stamp(sig.signed_at, tz) : null,
      };
    }),
    footer: `Generado en MANDO el ${stamp(doc.createdAt, tz)}${doc.createdByName ? ` por ${doc.createdByName}` : ""}. Huella sha256 del original: ${doc.sha256}. Esta copia en Word es editable: el original firmado vive en MANDO.`,
    annulled: doc.status === "anulado" ? `Motivo: ${doc.annulReason ?? ""}` : null,
  });
  return fileResponse(buffer, `${doc.number} ${doc.templateTitle}`);
}

export async function blankTemplateWord(eventId: string, key: string): Promise<Response> {
  const [ctx, event] = await Promise.all([getEventContext(eventId), getDocEvent(eventId)]);
  if (!ctx?.isTeam || !event) return notFound();
  const { templates } = await getTemplates(event.orgId);
  const t = templates.find((x) => x.key === key);
  if (!t) return notFound();
  const logoRaw = await orgLogoBytes(event.orgId).catch(() => null);
  const buffer = await buildMasterDocx({
    logo: logoRaw ? toLogo(logoRaw.data, 150, 52) : null,
    orgName: event.orgName,
    eventName: event.name,
    serviceCode: event.serviceCode,
    title: t.title,
    number: `${t.prefix}-____`,
    dateLabel: "Fecha: ____/____/______",
    body: renderClauses(t.clauses, {}, { evento: event.name, numero: "", fecha: "" }),
    items: t.items ? [] : null,
    signers: t.signers.map((s) => ({ label: s.label, name: "", image: null, signedAt: null })),
    footer: "Molde de MANDO para llenar a mano. Súbelo firmado al «Archivo del evento» o genéralo en MANDO para que reciba su número.",
    annulled: null,
  });
  return fileResponse(buffer, `${t.title} (molde)`);
}
