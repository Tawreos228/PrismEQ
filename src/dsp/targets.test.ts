import { describe, expect, it } from "vitest";
import { computeAutoPreamp } from "./biquad";
import {
  fitEqToTarget,
  FR_REF_DB,
  FR_REF_FREQ,
  getTargetDb,
  getTargetSplDb,
  interpolateFr,
  parseFrText,
  parseFrTextDetailed,
  TARGET_IDS,
} from "./targets";

describe("Target Curves & FR Parsing", () => {
  it("normalizes all built-in target curves to 60 dB SPL (0 dB offset) at 500 Hz", () => {
    for (const id of TARGET_IDS) {
      expect(getTargetSplDb(id, FR_REF_FREQ)).toBeCloseTo(FR_REF_DB, 4);
      expect(getTargetDb(id, FR_REF_FREQ)).toBeCloseTo(0, 4);
    }
  });

  it("matches accurate IEC 711 pinna gain on Harman IE 2019v2 (+10.6 dB at 3 kHz)", () => {
    expect(getTargetSplDb("harman_ie_2019", 3000)).toBeCloseTo(70.6, 2);
    expect(getTargetDb("harman_ie_2019", 3000)).toBeCloseTo(10.6, 2);
    expect(getTargetSplDb("harman_ie_2019", 20)).toBeCloseTo(68.5, 2);
    expect(getTargetSplDb("harman_ie_2019", 20000)).toBeCloseTo(41.0, 2);
  });

  it("evaluates tilt curves accurately around 60 dB @ 500 Hz", () => {
    // Warm tilt: -1 dB/oct -> 61 dB at 250 Hz, 59 dB at 1000 Hz
    expect(getTargetSplDb("warm_tilt", 250)).toBeCloseTo(61.0, 3);
    expect(getTargetSplDb("warm_tilt", 1000)).toBeCloseTo(59.0, 3);
    expect(getTargetDb("warm_tilt", 250)).toBeCloseTo(1.0, 3);
    expect(getTargetDb("warm_tilt", 1000)).toBeCloseTo(-1.0, 3);

    // Bright tilt: +0.8 dB/oct -> 59.2 dB at 250 Hz, 60.8 dB at 1000 Hz
    expect(getTargetSplDb("bright_tilt", 250)).toBeCloseTo(59.2, 3);
    expect(getTargetSplDb("bright_tilt", 1000)).toBeCloseTo(60.8, 3);
    expect(getTargetDb("bright_tilt", 250)).toBeCloseTo(-0.8, 3);
    expect(getTargetDb("bright_tilt", 1000)).toBeCloseTo(0.8, 3);
  });

  it("parses space, tab, and comma-separated FR text with comments & normalizes 500 Hz to 60 dB", () => {
    const sampleFr = `
      # Squiglink / REW Frequency Response Export
      * Measured on IEC 60318-4 coupler
      frequency,raw
      20, 86.0
      100\t84.0
      500   81.0
      1000 80.0
      4000,77.0
      10000\t75.0
    `;

    const points = parseFrText(sampleFr);
    expect(points.length).toBe(6);
    expect(points[0].freq).toBe(20);
    expect(points[points.length - 1].freq).toBe(10000);

    // Normalized to 60 dB at 500 Hz (raw 500 Hz = 81.0 => shift -21.0 dB)
    expect(interpolateFr(points, 500)).toBeCloseTo(60.0, 4);
    expect(interpolateFr(points, 20)).toBeCloseTo(65.0, 4);
    expect(interpolateFr(points, 100)).toBeCloseTo(63.0, 4);
    expect(interpolateFr(points, 1000)).toBeCloseTo(59.0, 4);
    expect(interpolateFr(points, 10000)).toBeCloseTo(54.0, 4);

    // Log-midpoint between 500 Hz (60 dB) and 1000 Hz (59 dB) is ~707.1 Hz (59.5 dB)
    expect(interpolateFr(points, Math.sqrt(500 * 1000))).toBeCloseTo(59.5, 3);
  });

  it("returns empty array for invalid FR text", () => {
    expect(parseFrText("# only comments\n* no numbers here")).toEqual([]);
  });

  it("keeps decimal commas with tab, space and semicolon field separators", () => {
    const sample = "100,25\t72,5\n250,5 71,2\n500,00;70,0";
    const points = parseFrText(sample);
    expect(points.map(({ freq }) => freq)).toEqual([100.25, 250.5, 500]);
    expect(points[0].db).toBeCloseTo(62.5, 8);
    expect(points[1].db).toBeCloseTo(61.2, 8);
  });

  it("parses quoted CSV columns and preserves source line numbers across multiline records", () => {
    const sample =
      '"Frequency (Hz)","SPL (dB)","Notes"\r\n' +
      '"100,25","72,5","left, with ""correction""\r\ncontinued"\r\n' +
      '"500","70","reference"\r\n' +
      '"700"broken,"70","invalid"';
    const { points, diagnostics } = parseFrTextDetailed(sample);
    expect(points).toEqual([{ freq: 100.25, db: 62.5 }, { freq: 500, db: 60 }]);
    expect(diagnostics).toEqual([{ line: 5, reason: "malformedRow" }]);
    expect(parseFrText(sample)).toEqual([]);
  });

  it("does not mistake delimiter commas for decimal commas or accept malformed rows", () => {
    const sample = "# FR\n100,25,72,5\n200,25,72\n300;wrong\n-500;70\n600, 70, 5\n800,69.0";
    const { points, diagnostics } = parseFrTextDetailed(sample);
    expect(points.map(({ freq }) => freq)).toEqual([600, 800]);
    expect(diagnostics).toEqual([
      { line: 2, reason: "ambiguousComma" },
      { line: 3, reason: "ambiguousComma" },
      { line: 4, reason: "malformedRow" },
      { line: 5, reason: "invalidFrequency" },
    ]);
  });

  it("honors a CSV phase header and the spreadsheet delimiter directive", () => {
    expect(parseFrTextDetailed("Frequency,SPL,Phase\n100,72,5\n500,70,0").points).toEqual([
      { freq: 100, db: 62 },
      { freq: 500, db: 60 },
    ]);
    expect(parseFrTextDetailed("sep=;\r\nFrequency;SPL\r\n100,5;72,5\r\n500;70").points).toEqual([
      { freq: 100.5, db: 62.5 },
      { freq: 500, db: 60 },
    ]);
  });

  it("uses the arithmetic mean for three or more repeated measurements", () => {
    const points = parseFrText("100 70\n100 80\n100 100\n500 60");
    expect(points[0].db).toBeCloseTo((70 + 80 + 100) / 3, 8);
  });
});

describe("Shelf + Peak EQ Optimizer (fitEqToTarget)", () => {
  it("keeps shelf centers and objective samples inside the requested limits", () => {
    const requested: number[] = [];
    const result = fitEqToTarget({
      minFreq: 980,
      maxFreq: 8000,
      targetPoints: (f) => {
        requested.push(f);
        return f < 1200 ? 5 : 6 * (f / 8000) ** 2;
      },
    });
    expect(result.bands.length).toBeGreaterThan(0);
    for (const freq of [...requested, ...result.bands.map((band) => band.freq)]) {
      expect(freq).toBeGreaterThanOrEqual(980);
      expect(freq).toBeLessThanOrEqual(8000);
    }
  });
  it("fits Harman OE 2018 with shelves enabled (LSC/HSC + PK) to low RMSE (< 1.5 dB)", () => {
    const start = performance.now();
    const result = fitEqToTarget({
      targetPoints: (f) => getTargetDb("harman_oe_2018", f),
      bandCount: 8,
      useShelves: true,
    });
    const elapsedMs = performance.now() - start;

    expect(result.bands.length).toBeGreaterThanOrEqual(2);
    expect(result.bands.length).toBeLessThanOrEqual(8);

    const hasShelf = result.bands.some(
      (b) => b.filterType === "LSC" || b.filterType === "HSC"
    );
    expect(hasShelf).toBe(true);
    expect(result.rmseDb).toBeLessThan(1.5);
    expect(result.preamp).toBeCloseTo(computeAutoPreamp(result.bands), 4);
    expect(elapsedMs).toBeLessThan(250);

    // Verify shelf Q bounds and PK Q bounds
    for (const band of result.bands) {
      expect(Math.abs(band.gain)).toBeGreaterThanOrEqual(0.2);
      expect(Math.abs(band.gain)).toBeLessThanOrEqual(12);
      if (band.filterType === "LSC" || band.filterType === "HSC") {
        expect(band.q).toBeGreaterThanOrEqual(0.5);
        expect(band.q).toBeLessThanOrEqual(1.5);
      } else {
        expect(band.q).toBeGreaterThanOrEqual(0.4);
        expect(band.q).toBeLessThanOrEqual(6.0);
      }
    }
  });

  it("fits JM-1 Meta + Tilt with shelves enabled to low RMSE (< 1.5 dB)", () => {
    const result = fitEqToTarget({
      targetPoints: (f) => getTargetDb("jm1_tilt", f),
      bandCount: 7,
      useShelves: true,
    });

    expect(result.bands.some((b) => b.filterType === "LSC" || b.filterType === "HSC")).toBe(
      true
    );
    expect(result.rmseDb).toBeLessThan(1.5);
  });

  it("produces only PK bands when useShelves is false", () => {
    const result = fitEqToTarget({
      targetPoints: (f) => getTargetDb("harman_oe_2018", f),
      bandCount: 8,
      useShelves: false,
    });

    expect(result.bands.length).toBeGreaterThanOrEqual(2);
    expect(result.bands.every((b) => b.filterType === "PK")).toBe(true);
    expect(result.rmseDb).toBeLessThan(1.5);
  });

  it("fits Squiglink TargetSPL - MeasuredFR correction curves accurately", () => {
    const measured = parseFrText(`
      20 82.0
      60 83.5
      150 81.5
      500 80.0
      1000 80.5
      3000 87.0
      6000 84.0
      10000 79.0
      16000 72.0
    `);

    const result = fitEqToTarget({
      targetPoints: (f) => getTargetSplDb("harman_ie_2019", f) - interpolateFr(measured, f),
      bandCount: 8,
      useShelves: true,
    });

    expect(result.bands.length).toBeGreaterThan(0);
    expect(result.rmseDb).toBeLessThan(1.2);
  });
});
