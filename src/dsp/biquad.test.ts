import { describe, expect, it } from "vitest";
import {
  computeAutoPreamp,
  computeBandMagnitudeDb,
  computeEffectivePeakDb,
  computeMaxPeakDb,
  computeTotalMagnitudeDb,
  evaluateChannelResponseDb,
  freqToNote,
  getEqChannelResponses,
} from "./biquad";
import type { FilterBand } from "../types/eq";

function makeBand(overrides: Partial<FilterBand>): FilterBand {
  return {
    id: "b1",
    enabled: true,
    filterType: "PK",
    freq: 1000,
    gain: 0,
    q: 1.41,
    channel: "all",
    ...overrides,
  };
}

describe("RBJ Biquad DSP Engine", () => {
  it("computes exact center gain for PK (peaking) filter", () => {
    const boost = makeBand({ filterType: "PK", freq: 1000, gain: 6.0, q: 1.5 });
    expect(computeBandMagnitudeDb(boost, 1000)).toBeCloseTo(6.0, 2);
    expect(Math.abs(computeBandMagnitudeDb(boost, 20))).toBeLessThan(0.1);
    expect(Math.abs(computeBandMagnitudeDb(boost, 20000))).toBeLessThan(0.2);

    const cut = makeBand({ filterType: "PK", freq: 500, gain: -9.5, q: 2.0 });
    expect(computeBandMagnitudeDb(cut, 500)).toBeCloseTo(-9.5, 2);
  });

  it("computes asymptotic gains for LSC and HSC shelves", () => {
    const lowShelf = makeBand({ filterType: "LSC", freq: 150, gain: 6.0, q: 0.707 });
    // Far below cutoff approaches +6 dB; far above approaches 0 dB
    expect(computeBandMagnitudeDb(lowShelf, 20)).toBeCloseTo(6.0, 1);
    expect(computeBandMagnitudeDb(lowShelf, 150)).toBeCloseTo(3.0, 1);
    expect(Math.abs(computeBandMagnitudeDb(lowShelf, 10000))).toBeLessThan(0.05);

    const highShelf = makeBand({ filterType: "HSC", freq: 4000, gain: -4.0, q: 0.707 });
    // Far below cutoff approaches 0 dB; far above approaches -4 dB
    expect(Math.abs(computeBandMagnitudeDb(highShelf, 100))).toBeLessThan(0.05);
    expect(computeBandMagnitudeDb(highShelf, 4000)).toBeCloseTo(-2.0, 1);
    expect(computeBandMagnitudeDb(highShelf, 18000)).toBeCloseTo(-4.0, 0);
  });

  it("computes proper rolloff for LP and HP filters", () => {
    const lp = makeBand({ filterType: "LP", freq: 1000, gain: 0, q: 0.707 });
    expect(Math.abs(computeBandMagnitudeDb(lp, 50))).toBeLessThan(0.05);
    expect(computeBandMagnitudeDb(lp, 1000)).toBeCloseTo(-3.01, 1);
    // One octave above cutoff ~ -12 dB for 2nd order Butterworth
    expect(computeBandMagnitudeDb(lp, 2000)).toBeLessThan(-11);

    const hp = makeBand({ filterType: "HP", freq: 1000, gain: 0, q: 0.707 });
    expect(Math.abs(computeBandMagnitudeDb(hp, 10000))).toBeLessThan(0.1);
    expect(computeBandMagnitudeDb(hp, 1000)).toBeCloseTo(-3.01, 1);
    expect(computeBandMagnitudeDb(hp, 500)).toBeLessThan(-11);
  });

  it("computes deep attenuation at center frequency for Notch (NO)", () => {
    const notch = makeBand({ filterType: "NO", freq: 1000, gain: 0, q: 5.0 });
    expect(computeBandMagnitudeDb(notch, 1000)).toBeLessThan(-40);
    expect(Math.abs(computeBandMagnitudeDb(notch, 100))).toBeLessThan(0.1);
    expect(Math.abs(computeBandMagnitudeDb(notch, 10000))).toBeLessThan(0.1);
  });

  it("computes flat 0 dB magnitude for All-Pass (AP) and 0 dB peak for Band-Pass (BP)", () => {
    const ap = makeBand({ filterType: "AP", freq: 1000, gain: 0, q: 1.0 });
    expect(computeBandMagnitudeDb(ap, 100)).toBeCloseTo(0, 4);
    expect(computeBandMagnitudeDb(ap, 1000)).toBeCloseTo(0, 4);
    expect(computeBandMagnitudeDb(ap, 10000)).toBeCloseTo(0, 4);

    const bp = makeBand({ filterType: "BP", freq: 1000, gain: 0, q: 2.0 });
    expect(computeBandMagnitudeDb(bp, 1000)).toBeCloseTo(0, 2);
    expect(computeBandMagnitudeDb(bp, 100)).toBeLessThan(-15);
  });

  it("sums only enabled bands in computeTotalMagnitudeDb", () => {
    const bands: FilterBand[] = [
      makeBand({ id: "1", enabled: true, filterType: "PK", freq: 1000, gain: 4.0, q: 2.0 }),
      makeBand({ id: "2", enabled: false, filterType: "PK", freq: 1000, gain: 6.0, q: 2.0 }),
      makeBand({ id: "3", enabled: true, filterType: "PK", freq: 1000, gain: -1.5, q: 2.0 }),
    ];
    expect(computeTotalMagnitudeDb(bands, 1000)).toBeCloseTo(2.5, 2);
  });

  it("computes max peak and safe auto-preamp so output never clips", () => {
    const bands: FilterBand[] = [
      makeBand({ id: "1", enabled: true, filterType: "PK", freq: 1000, gain: 5.23, q: 1.5 }),
      makeBand({ id: "2", enabled: true, filterType: "PK", freq: 200, gain: -3.0, q: 1.5 }),
    ];
    const peak = computeMaxPeakDb(bands);
    expect(peak).toBeGreaterThan(5.1);
    expect(peak).toBeLessThan(5.4);

    const autoPreamp = computeAutoPreamp(bands);
    expect(autoPreamp).toBeLessThanOrEqual(-peak);
    expect(autoPreamp).toBeCloseTo(-Math.ceil(peak * 10) / 10, 5);

    const singleBoost = [
      makeBand({ id: "1", enabled: true, filterType: "PK", freq: 1000, gain: 5.23, q: 1.5 }),
    ];
    expect(computeAutoPreamp(singleBoost)).toBeCloseTo(-5.3, 1);

    // Cut-only EQ should return 0 dB preamp (never boost)
    const cutOnly: FilterBand[] = [
      makeBand({ id: "1", enabled: true, filterType: "PK", freq: 1000, gain: -6.0, q: 1.5 }),
    ];
    expect(computeAutoPreamp(cutOnly)).toBe(0);
  });

  it("finds narrow peaks between grid points and includes Nyquist", () => {
    const narrow = makeBand({ freq: 1179.28, gain: 12, q: 20 });
    expect(computeAutoPreamp([narrow])).toBe(-12);

    const shelf = makeBand({ filterType: "HS", freq: 18000, gain: 9 });
    expect(computeAutoPreamp([shelf], 48000)).toBe(-9);
    expect(computeBandMagnitudeDb(shelf, 20000, 44100))
      .toBeGreaterThan(computeBandMagnitudeDb(shelf, 20000, 48000));
  });

  it("calculates the worst individual channel with the actual preamp scope", () => {
    const left = makeBand({ id: "l", channel: "L", gain: 9 });
    const right = makeBand({ id: "r", channel: "R", gain: -9 });
    const both = makeBand({ id: "shared", channel: "L R", gain: 3 });
    expect(computeAutoPreamp([left, right, both])).toBe(-12);
    expect(computeEffectivePeakDb([left, right, both], -12)).toBeCloseTo(0, 5);
    expect(computeEffectivePeakDb([left, right, both], -12, 48000, "R")).toBeCloseTo(12, 5);
  });

  it("accounts for overlapping numbered and named channels on surround layouts", () => {
    const numbered = makeBand({ id: "n", channel: "3", gain: 5 });
    const center = makeBand({ id: "c", channel: "C", gain: 4 });
    expect(computeAutoPreamp([numbered, center])).toBe(-9);
    const stereo = [{ sampleRate: 48000, channelLayout: ["L", "R"] }];
    expect(computeAutoPreamp([numbered, center], stereo)).toBe(0);
  });

  it("uses APO's rear/side aliases only when the named channel is absent", () => {
    const rear = makeBand({ id: "rear", channel: "RL", gain: 9 });
    const side = makeBand({ id: "side", channel: "SL", gain: 6 });
    const rearOnly = ["L", "R", "C", "LFE", "RL", "RR"];
    const sideOnly = ["L", "R", "C", "LFE", "SL", "SR"];
    const both = [...rearOnly, "SL", "SR"];
    expect(computeAutoPreamp([rear, side])).toBe(-15);
    expect(computeAutoPreamp([rear, side], [{ channelLayout: rearOnly }])).toBe(-15);
    expect(computeAutoPreamp([rear, side], [{ channelLayout: sideOnly }])).toBe(-15);
    expect(computeAutoPreamp([rear, side], [{ channelLayout: both }])).toBe(-9);

    const curves = getEqChannelResponses([rear, side], 48000, "SL", rearOnly);
    const curve = curves.find((response) => response.channel === "RL")!;
    expect(curve.hasPreamp).toBe(true);
    expect(evaluateChannelResponseDb(curve, 1000)).toBeCloseTo(15, 5);
    expect(curves.some((response) => response.channel === "SL")).toBe(false);
  });

  it("keeps enough headroom for the largest peak across enabled output formats", () => {
    const bands = [
      makeBand({ id: "shelf", filterType: "HSC", freq: 13000, gain: 10, q: 2 }),
      makeBand({ id: "cut", freq: 18000, gain: -9, q: 2 }),
    ];
    const outputs = [
      { sampleRate: 48000, channelLayout: ["L", "R"] },
      { sampleRate: 44100, channelLayout: ["L", "R"] },
      { sampleRate: 96000, channelLayout: ["L", "R"] },
    ];
    expect(computeAutoPreamp(bands, [outputs[0]])).toBe(-11.5);
    expect(computeAutoPreamp(bands, outputs)).toBe(-12.6);
    expect(computeEffectivePeakDb(bands, -11.5, outputs)).toBeGreaterThan(1);
    expect(computeEffectivePeakDb(bands, -12.6, outputs)).toBeLessThan(0);
  });

  it("matches the Equalizer APO default shelf and octave bandwidth response", () => {
    const shelf = makeBand({ filterType: "LS", freq: 100, gain: 12 });
    expect(computeBandMagnitudeDb(shelf, 50)).toBeCloseTo(10.79248, 4);

    const pk = makeBand({ freq: 12000, gain: 6, bandwidthOct: 1 });
    const omega = Math.PI / 2;
    const alpha = Math.sin(omega) * Math.sinh(Math.LN2 / 2 * omega / Math.sin(omega));
    const equivalentQ = Math.sin(omega) / (2 * alpha);
    expect(computeBandMagnitudeDb(pk, 8000)).toBeCloseTo(
      computeBandMagnitudeDb({ ...pk, bandwidthOct: undefined, q: equivalentQ }, 8000), 5
    );
  });

  it("converts frequencies to musical notes", () => {
    expect(freqToNote(440)).toBe("A4");
    expect(freqToNote(1000)).toBe("B5");
    expect(freqToNote(261.63)).toBe("C4");
  });
});
