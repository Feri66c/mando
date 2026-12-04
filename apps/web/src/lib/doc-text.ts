import "server-only";
import { inflateRawSync } from "node:zlib";
import { docxXmlToText } from "@mando/core/brief-file";

/**
 * El texto de un Word (.docx). Un .docx es un zip: se busca word/document.xml en su índice y se descomprime.
 * Sin librerías extra; devuelve null si el archivo no es un Word válido.
 */
export function docxText(buf: Buffer): string | null {
  // Fin del índice central: firma 0x06054b50, buscada desde el final.
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  for (let n = 0; n < count && at + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen);
    if (name === "word/document.xml") {
      if (buf.readUInt32LE(local) !== 0x04034b50) return null;
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const raw = buf.subarray(start, start + size);
      const xml = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : null;
      return xml ? docxXmlToText(xml.toString("utf8")) : null;
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}
