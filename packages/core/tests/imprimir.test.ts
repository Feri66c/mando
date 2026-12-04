import { describe, expect, it } from "vitest";
import {
  BUDGET_MODULE,
  budgetPartsWithPrint,
  canPrintBudget,
  canPrintModule,
  composeCustomTemplate,
  customModule,
  pickPrintable,
  printSettings,
} from "../src/custom-event";

describe("qué se imprime (decisión 128)", () => {
  it("el presupuesto desglosado existe en el catálogo", () => {
    expect(customModule(BUDGET_MODULE)).not.toBeNull();
  });

  it("todo nace sin impresión", () => {
    const t = composeCustomTemplate("Feria", [BUDGET_MODULE, "proveedores"]);
    expect(t.imprimibles).toEqual([]);
    expect(canPrintBudget(t, "producer")).toBe(false);
    expect(canPrintBudget(t, "backend")).toBe(true);
  });

  it("solo guarda lo encendido que además está en el evento", () => {
    const t = composeCustomTemplate("Feria", ["proveedores", BUDGET_MODULE], ["proveedores", "exterior", "no-existe"]);
    expect(t.imprimibles).toEqual(["proveedores"]);
    expect(pickPrintable(["proveedores"], ["proveedores", "proveedores"])).toEqual(["proveedores"]);
  });

  it("encendido, quien lo ve puede imprimirlo", () => {
    const t = composeCustomTemplate("Feria", [BUDGET_MODULE, "proveedores"], [BUDGET_MODULE]);
    expect(canPrintBudget(t, "producer")).toBe(true);
    expect(canPrintModule(t, "viewer", "proveedores")).toBe(false);
    expect(canPrintModule(t, "backend", "proveedores")).toBe(true);
  });

  it("lee plantillas viejas o sin componentes sin romperse", () => {
    expect(printSettings(null)).toEqual({ modules: [], printable: [] });
    expect(printSettings({ clave: "feria", piezas: [] })).toEqual({ modules: [], printable: [] });
    expect(printSettings({ modulos: ["proveedores"], imprimibles: ["proveedores", BUDGET_MODULE] }).printable).toEqual(["proveedores"]);
    expect(canPrintBudget({ clave: "feria" }, "producer")).toBe(false);
  });

  it("marca cada partida según su componente", () => {
    const t = composeCustomTemplate("Feria", [BUDGET_MODULE, "proveedores"], ["proveedores"]);
    const parts = budgetPartsWithPrint(t, "producer");
    expect(parts.find((p) => p.part === "Proveedores")?.printable).toBe(true);
    expect(parts.find((p) => p.part === "Producción")?.printable).toBe(false);
    expect(budgetPartsWithPrint(t, "backend").every((p) => p.printable)).toBe(true);
  });
});
