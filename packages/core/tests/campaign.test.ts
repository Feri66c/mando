import { describe, expect, it } from "vitest";
import {
  actionDays,
  addDays,
  checkCampaignActions,
  checkCampaignDates,
  fixRange,
  nextAction,
  nextDate,
  pointCode,
  repeatDates,
  resizePoints,
  summarizeCampaign,
} from "../src/campaign";

describe("campañas con varias fechas", () => {
  it("suma días cruzando meses y años", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-02-28", 7)).toBe("2027-03-07");
    expect(addDays("mal", 1)).toBe("");
  });

  it("la fecha siguiente copia hora y lugar, un día después", () => {
    expect(nextDate({ fecha: "2026-12-10", hora: "18:00", nombre: "Día 1", lugar: "Stand A" })).toEqual({
      fecha: "2026-12-11",
      hora: "18:00",
      nombre: "",
      lugar: "Stand A",
    });
    expect(nextDate(undefined).hora).toBe("10:00");
  });

  it("repite cada día o cada semana", () => {
    const d = repeatDates("2026-12-01", "09:30", 3, "semana");
    expect(d.map((x) => x.fecha)).toEqual(["2026-12-01", "2026-12-08", "2026-12-15"]);
    expect(d[2].nombre).toBe("Semana 3");
    expect(repeatDates("2026-12-01", "09:30", 500, "dia")).toHaveLength(60);
  });

  it("revisa la lista antes de crear", () => {
    expect(checkCampaignDates([])).toMatch(/al menos una/);
    expect(checkCampaignDates([{ fecha: "2026-12-01", hora: "", nombre: "", lugar: "" }])).toMatch(/fecha 1/);
    expect(checkCampaignDates(repeatDates("2026-12-01", "10:00", 2, "dia"))).toBeNull();
  });

  it("resume estados, alertas, avance y la próxima fecha", () => {
    const s = summarizeCampaign(
      [
        { id: "a", status: "closed", startsAt: "2026-12-01T15:00:00Z", archived: false, openAlerts: 0 },
        { id: "b", status: "planned", startsAt: "2026-12-03T15:00:00Z", archived: false, openAlerts: 2 },
        { id: "c", status: "planned", startsAt: "2026-12-05T15:00:00Z", archived: false, openAlerts: 1 },
        { id: "d", status: "planned", startsAt: "2026-12-02T15:00:00Z", archived: true, openAlerts: 5 },
      ],
      new Date("2026-12-02T00:00:00Z"),
    );
    expect(s).toMatchObject({ total: 3, closed: 1, planned: 2, live: 0, openAlerts: 3, nextId: "b", progress: 33 });
    expect(s.first).toBe("2026-12-01T15:00:00Z");
  });
});

describe("acciones y puntos (decisión 132)", () => {
  const patrias = {
    nombre: "Activación Fiestas Patrias",
    desde: "2027-07-21",
    hasta: "2027-07-30",
    central: "2027-07-28",
    hora: "10:00",
    puntos: [
      { ciudad: "Lima", lugar: "Jockey Plaza", responsable: "Ana" },
      { ciudad: "Arequipa", lugar: "Real Plaza", responsable: "" },
    ],
  };

  it("valida nombre, rango y día central dentro del rango", () => {
    expect(checkCampaignActions([patrias])).toBeNull();
    expect(checkCampaignActions([])).toMatch(/al menos una acción/);
    expect(checkCampaignActions([{ ...patrias, nombre: " " }])).toMatch(/nombre de la acción 1/);
    expect(checkCampaignActions([patrias, { ...patrias, hasta: "2027-07-01" }])).toMatch(/acción 2.*hasta/);
    expect(checkCampaignActions([{ ...patrias, central: "2027-08-02" }])).toMatch(/dentro de su rango/);
    expect(checkCampaignActions([{ ...patrias, hora: "" }])).toMatch(/día central/);
  });

  it("arma la siguiente acción, ajusta puntos y rangos", () => {
    const next = nextAction(patrias);
    expect(next).toMatchObject({ desde: "2027-07-31", hasta: "2027-07-31", central: "2027-07-31", hora: "10:00" });
    expect(next.puntos.map((p) => p.ciudad)).toEqual(["Lima", "Arequipa"]);
    expect(resizePoints(patrias.puntos, 3)).toHaveLength(3);
    expect(resizePoints(patrias.puntos, 1)[0].lugar).toBe("Jockey Plaza");
    expect(resizePoints(patrias.puntos, 0)).toHaveLength(1);
    expect(fixRange({ ...patrias, desde: "2027-08-01" })).toMatchObject({ hasta: "2027-08-01", central: "2027-08-01" });
    expect(actionDays("2027-07-21", "2027-07-30")).toBe(10);
    expect(pointCode("CP-20271204-0001", 1, 2)).toBe("CP-20271204-0001-A1-P2");
  });
});
