import { describe, expect, it } from "vitest";
import { ACCENTS, accentOf, coverPath, DEFAULT_ACCENT } from "../src/look";

// Colores del semáforo y de los estados: la cartilla no puede parecerse a ellos.
const RESERVED = ["#ff2d55", "#1cf2a0", "#ff8a1f"];
const hue = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return null;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

describe("cartilla de acentos", () => {
  it("viene con el amarillo MANDO primero y sin claves repetidas", () => {
    expect(DEFAULT_ACCENT.clave).toBe("mando");
    expect(new Set(ACCENTS.map((a) => a.clave)).size).toBe(ACCENTS.length);
  });
  it("ningún color se confunde con el rojo, el verde o el naranja del semáforo", () => {
    for (const a of ACCENTS) {
      const h = hue(a.color);
      if (h === null) continue;
      for (const r of RESERVED) {
        const diff = Math.abs(h - (hue(r) as number));
        expect(Math.min(diff, 360 - diff), `${a.nombre} vs ${r}`).toBeGreaterThan(14);
      }
    }
  });
  it("un color desconocido vuelve al de MANDO", () => {
    expect(accentOf("rojo")).toBe(DEFAULT_ACCENT);
    expect(accentOf("violeta").nombre).toBe("Violeta");
  });
  it("la portada va en la carpeta de marcas del evento y solo como imagen", () => {
    expect(coverPath("e1", "x", "Foto.JPG")).toBe("e1/marcas/portada-x.jpg");
    expect(coverPath("e1", "x", "brief.pdf")).toBeNull();
  });
});
