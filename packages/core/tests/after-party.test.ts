import { describe, expect, it } from "vitest";
import { balanceWords, countdown, deviation, igvIncluded, previewShares, readyToClose, reportCsv, soles } from "@mando/core/after-party";

describe("After Party: reparto antes de guardar", () => {
  it("partes iguales: los céntimos sobrantes van a la empresa", () => {
    const r = previewShares(100, "igual", [{ member: "e", value: 1 }, { member: "a", value: 1 }, { member: "b", value: 1 }], "e");
    expect(r).toEqual({ ok: true, shares: [{ member: "e", amount: 33.34 }, { member: "a", amount: 33.33 }, { member: "b", amount: 33.33 }] });
  });
  it("porcentajes deben sumar 100 y montos deben sumar el gasto", () => {
    expect(previewShares(100, "porcentaje", [{ member: "e", value: 60 }, { member: "c", value: 30 }], "e")).toMatchObject({ ok: false, error: /sumar 100/ });
    expect(previewShares(1200, "porcentaje", [{ member: "e", value: 60 }, { member: "c", value: 40 }], "e")).toEqual({
      ok: true,
      shares: [{ member: "e", amount: 720 }, { member: "c", amount: 480 }],
    });
    expect(previewShares(100, "monto", [{ member: "e", value: 60 }], "e")).toMatchObject({ ok: false });
    expect(previewShares(100, "monto", [{ member: "e", value: 60.5 }, { member: "a", value: 39.5 }], "e")).toMatchObject({ ok: true });
  });
  it("sin monto o sin personas no se puede repartir", () => {
    expect(previewShares(0, "igual", [{ member: "e", value: 1 }], "e")).toMatchObject({ ok: false });
    expect(previewShares(10, "igual", [], "e")).toMatchObject({ ok: false });
  });
});

describe("After Party: cifras y semáforo", () => {
  it("IGV incluido, soles y saldo en palabras", () => {
    expect(igvIncluded(354)).toBe(54);
    expect(soles(1180)).toBe("S/ 1,180.00");
    expect(balanceWords(1180)).toBe("Te deben S/ 1,180.00");
    expect(balanceWords(-30)).toBe("Debes S/ 30.00");
    expect(balanceWords(0.001)).toBe("Estás en cero");
  });
  it("desvíos: rojo sobre 10 %, naranja sobre 5 %", () => {
    expect(deviation(7200, 9600)).toEqual({ pct: 33.33, level: "rojo" });
    expect(deviation(2000, 2240)).toEqual({ pct: 12, level: "rojo" });
    expect(deviation(2000, 2110)).toEqual({ pct: 5.5, level: "naranja" });
    expect(deviation(3000, 2760).level).toBe("verde");
    expect(deviation(0, 1200).level).toBe("sin_presupuesto");
  });
  it("cuenta regresiva y cierre con todo en verde", () => {
    const now = Date.parse("2026-12-08T00:00:00Z");
    expect(countdown("2026-12-10T17:12:08Z", now)).toEqual({ text: "65:12:08", expired: false });
    expect(countdown("2026-12-07T00:00:00Z", now).expired).toBe(true);
    expect(readyToClose({ saldos_en_cero: true, nada_por_aprobar: true, pagos_con_constancia: true, retro_completa: true, hay_gastos: true })).toBe(true);
    expect(readyToClose({ saldos_en_cero: false, nada_por_aprobar: true, pagos_con_constancia: true, retro_completa: true, hay_gastos: true })).toBe(false);
  });
  it("el CSV del cliente escapa comas y no deja pasar fórmulas", () => {
    const csv = reportCsv(
      [{ number: 23, date: "2026-12-07T21:00:00Z", category: "Pantallas y video", provider: "LED, SAC", doc_type: "factura", doc_number: "F001-1", ruc: "20512345678", amount: 480, igv: 73.22, reason: "=HYPERLINK()" }],
      () => "07/12/2026",
    );
    const lines = csv.split("\n");
    expect(lines[1]).toBe('23,07/12/2026,Pantallas y video,"LED, SAC",Factura,F001-1,20512345678,480.00,73.22,\'=HYPERLINK()');
    expect(lines[2]).toContain("Total,480.00");
  });
});
