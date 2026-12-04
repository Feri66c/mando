import { describe, expect, it } from "vitest";
import { fitLogo, imageInfo, parseLogoKeys } from "../src/brief-export";

const ID = "1b2c3d4e-0000-4000-8000-123456789abc";

function png(w: number, h: number) {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}

function jpg(w: number, h: number) {
  // SOI, APP0 de 16 bytes, SOF0 con alto y ancho.
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0)];
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof]);
}

describe("exportar el brief", () => {
  it("lee solo claves de logo válidas, sin repetir", () => {
    expect(parseLogoKeys(`org, marca:${ID},ORG,marca:xx,otro`)).toEqual(["org", `marca:${ID}`]);
    expect(parseLogoKeys(["org"])).toEqual(["org"]);
    expect(parseLogoKeys(undefined)).toEqual([]);
  });

  it("reconoce PNG y JPG y su tamaño", () => {
    expect(imageInfo(png(400, 100))).toEqual({ type: "png", width: 400, height: 100 });
    expect(imageInfo(jpg(640, 320))).toEqual({ type: "jpg", width: 640, height: 320 });
    expect(imageInfo(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 5, 6]))).toBeNull();
  });

  it("achica el logo sin deformarlo", () => {
    expect(fitLogo({ width: 400, height: 100 })).toEqual({ width: 160, height: 40 });
    expect(fitLogo({ width: 100, height: 400 })).toEqual({ width: 14, height: 56 });
    expect(fitLogo({ width: 50, height: 20 })).toEqual({ width: 50, height: 20 });
  });
});
