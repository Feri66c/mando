import { describe, expect, it } from "vitest";
import { guessAddress, normalizePlaceGuess, normalizeZoneSheet, placeShareText } from "../src/zone-sheet";

describe("ficha de zona", () => {
  it("limpia lo que devuelve la IA y descarta lo inválido", () => {
    const sheet = normalizeZoneSheet({
      lugar: "  Parque de la Exposición ",
      direccion: "Av. 28 de Julio, Cercado de Lima",
      resumen: "Zona de tráfico pesado en hora punta.",
      dificultad: "ALTA",
      avenidas: ["Av. 28 de Julio", "av. 28 de julio", "Paseo de la República", ""],
      ingresos: [{ tipo: "carga", detalle: "Puerta por Av. Garcilaso" }, { tipo: "raro", detalle: "Puerta 3" }, { tipo: "publico", detalle: "" }],
      servicios: [{ tipo: "clinica", nombre: "Hospital Rebagliati", detalle: "1,5 km" }, { tipo: "comisaria", nombre: "" }],
      punto: { lat: -12.06, lng: -77.03 },
      verificada: true,
    });
    expect(sheet).not.toBeNull();
    expect(sheet!.lugar).toBe("Parque de la Exposición");
    expect(sheet!.dificultad).toBe("alta");
    expect(sheet!.avenidas).toEqual(["Av. 28 de Julio", "Paseo de la República"]);
    expect(sheet!.ingresos).toEqual([
      { tipo: "carga", detalle: "Puerta por Av. Garcilaso" },
      { tipo: "otro", detalle: "Puerta 3" },
    ]);
    expect(sheet!.servicios).toHaveLength(1);
    expect(sheet!.punto).toEqual({ lat: -12.06, lng: -77.03 });
    expect(sheet!.verificada).toBe(true);
  });

  it("devuelve null si no hay nada útil", () => {
    expect(normalizeZoneSheet(null)).toBeNull();
    expect(normalizeZoneSheet({ lugar: "X" })).toBeNull();
  });
});

describe("corrección del lugar", () => {
  it("arma la búsqueda y la dirección final", () => {
    const g = normalizePlaceGuess({
      nombre: "Parque de la Exposición",
      direccion: "Av. 28 de Julio, Cercado de Lima, Lima",
      busqueda: "",
      corregido: true,
      nota: "Se llama Parque de la Exposición.",
      lat: -12.0625,
      lng: -77.0365,
    });
    expect(g).not.toBeNull();
    expect(g!.busqueda).toBe("Parque de la Exposición, Av. 28 de Julio, Cercado de Lima, Lima");
    expect(g!.aprox).toEqual({ lat: -12.0625, lng: -77.0365 });
    expect(guessAddress(g!)).toBe("Parque de la Exposición, Av. 28 de Julio, Cercado de Lima, Lima");
    expect(guessAddress({ nombre: "Jockey Plaza", direccion: "Jockey Plaza, Av. Javier Prado Este 4200" })).toBe("Jockey Plaza, Av. Javier Prado Este 4200");
  });

  it("si la IA no conoce el lugar, no hay sugerencia", () => {
    expect(normalizePlaceGuess({ encontrado: false, direccion: "x" })).toBeNull();
    expect(normalizePlaceGuess({ nombre: "algo" })).toBeNull();
  });

  it("arma el texto para WhatsApp", () => {
    expect(placeShareText({ name: "Jockey Plaza", address: "Av. Javier Prado Este 4200", google: "g", waze: "w" })).toBe(
      "Lugar del evento: Jockey Plaza\nDirección: Av. Javier Prado Este 4200\nGoogle Maps: g\nWaze: w",
    );
  });
});
