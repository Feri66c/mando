import { describe, expect, it } from "vitest";
import { buildBoard, clientFilePath, clientHeadline, countdown, overallPercent, parseClientView } from "../src/client-view";

const planning = [
  { key: "legal", ready: true, done: 3, total: 3, missing: [] },
  { key: "personal", ready: false, done: 2, total: 5, missing: [] },
  { key: "tecnico", ready: false, done: 4, total: 8, missing: [] },
  { key: "presupuesto", ready: false, done: 0, total: 1, missing: [] },
  { key: "aprobaciones", ready: false, done: 1, total: 4, missing: [] },
];

const base = parseClientView({
  preview: false,
  event: { name: "Lanzamiento", status: "planned", starts_at: "2026-12-12T15:00:00Z", timezone: "America/Lima", headline: null },
  planning,
  milestones: [
    { id: "m1", title: "Apertura de puertas", status: "pending", starts_at: "x", ends_at: "y" },
    { id: "m2", title: "Prueba de sonido", status: "done", starts_at: "x", ends_at: "y" },
  ],
  route: { total: 10, done: 4 },
  requests: [
    { id: "r1", kind: "mensaje", body: "Cambiar el logo", status: "open", at: "z" },
    { id: "r2", kind: "referencia", body: "Ya está", status: "resolved", at: "z" },
  ],
});

describe("Tablero del cliente", () => {
  it("arma las columnas sin presupuesto: cumplido, en proceso y en consulta", () => {
    const board = buildBoard(base);
    expect(board.map((c) => c.title)).not.toContain("Presupuesto");
    const by = (col: string) => board.filter((c) => c.column === col).map((c) => c.title);
    expect(by("cumplido")).toEqual(["Permisos y documentos", "Prueba de sonido"]);
    expect(by("proceso")).toEqual(["Equipo en campo", "Técnica y montaje", "Apertura de puertas"]);
    expect(by("consulta")).toEqual(["Tus aprobaciones", "Cambiar el logo"]); // lo resuelto ya no aparece
  });

  it("un hito en riesgo va en proceso con luz naranja", () => {
    const board = buildBoard({ ...base, milestones: [{ id: "m", title: "Show", status: "at_risk", startsAt: "", endsAt: "" }] });
    expect(board.find((c) => c.title === "Show")).toMatchObject({ column: "proceso", light: "naranja" });
  });
});

describe("Portada", () => {
  it("la frase del backend manda; si no hay, MANDO la arma con el avance", () => {
    expect(clientHeadline({ ...base, event: { ...base.event, headline: "Todo bajo control" } })).toBe("Todo bajo control");
    expect(clientHeadline(base)).toMatch(/^Preparación \d+ %, esperamos tus aprobaciones\.$/);
    const live = { ...base, event: { ...base.event, status: "live" } };
    expect(overallPercent(live)).toBe(40);
    expect(clientHeadline(live)).toBe("En vivo · 40 % del programa cumplido, esperamos tus aprobaciones.");
    expect(clientHeadline({ ...base, event: { ...base.event, status: "closed" } })).toMatch(/cumplido/);
  });

  it("cuenta regresiva", () => {
    const now = new Date("2026-12-10T15:00:00Z");
    expect(countdown("2026-12-12T15:00:00Z", now)?.label).toBe("Faltan 2 días");
    expect(countdown("2026-12-10T20:30:00Z", now)?.label).toBe("Faltan 5 h 30 min");
    expect(countdown("2026-12-09T15:00:00Z", now)?.label).toBe("Empezó");
    expect(countdown(null, now)).toBeNull();
  });
});

describe("Archivos del cliente", () => {
  it("van a la carpeta del cliente con un nombre limpio", () => {
    expect(clientFilePath("e1", "f1", "Referencia Escenario (final).JPG")).toBe("e1/cliente/f1-Referencia-Escenario-final-.JPG");
    expect(clientFilePath("e1", "f1", "ñandú.png")).toBe("e1/cliente/f1-nandu.png");
  });
});
