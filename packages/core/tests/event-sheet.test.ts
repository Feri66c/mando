import { describe, expect, it } from "vitest";
import {
  CLIENT_ZONES,
  cleanSocial,
  clientTime,
  clientTimeSentence,
  createdStamp,
  mapLinks,
  normalizeSocial,
  parseCoords,
  pickClientZone,
  referenceKind,
  referenceName,
  referenceNumber,
  referencesSection,
  serviceCode,
  SERVICE_CODE_PATTERN,
  socialLabel,
  socialUrl,
  staticMapTiles,
  zoneOffsetMinutes,
} from "../src/event-sheet";

describe("código interno", () => {
  it("lleva la fecha y la hora de creación en Lima y un correlativo", () => {
    const code = serviceCode("2026-12-04T20:32:07Z", 42);
    expect(code).toBe("OS-20261204-1532-0042");
    expect(code).toMatch(SERVICE_CODE_PATTERN);
    expect(serviceCode("2026-12-05T04:59:00Z", 12345)).toBe("OS-20261204-2359-12345");
  });
  it("el sello de creación tiene segundos y dice que es hora de Lima", () => {
    const s = createdStamp("2026-12-04T20:32:07Z");
    expect(s).toContain("15:32:07");
    expect(s).toContain("hora de Lima");
  });
});

describe("cuentas oficiales", () => {
  it("acepta @cuenta, la cuenta sola o el enlace del perfil", () => {
    expect(normalizeSocial("instagram", "@marca.oficial")).toBe("marca.oficial");
    expect(normalizeSocial("instagram", "https://www.instagram.com/marca.oficial/?hl=es")).toBe("marca.oficial");
    expect(normalizeSocial("facebook", "facebook.com/MarcaPeru")).toBe("MarcaPeru");
    expect(normalizeSocial("tiktok", "https://www.tiktok.com/@marca_pe?lang=es")).toBe("marca_pe");
    expect(normalizeSocial("linkedin", "https://pe.linkedin.com/company/marca-sac/")).toBe("company/marca-sac");
    expect(normalizeSocial("linkedin", "marca-sac")).toBe("company/marca-sac");
    expect(normalizeSocial("linkedin", "in/juan-perez")).toBe("in/juan-perez");
  });
  it("vacía es vacía; un enlace de otra red o con espacios no vale", () => {
    expect(normalizeSocial("instagram", "  ")).toBe("");
    expect(normalizeSocial("instagram", "https://www.tiktok.com/@marca")).toBeNull();
    expect(normalizeSocial("instagram", "mi marca")).toBeNull();
  });
  it("arma el enlace y la etiqueta, y separa lo inválido", () => {
    expect(socialUrl("tiktok", "marca")).toBe("https://www.tiktok.com/@marca");
    expect(socialLabel("linkedin", "company/marca")).toBe("linkedin.com/company/marca");
    expect(cleanSocial({ instagram: "@a.b", tiktok: "x y", facebook: "" })).toEqual({ accounts: { instagram: "a.b" }, invalid: ["tiktok"] });
  });
});

describe("dirección y mapa", () => {
  it("saca las coordenadas de un enlace de Google Maps, de Waze o escritas a mano", () => {
    expect(parseCoords("https://www.google.com/maps/place/Estadio/@-12.0681,-77.0335,17z/data=!3d-12.068123!4d-77.033456")).toEqual({ lat: -12.068123, lng: -77.033456 });
    expect(parseCoords("https://www.google.com/maps/@-12.0931,-77.0465,15z")).toEqual({ lat: -12.0931, lng: -77.0465 });
    expect(parseCoords("https://waze.com/ul?ll=-12.1,-77.03&navigate=yes")).toEqual({ lat: -12.1, lng: -77.03 });
    expect(parseCoords("-12.0931, -77.0465")).toEqual({ lat: -12.0931, lng: -77.0465 });
    expect(parseCoords("Av. Javier Prado 123")).toBeNull();
    expect(parseCoords("95, 10")).toBeNull();
  });
  it("arma los enlaces de Google Maps y Waze", () => {
    expect(mapLinks({ point: { lat: -12.1, lng: -77.03 } })).toEqual({
      google: "https://www.google.com/maps/search/?api=1&query=-12.1,-77.03",
      waze: "https://waze.com/ul?ll=-12.1,-77.03&navigate=yes",
    });
    expect(mapLinks({ address: "Av. Arequipa 100, Lima" })?.waze).toBe("https://waze.com/ul?q=Av.%20Arequipa%20100%2C%20Lima&navigate=yes");
    expect(mapLinks({ address: " " })).toBeNull();
  });
  it("el mapa para imprimir cubre el recuadro con el lugar al centro", () => {
    const { tiles, width, height } = staticMapTiles({ lat: -12.0931, lng: -77.0465 });
    expect(tiles.length).toBeGreaterThanOrEqual(4);
    expect(tiles.every((t) => t.url.startsWith("https://tile.openstreetmap.org/16/"))).toBe(true);
    expect(Math.min(...tiles.map((t) => t.left))).toBeLessThanOrEqual(0);
    expect(Math.max(...tiles.map((t) => t.left + 256))).toBeGreaterThanOrEqual(width);
    expect(Math.max(...tiles.map((t) => t.top + 256))).toBeGreaterThanOrEqual(height);
  });
});

describe("hora según el cliente", () => {
  const nineLima = "2026-12-10T14:00:00Z"; // 09:00 en Lima
  it("Reino Unido va 5 h adelante de Lima en diciembre", () => {
    const c = clientTime(nineLima, "America/Lima", "Europe/London");
    expect(c.time).toBe("14:00");
    expect(c.diffMinutes).toBe(300);
    expect(c.diffText).toBe("5 h más que Lima");
    expect(c.dayShift).toBe(0);
  });
  it("California va 3 h atrás y Colombia igual que Lima", () => {
    expect(clientTime(nineLima, "America/Lima", "America/Los_Angeles").diffText).toBe("3 h menos que Lima");
    expect(clientTime(nineLima, "America/Lima", "America/Bogota").diffText).toBe("la misma hora que Lima");
  });
  it("respeta el horario de verano y las medias horas", () => {
    const julio = "2026-07-10T14:00:00Z";
    expect(clientTime(julio, "America/Lima", "Europe/Paris").diffMinutes).toBe(7 * 60);
    expect(clientTime(nineLima, "America/Lima", "Europe/Paris").diffMinutes).toBe(6 * 60);
    expect(clientTime(nineLima, "America/Lima", "Asia/Kolkata").diffText).toBe("10 h 30 min más que Lima");
    expect(zoneOffsetMinutes(nineLima, "America/Lima")).toBe(-300);
  });
  it("avisa cuando para el cliente ya es el día siguiente", () => {
    const tenPmLima = "2026-12-11T03:00:00Z";
    expect(clientTime(tenPmLima, "America/Lima", "Europe/Paris").dayShift).toBe(1);
    expect(clientTimeSentence(tenPmLima, "America/Lima", "Europe/Paris")).toContain("día siguiente");
  });
  it("solo vale una zona de la lista", () => {
    expect(CLIENT_ZONES.length).toBeGreaterThan(20);
    expect(pickClientZone("Europe/London")).toBe("Europe/London");
    expect(pickClientZone("Mars/Base")).toBeNull();
  });
});

describe("referencias del brief", () => {
  it("numera, reconoce el tipo y arma la sección", () => {
    expect(referenceName(2, "locucion.mp3")).toBe("Ref. 2 · locucion.mp3");
    expect(referenceNumber("Ref. 12 · foto.jpg")).toBe(12);
    expect(referenceNumber("plano.pdf")).toBeNull();
    expect(referenceKind("voz.opus")).toBe("audio");
    expect(referenceKind("x", "image/jpeg")).toBe("imagen");
    expect(referenceKind("plano.pdf")).toBe("documento");
    expect(
      referencesSection([
        { n: 1, kind: "imagen", name: "stand.jpg", note: "Así de alto el arco" },
        { n: 2, kind: "audio", name: "spot.mp3" },
      ]),
    ).toBe("## Referencias\n- Ref. 1 (imagen, stand.jpg): Así de alto el arco\n- Ref. 2 (audio, spot.mp3)");
    expect(referencesSection([])).toBe("");
  });
});
