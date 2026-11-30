import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  hslToRgb,
  parseHslColor,
  relativeLuminance,
} from "./color";

describe("parseHslColor", () => {
  it("reads the hsl() strings the palette helpers emit", () => {
    const parsed = parseHslColor("hsl(209, 22%, 63%)");

    expect(parsed?.hue).toBeCloseTo(209 / 360, 5);
    expect(parsed?.saturation).toBeCloseTo(0.22, 5);
    expect(parsed?.lightness).toBeCloseTo(0.63, 5);
  });

  it("ignores the alpha of an hsla() string", () => {
    expect(parseHslColor("hsla(32, 80%, 55%, 0.42)")?.lightness).toBeCloseTo(
      0.55,
      5,
    );
  });

  it("wraps a hue instead of losing it", () => {
    expect(parseHslColor("hsl(360, 50%, 50%)")?.hue).toBeCloseTo(0, 5);
  });

  it("rejects other colour formats", () => {
    expect(parseHslColor("rgb(10, 10, 12)")).toBeNull();
    expect(parseHslColor("#ffffff")).toBeNull();
  });
});

describe("contrastRatio", () => {
  it("is 21 between black and white", () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 1);
  });

  it("is 1 for a colour against itself", () => {
    expect(contrastRatio([12, 90, 180], [12, 90, 180])).toBeCloseTo(1, 5);
  });

  it("is symmetric", () => {
    const a: [number, number, number] = [10, 10, 12];
    const b: [number, number, number] = [200, 120, 40];
    expect(contrastRatio(a, b)).toBeCloseTo(contrastRatio(b, a), 10);
  });

  it("agrees with relative luminance for the darker colour", () => {
    expect(relativeLuminance(0, 0, 0)).toBe(0);
    expect(relativeLuminance(255, 255, 255)).toBeCloseTo(1, 5);
  });

  it("round-trips an hsl accent into the same contrast reading", () => {
    const [r, g, b] = hslToRgb(240 / 360, 0.86, 0.7);
    expect(contrastRatio([r, g, b], [10, 10, 12])).toBeGreaterThan(4.5);
  });
});
