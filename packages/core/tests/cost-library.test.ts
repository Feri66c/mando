import { describe, expect, it } from "vitest";
import { cleanDraftItems, conceptKey, estimateInvestment, marketChecks, parseCsv, rowsToText, type CostStat } from "../src/cost-library";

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

  it("estima el rango de inversión con la biblioteca y lo que falta con la IA", () => {
    const est = estimateInvestment(
      [
        { conceptKey: "anfitriona", concept: "Anfitriona", rubro: "STF", unit: "jornada", quantity: 10, days: 2, aiUnitUsd: 99, reason: "" },
        { conceptKey: "toldo", concept: "Toldo", rubro: "ESC", unit: "unidad", quantity: 2, days: 1, aiUnitUsd: 100, reason: "" },
      ],
      STATS,
    );
    expect(est.lines[0]).toMatchObject({ fromLibrary: true, unitUsd: 40, subtotalUsd: 800 });
    expect(est.lines[1]).toMatchObject({ fromLibrary: false, unitUsd: 100, subtotalUsd: 200 });
    expect(est.floorUsd).toBe(1000);
    expect(est.ceilingUsd).toBe(1150);
    expect(est.libraryShare).toBe(0.8);
  });
});
