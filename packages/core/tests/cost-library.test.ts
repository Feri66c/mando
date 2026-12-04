import { describe, expect, it } from "vitest";
import { cleanDraftItems, conceptKey, estimateInvestment, marketChecks, parseCsv, rowsToText, starMark, type CostStat } from "../src/cost-library";

const STATS: CostStat[] = [
  { conceptKey: "anfitriona", concept: "Anfitriona", rubro: "STF", unit: "jornada", samples: 4, sources: 3, minUsd: 30, avgUsd: 40, maxUsd: 55, lastYear: 2025 },
  { conceptKey: "pantalla-led-m2", concept: "Pantalla LED", rubro: "VID", unit: "m²", samples: 2, sources: 2, minUsd: 20, avgUsd: 25, maxUsd: 30, lastYear: 2024 },
];

describe("biblioteca de costos", () => {
  it("arma claves comunes sin tildes ni símbolos", () => {
    expect(conceptKey("Pantalla LED (m²)")).toBe("pantalla-led-m2");
    expect(conceptKey("  Anfitriona / Promotora ")).toBe("anfitriona-promotora");
    expect(conceptKey("¡!")).toBe("partida");
  });

  it("limpia lo que devuelve la IA", () => {
    const items = cleanDraftItems([
      { concept: "Anfitriona", conceptKey: "Anfitriona", rubro: "stf", unitCost: "S/ 1,250.50", quantity: 0, days: 2 },
      { concept: "", unitCost: 10 },
      { concept: "Sin precio", unitCost: "—" },
      { concept: "Gratis", unitCost: 0, rubro: "XYZ" },
    ]);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ rubro: "STF", conceptKey: "anfitriona", unitCost: 1250.5, quantity: 1, days: 2, include: true });
    expect(items[1]).toMatchObject({ rubro: "PRD", include: false });
  });

  it("lee CSV con punto y coma y comillas", () => {
    const rows = parseCsv('Partida;Cant;Precio\n"Anfitriona; turno";6;150\n\nFlete;2;375\n');
    expect(rows).toEqual([["Partida", "Cant", "Precio"], ["Anfitriona; turno", "6", "150"], ["Flete", "2", "375"]]);
    expect(rowsToText(rows)).toContain("Anfitriona; turno | 6 | 150");
  });

  it("avisa cuando una partida está debajo del mínimo de mercado", () => {
    const checks = marketChecks(
      [
        { title: "Anfitriona", conceptKey: null, unitCost: 100 },
        { title: "Pantalla", conceptKey: "pantalla-led-m2", unitCost: 100 },
        { title: "Algo nuevo", conceptKey: null, unitCost: 5 },
      ],
      STATS,
      3.75,
    );
    expect(checks).toHaveLength(2);
    expect(checks[0]).toMatchObject({ below: true, min: 112.5, avg: 150 });
    expect(checks[1].below).toBe(false);
  });

  it("estima el rango de inversión con su valoración por asteriscos", () => {
    const L = { rubro: "PRD", unit: "unidad", days: 1, reason: "" };
    const est = estimateInvestment(
      [
        { ...L, conceptKey: "anfitriona", concept: "Anfitriona", quantity: 10, days: 2, aiUnitUsd: 99, confidence: "mercado" },
        { ...L, conceptKey: "toldo", concept: "Toldo", quantity: 2, aiUnitUsd: 100, confidence: "mercado" },
        { ...L, conceptKey: "dron-show", concept: "Show de drones", quantity: 1, aiUnitUsd: 50, confidence: "sui_generis" },
        { ...L, conceptKey: "permiso-raro", concept: "Permiso especial", quantity: 1, aiUnitUsd: 500, confidence: "desconocido" },
      ],
      STATS,
    );
    expect(est.lines.map((l) => l.stars)).toEqual([3, 2, 1, 0]);
    expect(est.lines[0]).toMatchObject({ unitUsd: 40, subtotalUsd: 800 });
    expect(est.lines[3].subtotalUsd).toBe(0);
    expect(est.floorUsd).toBe(1050);
    expect(est.ceilingUsd).toBe(1207.5);
    expect(est.byStars[3]).toEqual({ count: 1, subtotalUsd: 800 });
    expect(est.byStars[0]).toEqual({ count: 1, subtotalUsd: 0 });
    expect(starMark(0)).toBe("0");
  });
});

import { classifyRead, folderHints, isBulkReadable } from "../src/cost-library";

describe("carga masiva", () => {
  it("lee las pistas de la carpeta y deja fuera lo oculto", () => {
    expect(folderHints("Conciertos/2024/Lima/ppto final.xlsx")).toEqual({ folder: "Conciertos/2024/Lima", name: "ppto final.xlsx", year: 2024 });
    expect(folderHints("suelto.pdf").year).toBeNull();
    expect(isBulkReadable("__MACOSX/a/b.xlsx")).toBe(false);
    expect(isBulkReadable("a/~$b.xlsx")).toBe(false);
    expect(isBulkReadable("a/b.XLSX")).toBe(true);
    expect(isBulkReadable("a/b.exe")).toBe(false);
  });

  const base = { title: "T", eventType: "Feria", country: "Perú", city: "Lima", currency: "PEN", year: null, notes: "", doubts: [] as string[] };
  const item = cleanDraftItems([{ concept: "Anfitriona", unitCost: 150 }]);

  it("entra solo si no hay dudas", () => {
    const r = classifyRead({ ...base, items: item }, { origin: "propio", foreignAdjustPct: 60 }, 2023);
    expect(r.status).toBe("done");
    expect(r.source).toMatchObject({ budget_year: 2023, adjust_pct: 100, origin: "propio" });
  });

  it("otro país se ajusta; sin moneda o sin partidas va a dudas", () => {
    expect(classifyRead({ ...base, country: "EE.UU.", currency: "USD", items: item }, { origin: "propio", foreignAdjustPct: 60 }, null).source).toMatchObject({ adjust_pct: 60, origin: "referencia" });
    expect(classifyRead({ ...base, currency: "??", items: item }, { origin: "propio", foreignAdjustPct: 60 }, null).status).toBe("review");
    expect(classifyRead({ ...base, items: [] }, { origin: "propio", foreignAdjustPct: 60 }, null).doubts[0]).toMatch(/No encontré/);
  });
});
