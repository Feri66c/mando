import { describe, expect, it } from "vitest";
import { normalizePhone, prettyPhone } from "@mando/core/whatsapp";

describe("WhatsApp: números", () => {
  it("pone +51 a los celulares de Perú y respeta otros países", () => {
    expect(normalizePhone("987 654 321")).toBe("+51987654321");
    expect(normalizePhone("+51 987-654-321")).toBe("+51987654321");
    expect(normalizePhone("0051987654321")).toBe("+51987654321");
    expect(normalizePhone("+56 9 1234 5678")).toBe("+56912345678");
    expect(normalizePhone("hola")).toBeNull();
    expect(normalizePhone("123")).toBeNull();
  });
  it("muestra el número con espacios", () => {
    expect(prettyPhone("+51987654321")).toBe("+51 987 654 321");
    expect(prettyPhone("51987654321")).toBe("+51 987 654 321");
    expect(prettyPhone(null)).toBe("");
  });
});
