// Adjuntar el brief (decisión 120): qué archivos se aceptan y cómo se saca el texto de un Word.

export type BriefFileKind = "pdf" | "image" | "word" | "text";

export const BRIEF_FILE_ACCEPT =
  "application/pdf,.pdf,image/*,.heic,.heif,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.txt,.md,text/plain";

/** Qué tipo de brief es, por su nombre o su tipo. null = no se puede leer (por ejemplo, un .doc antiguo). */
export function briefFileKind(name: string, mime: string): BriefFileKind | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "heic", "heif", "gif"].includes(ext)) return "image";
  if (ext === "docx" || mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "word";
  if (mime.startsWith("text/") || ["txt", "md"].includes(ext)) return "text";
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** El texto de word/document.xml: un párrafo por línea, sin etiquetas. */
export function docxXmlToText(xml: string): string {
  return xml
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e] ?? m;
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
