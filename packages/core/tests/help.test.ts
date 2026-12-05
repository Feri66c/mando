import { describe, expect, it } from "vitest";
import { helpFor } from "../src/help";

describe("helpFor", () => {
  it("encuentra la ayuda por título exacto, sin importar tildes ni mayúsculas", () => {
    expect(helpFor("Toldos o carpas")?.que_es).toMatch(/sol y la lluvia/);
    expect(helpFor("INSPECCION DE ESTRUCTURAS")?.adjunta).toMatch(/acta/i);
  });
  it("usa palabras clave para ítems escritos a mano", () => {
    expect(helpFor("Carpa adicional para backstage", "escenario")?.que_es).toMatch(/Cobertura/);
    expect(helpFor("SCTR de los riggers", "seguridad")?.que_es).toMatch(/Trabajo de Riesgo/);
  });
  it("cae en la ayuda de la categoría y si no hay nada devuelve null", () => {
    expect(helpFor("Vallas separadoras", "otros")?.que_es).toMatch(/adicional/);
    expect(helpFor("Algo raro")).toBeNull();
  });
});
