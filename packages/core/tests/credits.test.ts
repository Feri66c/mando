import { describe, expect, it } from "vitest";
import type { ChainMember } from "@mando/core/command";
import { cargoOf, creditCount, creditSections, creditsText, rollSeconds } from "@mando/core/credits";

const m = (id: string, name: string, level: number | null, area: string | null = null, title: string | null = null): ChainMember => ({
  profileId: id, fullName: name, title, role: level === 1 ? "backend" : "producer", level, areaId: area, areaName: area,
  reportsTo: null, reportsToName: null, visibility: "completa", subordinates: 0, active: true,
});

describe("créditos del evento", () => {
  it("ordena por jerarquía: general, campo, cada área (coordinación arriba) y al final el equipo sin área", () => {
    const sections = creditSections([
      m("t1", "Beto", 4, "Sonido"),
      m("c1", "Tatiana", 3, "Sonido", "Jefa de sonido"),
      m("x", "Zoe", 4),
      m("p", "Pía", 2),
      m("b", "Fer", 1),
      m("l", "Ana", 3, "Luces"),
    ]);
    expect(sections.map((s) => `${s.title}: ${s.people.map((p) => `${p.fullName} (${p.cargo})`).join(", ")}`)).toEqual([
      "Producción general: Fer (Productor general)",
      "Producción de campo: Pía (Productor de campo)",
      "Luces: Ana (Coordinación)",
      "Sonido: Tatiana (Jefa de sonido), Beto (Técnicos y proveedores)",
      "Equipo: Zoe (Técnicos y proveedores)",
    ]);
    expect(creditCount(sections)).toBe(6);
  });

  it("sin nadie, no hay secciones vacías", () => {
    expect(creditSections([])).toEqual([]);
  });

  it("el cargo escrito manda; sin cargo, el del nivel; el backend sin nivel es productor general", () => {
    expect(cargoOf({ title: "  Stage manager ", level: 3, role: "producer" })).toBe("Stage manager");
    expect(cargoOf({ title: null, level: null, role: "backend" })).toBe("Productor general");
    expect(cargoOf({ title: "", level: null, role: "producer" })).toBe("Equipo");
  });

  it("arma el texto para WhatsApp con secciones y marcas", () => {
    const text = creditsText("Récord de marinera", "sábado 12 de diciembre", creditSections([m("b", "Fer", 1), m("a", "Ana", 3, "Luces")]), ["Sodimac"]);
    expect(text).toContain("🎬 *Créditos · Récord de marinera*");
    expect(text).toContain("*LUCES*\nAna · Coordinación");
    expect(text).toContain("Para Sodimac");
  });

  it("la rueda dura lo justo para leer: ni menos de 20 s ni más de 3 min", () => {
    expect(rollSeconds([])).toBe(20);
    const many = creditSections(Array.from({ length: 200 }, (_, i) => m(String(i), `P${i}`, 4, `A${i % 9}`)));
    expect(rollSeconds(many)).toBe(180);
  });
});
