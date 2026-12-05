import { describe, expect, it } from "vitest";
import {
  BUILTIN_TEMPLATES,
  cleanItems,
  cleanPrefix,
  formatNumber,
  mergeTemplates,
  missingFields,
  renderClauses,
  rightsStatus,
  safeFileName,
} from "../src/master-docs";

describe("Documentos máster (decisión 144)", () => {
  it("trae ocho moldes con clave y prefijo únicos, y cada {{campo}} existe en el molde", () => {
    expect(BUILTIN_TEMPLATES).toHaveLength(8);
    expect(new Set(BUILTIN_TEMPLATES.map((t) => t.key)).size).toBe(8);
    expect(new Set(BUILTIN_TEMPLATES.map((t) => t.prefix)).size).toBe(8);
    for (const t of BUILTIN_TEMPLATES) {
      const keys = new Set([...t.fields.map((f) => f.key), "evento", "numero", "fecha", "lugar_evento"]);
      for (const m of t.clauses.matchAll(/\{\{([a-z0-9_]+)\}\}/g)) expect(keys, `${t.key}: ${m[1]}`).toContain(m[1]);
      expect(t.signers.length).toBeGreaterThanOrEqual(2);
      if (t.expires) expect(t.fields.map((f) => f.key)).toEqual(expect.arrayContaining(["proposito", "vigente_hasta"]));
    }
  });

  it("llena las cláusulas, escribe las fechas en español y deja línea donde falta", () => {
    const out = renderClauses("Recibe {{recibe_nombre}} el {{fecha}} hasta {{vigente_hasta}}; empresa {{recibe_empresa}}.", { recibe_nombre: "Ana", vigente_hasta: "2027-03-05" }, { evento: "X", numero: "CARGO-0001", fecha: "hoy" });
    expect(out).toBe("Recibe Ana el hoy hasta 5 de marzo de 2027; empresa ________________.");
  });

  it("pide lo obligatorio", () => {
    const t = BUILTIN_TEMPLATES.find((x) => x.key === "derecho-imagen-menor")!;
    expect(missingFields(t, {})).toEqual(expect.arrayContaining(["Menor: nombre completo", "Para qué se usa la imagen", "Vigente hasta"]));
  });

  it("calcula el estado del derecho de imagen", () => {
    expect(rightsStatus("2027-01-10", "2026-12-05").key).toBe("vigente");
    expect(rightsStatus("2026-12-20", "2026-12-05")).toMatchObject({ key: "por_vencer", days: 15, label: "Vence en 15 días" });
    expect(rightsStatus("2026-12-05", "2026-12-05").label).toBe("Vence hoy");
    expect(rightsStatus("2026-12-04", "2026-12-05")).toMatchObject({ key: "vencido", label: "Venció hace 1 día" });
    expect(rightsStatus("2026-12-04", "2026-12-05", true).key).toBe("anulado");
  });

  it("une los ajustes de la organización y sus moldes propios", () => {
    const merged = mergeTemplates([
      { key: "cargo-recepcion", title: "Cargo", prefix: "CARGO", summary: null, clauses: "Texto propio", active: true, file_path: null, file_name: null },
      { key: "acta-entrega", title: "x", prefix: "ENT", summary: null, clauses: "", active: false, file_path: null, file_name: null },
      { key: "propio-abc", title: "Acta de vigilancia", prefix: "VIG", summary: null, clauses: "{{detalle}}", active: true, file_path: "org/1/moldes/a.docx", file_name: "a.docx" },
    ]);
    expect(merged.find((t) => t.key === "cargo-recepcion")?.clauses).toBe("Texto propio");
    expect(merged.find((t) => t.key === "acta-entrega")).toBeUndefined();
    expect(merged.find((t) => t.key === "propio-abc")).toMatchObject({ category: "otros", custom: true, fileName: "a.docx" });
  });

  it("limpia prefijos, ítems y nombres de archivo", () => {
    expect(cleanPrefix("vigilancia 1")).toBe("VIGILA");
    expect(cleanPrefix("Ñandú")).toBe("NANDU");
    expect(formatNumber("CARGO", 7)).toBe("CARGO-0007");
    expect(cleanItems([{ cantidad: "1", descripcion: "", serie: "", estado: "Bueno" }, { cantidad: " 2 ", descripcion: "Par LED", serie: "", estado: "Bueno" }])).toEqual([
      { cantidad: "2", descripcion: "Par LED", serie: "", estado: "Bueno" },
    ]);
    expect(safeFileName("Contrato ñandú (final).pdf")).toBe("Contrato-nandu-final-.pdf");
  });
});
