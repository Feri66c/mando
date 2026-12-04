import { describe, expect, it } from "vitest";
import { briefFileKind, docxXmlToText } from "@mando/core/brief-file";

describe("Adjuntar el brief", () => {
  it("reconoce PDF, capturas, Word y texto; un .doc antiguo no", () => {
    expect(briefFileKind("Brief Sublime.PDF", "")).toBe("pdf");
    expect(briefFileKind("IMG_2231.HEIC", "")).toBe("image");
    expect(briefFileKind("captura.png", "image/png")).toBe("image");
    expect(briefFileKind("brief.docx", "")).toBe("word");
    expect(briefFileKind("notas.txt", "text/plain")).toBe("text");
    expect(briefFileKind("viejo.doc", "application/msword")).toBeNull();
  });
  it("saca el texto de un Word: un párrafo por línea y sin etiquetas", () => {
    const xml =
      '<w:document><w:body><w:p><w:r><w:t>Día de la Sonrisa</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t xml:space="preserve">Aforo: </w:t></w:r><w:r><w:t>5 000 &amp; más</w:t></w:r></w:p>' +
      "<w:p><w:r><w:t>Lugar</w:t><w:tab/><w:t>Estadio</w:t></w:r></w:p></w:body></w:document>";
    expect(docxXmlToText(xml)).toBe("Día de la Sonrisa\nAforo: 5 000 & más\nLugar\tEstadio");
  });
});
