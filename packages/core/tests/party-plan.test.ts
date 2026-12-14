import { describe, expect, it } from "vitest";
import { INVITE_TEMPLATES, PARTY_STYLES, coverage, inviteTemplate, inviteMessage, inviteText, missingFrom, suggestFor, voteLeader } from "../src/party-plan";

describe("After Party · el plan de la fiesta", () => {
  it("cada plan tiene nombre, una línea y su lista; las claves no se repiten", () => {
    expect(new Set(PARTY_STYLES.map((s) => s.key)).size).toBe(PARTY_STYLES.length);
    for (const s of PARTY_STYLES) {
      expect(s.name.length).toBeGreaterThan(3);
      expect(s.needs.length).toBeGreaterThan(3);
      expect(s.key).toMatch(/^[a-z_]{2,40}$/);
    }
  });

  it("las cantidades salen de cuántos van", () => {
    const para8 = Object.fromEntries(suggestFor("pollada", 8).map((s) => [s.title, s.qty]));
    expect(para8["Pollo a la brasa"]).toBe("2 pollos");
    expect(para8["Chelas"]).toBe("24 chelas");
    expect(para8["Hielo"]).toBe("2 bolsas");
    expect(para8["Cremas y ají"]).toBe("que no falten");
    const parrilla = Object.fromEntries(suggestFor("parrilla", 5).map((s) => [s.title, s.qty]));
    expect(parrilla["Carne para la parrilla"]).toBe("1 kilo y medio");
    expect(parrilla["Carbón"]).toBe("1 bolsa");
    expect(suggestFor("parrilla", 1).find((s) => s.title === "Carne para la parrilla")?.qty).toBe("medio kilo");
  });

  it("sin plan no sugiere nada y sin confirmados no inventa cantidades", () => {
    expect(suggestFor(null, 8)).toEqual([]);
    expect(suggestFor("no_existe", 8)).toEqual([]);
    expect(suggestFor("piqueo", 0).find((s) => s.title === "Chelas")).toMatchObject({ qty: "", serves: null });
  });

  it("de lo sugerido quita lo que ya está en la lista, sin fijarse en mayúsculas", () => {
    const faltan = missingFrom("chelas", 6, ["chelas", " HIELO "]).map((s) => s.title);
    expect(faltan).not.toContain("Chelas");
    expect(faltan).not.toContain("Hielo");
    expect(faltan).toContain("Piqueo");
  });

  it("dice si alcanza o para cuántos falta", () => {
    expect(coverage(null, 8)).toBeNull();
    expect(coverage(8, 8)).toEqual({ ok: true, text: "Alcanza para los 8" });
    expect(coverage(6, 8)).toEqual({ ok: false, text: "Alcanza para 6 de 8: falta para 2" });
    expect(coverage(4, 0)).toBeNull();
  });

  it("la invitación sale de los datos del evento", () => {
    const text = inviteText({ event: "SUBLIME", days: 12, activities: 13, team: 9 }, "parrilla");
    expect(text).toContain("SUBLIME");
    expect(text).toContain("Fueron 12 jornadas intensas");
    expect(text).toContain("13 actividades");
    expect(text).toContain("equipo de 9");
    expect(text).toContain("Se arma parrillita y carnes.");
    expect(inviteText({ event: "Feria", days: 0, activities: 0, team: 1 }, null)).toBe("Se acabó la chamba de Feria y toca celebrar. Fueron días intensos entre técnica y coordinación. Nos lo merecemos.");
  });

  it("el mensaje para WhatsApp lleva día, lugar y enlace solo si existen", () => {
    expect(inviteMessage({ title: "After Party", text: "Vamos.", when: null, place: null, link: null })).toBe("*After Party*\n\nVamos.");
    expect(inviteMessage({ title: "After Party", text: "Vamos.", when: "vie 25", place: "Casa", link: "https://x" })).toBe("*After Party*\n\nVamos.\n\nCuándo: vie 25\nDónde: Casa\n\nConfirma y di qué llevas: https://x");
  });

  it("con empate no hay ganador de la votación", () => {
    expect(voteLeader([])).toBeNull();
    expect(voteLeader([{ style: "parrilla", n: 3 }, { style: "piqueo", n: 1 }])).toEqual({ style: "parrilla", n: 3, tied: false });
    expect(voteLeader([{ style: "parrilla", n: 2 }, { style: "piqueo", n: 2 }])?.tied).toBe(true);
  });

  it("las plantillas de la invitación tienen frase y foto, y sin elegir sale «Nos merecemos celebrar»", () => {
    expect(INVITE_TEMPLATES).toHaveLength(4);
    expect(new Set(INVITE_TEMPLATES.map((t) => t.key)).size).toBe(4);
    for (const t of INVITE_TEMPLATES) {
      expect(t.key).toMatch(/^[a-z_]{2,40}$/);
      expect(t.photo).toBe(`/after-party/invitacion-${t.key}.jpg`);
      expect(t.alt.length).toBeGreaterThan(20);
    }
    expect(inviteTemplate("chelas").phrase).toBe("¡Felicidad! ¡Por fin unas chelas!");
    expect(inviteTemplate(null).key).toBe("celebrar");
    expect(inviteTemplate("ya_no_existe").key).toBe("celebrar");
  });
});
