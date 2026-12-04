import { describe, expect, it } from "vitest";
import { BRIEF_SECTIONS, briefReadyToLaunch, composeBrief, normalizeSections, sameBrief } from "../src/brief-approval";

describe("brief aprobado antes de crear el evento", () => {
  it("ordena las secciones, junta repetidas y quita las vacías o desconocidas", () => {
    const s = normalizeSections([
      { clave: "necesita", texto: "Escenario" },
      { clave: "que", texto: " Lanzamiento " },
      { clave: "otra", texto: "x" },
      { clave: "objetivo", texto: "  " },
      { clave: "necesita", texto: "Sonido" },
    ]);
    expect(s.map((x) => x.clave)).toEqual(["que", "necesita"]);
    expect(s[0]).toEqual({ clave: "que", titulo: "Qué es", texto: "Lanzamiento" });
    expect(s[1].texto).toBe("Escenario\nSonido");
  });

  it("arma el texto con títulos en mayúsculas", () => {
    const text = composeBrief(normalizeSections([{ clave: "que", texto: "Feria" }, { clave: "no_falla", texto: "La luz" }]));
    expect(text).toBe("QUÉ ES\nFeria\n\nLO QUE NO PUEDE FALLAR\nLa luz");
  });

  it("tiene seis secciones fijas", () => {
    expect(BRIEF_SECTIONS).toHaveLength(6);
  });

  it("sin brief se puede crear; con brief, solo el aprobado", () => {
    expect(briefReadyToLaunch("", null)).toBe(true);
    expect(briefReadyToLaunch("Hola", null)).toBe(false);
    expect(briefReadyToLaunch("Hola  mundo", "Hola mundo")).toBe(true);
    expect(briefReadyToLaunch("Hola mundo!", "Hola mundo")).toBe(false);
    expect(sameBrief(" a\nb ", "a b")).toBe(true);
  });
});
