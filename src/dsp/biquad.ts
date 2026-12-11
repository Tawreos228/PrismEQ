import type { FilterBand, FilterType } from "../types/eq";

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
}

export const DEFAULT_FS = 48000;
const DEFAULT_SHELF_SLOPE = 0.9;
const FLAT: BiquadCoeffs = { b0: 1, b1: 0, b2: 0, a0: 1, a1: 0, a2: 0 };
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function getSampleRate(fs?: number): number {
  return fs !== undefined && Number.isFinite(fs) && fs > 0 ? fs : DEFAULT_FS;
}

function filterFrequency(freq: number, fs: number): number {
  return Math.min(fs * 0.5 * (1 - 1e-8), freq);
}

export function displayedBandQ(band: FilterBand, fs: number): number {
  if (band.bandwidthOct === undefined) return band.q;
  const omega = (2 * Math.PI * filterFrequency(band.freq, fs)) / fs;
  const q = 1 / (2 * Math.sinh((Math.LN2 / 2) * band.bandwidthOct * omega / Math.sin(omega)));
  return Number.isFinite(q) ? Number(q.toFixed(5)) : band.q;
}

/**
 * Compute exact RBJ Audio EQ Cookbook digital biquad coefficients for
 * every Equalizer APO filter type.
 *
 * Equalizer APO conventions:
 * - PK: Peaking EQ with gain (dB) and Q
 * - LSC: Low Shelf with center freq, gain (dB), and Q
 * - HSC: High Shelf with center freq, gain (dB), and Q
 * - LS/HS: Shelf with Equalizer APO's default S = 0.9
 * - LPQ: 2nd-order Low Pass with Q
 * - HPQ: 2nd-order High Pass with Q
 * - LP: 2nd-order Butterworth Low Pass (Q = 1/sqrt(2))
 * - HP: 2nd-order Butterworth High Pass (Q = 1/sqrt(2))
 * - BP: Band Pass (constant 0 dB peak gain) with Q
 * - NO: Notch filter with Q
 * - AP: All Pass filter with Q
 */
export function computeBiquadCoeffs(
  filterType: FilterType,
  freq: number,
  gainDb: number,
  qInput: number,
  fs: number = DEFAULT_FS,
  bandwidthOct?: number
): BiquadCoeffs {
  fs = getSampleRate(fs);
  if (!Number.isFinite(freq) || freq <= 0 || !Number.isFinite(gainDb)) return FLAT;
  const f0 = filterFrequency(freq, fs);
  const w0 = (2 * Math.PI * f0) / fs;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);

  const q = Number.isFinite(qInput) && qInput > 0 ? qInput : Math.SQRT1_2;
  const hasBandwidth =
    bandwidthOct !== undefined && Number.isFinite(bandwidthOct) && bandwidthOct > 0;
  const alphaQ = sinW0 / (2 * q);
  const alpha = hasBandwidth
    ? sinW0 * Math.sinh((Math.LN2 / 2) * bandwidthOct * w0 / sinW0)
    : alphaQ;
  const A = Math.pow(10, gainDb / 40); // sqrt(10^(dBgain/20))

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  switch (filterType) {
    case "PK": {
      b0 = 1 + alpha * A;
      b1 = -2 * cosW0;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosW0;
      a2 = 1 - alpha / A;
      break;
    }

    case "LSC": {
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alphaQ;
      b0 = A * (A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha);
      b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
      b2 = A * (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha);
      a0 = A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha;
      a1 = -2 * (A - 1 + (A + 1) * cosW0);
      a2 = A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha;
      break;
    }

    case "HSC": {
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alphaQ;
      b0 = A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha);
      b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
      b2 = A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha);
      a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
      a1 = 2 * (A - 1 - (A + 1) * cosW0);
      a2 = A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha;
      break;
    }

    case "LS": {
      const alpha = (sinW0 / 2) * Math.sqrt((A + 1 / A) * (1 / DEFAULT_SHELF_SLOPE - 1) + 2);
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha);
      b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
      b2 = A * (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha);
      a0 = A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha;
      a1 = -2 * (A - 1 + (A + 1) * cosW0);
      a2 = A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha;
      break;
    }

    case "HS": {
      const alpha = (sinW0 / 2) * Math.sqrt((A + 1 / A) * (1 / DEFAULT_SHELF_SLOPE - 1) + 2);
      const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha);
      b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
      b2 = A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha);
      a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
      a1 = 2 * (A - 1 - (A + 1) * cosW0);
      a2 = A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha;
      break;
    }

    case "LP":
    case "LPQ": {
      const lowPassAlpha = filterType === "LP" && !hasBandwidth
        ? sinW0 / (2 * Math.SQRT1_2)
        : alpha;
      b0 = (1 - cosW0) / 2;
      b1 = 1 - cosW0;
      b2 = (1 - cosW0) / 2;
      a0 = 1 + lowPassAlpha;
      a1 = -2 * cosW0;
      a2 = 1 - lowPassAlpha;
      break;
    }

    case "HP":
    case "HPQ": {
      const highPassAlpha = filterType === "HP" && !hasBandwidth
        ? sinW0 / (2 * Math.SQRT1_2)
        : alpha;
      b0 = (1 + cosW0) / 2;
      b1 = -(1 + cosW0);
      b2 = (1 + cosW0) / 2;
      a0 = 1 + highPassAlpha;
      a1 = -2 * cosW0;
      a2 = 1 - highPassAlpha;
      break;
    }

    case "BP": {
      // Constant 0 dB peak gain bandpass
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }

    case "NO": {
      b0 = 1;
      b1 = -2 * cosW0;
      b2 = 1;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }

    case "AP": {
      b0 = 1 - alpha;
      b1 = -2 * cosW0;
      b2 = 1 + alpha;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    }
  }

  return [b0, b1, b2, a0, a1, a2].every(Number.isFinite)
    ? { b0, b1, b2, a0, a1, a2 }
    : FLAT;
}

/**
 * Evaluate exact digital biquad magnitude response in dB at frequency `freq`:
 * 20 * log10(|H(e^(j*w))|)
 * Rotate numerator and denominator by e^(jw) before taking their squared
 * magnitudes. This avoids subtracting nearly equal squared terms at high Q.
 */
export function evaluateBiquadMagnitudeDb(
  coeffs: BiquadCoeffs,
  freq: number,
  fs: number = DEFAULT_FS
): number {
  fs = getSampleRate(fs);
  if (!Number.isFinite(freq)) return 0;
  const { b0, b1, b2, a0, a1, a2 } = coeffs;
  const w = (2 * Math.PI * Math.max(0, Math.min(fs / 2, freq))) / fs;
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const num = ((b0 + b2) * cosW + b1) ** 2 + ((b0 - b2) * sinW) ** 2;
  const den = ((a0 + a2) * cosW + a1) ** 2 + ((a0 - a2) * sinW) ** 2;
  const magSq = num / den;
  return Number.isFinite(magSq) ? 10 * Math.log10(Math.max(magSq, 1e-12)) : 0;
}

/**
 * Compute magnitude response in dB for a single FilterBand at a given frequency.
 */
export function computeBandMagnitudeDb(
  band: Pick<FilterBand, "filterType" | "freq" | "gain" | "q" | "bandwidthOct">,
  freq: number,
  fs: number = DEFAULT_FS
): number {
  const coeffs = computeBiquadCoeffs(
    band.filterType, band.freq, band.gain, band.q, fs, band.bandwidthOct
  );
  return evaluateBiquadMagnitudeDb(coeffs, freq, fs);
}

/**
 * Compute combined magnitude response in dB across all enabled bands.
 */
export function computeTotalMagnitudeDb(
  bands: FilterBand[],
  freq: number,
  fs: number = DEFAULT_FS
): number {
  let total = 0;
  for (let i = 0; i < bands.length; i++) {
    const band = bands[i];
    if (!band.enabled) continue;
    total += computeBandMagnitudeDb(band, freq, fs);
  }
  return total;
}

const STEREO = ["L", "R"];
const APO_CHANNEL_NAMES = new Set(["L", "R", "C", "LFE", "RL", "RR", "RC", "SL", "SR"]);
const ALTERNATE_POSITIONS = new Map([
  ["RL", "SL"], ["SL", "RL"], ["RR", "SR"], ["SR", "RR"],
]);

function channelPositions(expression: string): string[] | null {
  const positions = expression.trim().toUpperCase().split(/\s+/);
  if (positions.includes("ALL") || !positions[0]) return null;
  return positions.flatMap((position) => {
    const index = Number.parseInt(position, 10);
    if (/^\d/.test(position) && Number.isSafeInteger(index) && index > 0) return [String(index)];
    if (position === "SUB") return ["LFE"];
    return APO_CHANNEL_NAMES.has(position) ? [position] : [];
  });
}

function resolvePositions(
  positions: string[] | null,
  layout?: readonly string[] | null
): string[] | null {
  if (positions === null) return null;
  if (!layout?.length) {
    return positions.map((position) => STEREO[Number(position) - 1] ?? position);
  }
  return positions.flatMap((position) => {
    const selected = layout[Number(position) - 1] ?? position;
    if (layout.includes(selected)) return [selected];
    const alternate = ALTERNATE_POSITIONS.get(selected);
    return alternate && layout.includes(alternate) ? [alternate] : [];
  });
}

export function getBandResponseChannel(
  band: FilterBand,
  presetChannel = "all",
  layout?: readonly string[] | null
): string | undefined {
  return resolvePositions(channelPositions(band.channel.trim() || presetChannel), layout)?.[0];
}

export interface EqOutputFormat {
  sampleRate?: number | null;
  channelLayout?: readonly string[] | null;
}

type OutputFormats = number | readonly EqOutputFormat[];

export interface EqChannelResponse {
  channel: string;
  coeffs: BiquadCoeffs[];
  hasPreamp: boolean;
}

interface ScopedCoeffs {
  positions: string[] | null;
  coeffs: BiquadCoeffs;
}

function scopedCoeffs(bands: FilterBand[], fs: number, presetChannel: string): ScopedCoeffs[] {
  return bands.filter((band) => band.enabled).map((band) => ({
    positions: channelPositions(band.channel.trim() || presetChannel),
    coeffs: computeBiquadCoeffs(
      band.filterType, band.freq, band.gain, band.q, fs, band.bandwidthOct
    ),
  }));
}

function responsePositions(bands: ScopedCoeffs[], preamp: string[] | null): Set<string> {
  return new Set([...(preamp ?? []), ...bands.flatMap(({ positions }) => positions ?? [])]);
}

function responsesForLayout(
  bands: ScopedCoeffs[],
  preamp: string[] | null,
  layout?: readonly string[] | null
): EqChannelResponse[] {
  const scopedPreamp = resolvePositions(preamp, layout);
  const scopedBands = bands.map((band) => ({
    ...band,
    positions: resolvePositions(band.positions, layout),
  }));
  const explicit = responsePositions(scopedBands, scopedPreamp);
  const channels = scopedPreamp === null && scopedBands.every(({ positions }) => positions === null)
    ? ["all"]
    : layout?.length ? layout : new Set([...STEREO, ...explicit]);
  return Array.from(channels, (channel) => ({
    channel,
    coeffs: scopedBands
      .filter(({ positions }) => positions === null || positions.includes(channel))
      .map(({ coeffs }) => coeffs),
    hasPreamp: scopedPreamp === null || scopedPreamp.includes(channel),
  }));
}

/** Separate common and channel-scoped filters into the cascades APO applies. */
export function getEqChannelResponses(
  bands: FilterBand[],
  fs: number = DEFAULT_FS,
  presetChannel = "all",
  layout?: readonly string[] | null
): EqChannelResponse[] {
  return responsesForLayout(scopedCoeffs(bands, fs, presetChannel), channelPositions(presetChannel), layout);
}

function responsesForUnknownLayout(
  bands: ScopedCoeffs[],
  preamp: string[] | null
): EqChannelResponse[] {
  const tokens = [...responsePositions(bands, preamp)];
  const named = tokens.filter((token) => APO_CHANNEL_NAMES.has(token));
  const numbers = tokens.filter((token) => !APO_CHANNEL_NAMES.has(token));
  const nameGroups = [[], ...named.map((token) => [token])];
  for (const [left, right] of [["RL", "SL"], ["RR", "SR"]]) {
    if (named.includes(left) && named.includes(right)) nameGroups.push([left, right]);
  }

  // An unknown layout can map a numbered position to a named output and can
  // route both rear/side names to one speaker. Keep each distinct cascade.
  const cascades = new Map<string, EqChannelResponse>();
  for (const names of nameGroups) {
    for (const number of [undefined, ...numbers]) {
      const positions = number === undefined ? names : [...names, number];
      const matches = (scope: string[] | null) =>
        scope === null || scope.some((position) => positions.includes(position));
      const matching = bands.flatMap((band, i) => matches(band.positions) ? [i] : []);
      const hasPreamp = matches(preamp);
      const key = `${hasPreamp}:${matching.join(",")}`;
      if (!cascades.has(key)) {
        cascades.set(key, {
          channel: positions.join(" "),
          coeffs: matching.map((i) => bands[i].coeffs),
          hasPreamp,
        });
      }
    }
  }
  return [...cascades.values()];
}

export function evaluateChannelResponseDb(
  response: EqChannelResponse,
  freq: number,
  fs: number = DEFAULT_FS
): number {
  return response.coeffs.reduce(
    (sum, coeffs) => sum + evaluateBiquadMagnitudeDb(coeffs, freq, fs),
    0
  );
}

export function peakScanFrequencies(bands: FilterBand[], fs: number): number[] {
  const nyquist = fs / 2;
  const freqs = new Set([0, nyquist]);
  const min = Math.min(1, nyquist);
  for (let i = 0; i < 384; i++) {
    freqs.add(min * (nyquist / min) ** (i / 384));
  }
  for (const band of bands) {
    if (!band.enabled || !Number.isFinite(band.freq) || band.freq <= 0) continue;
    const center = filterFrequency(band.freq, fs);
    const warpedCenter = Math.tan(Math.PI * center / fs);
    const q = Number.isFinite(band.q) && band.q > 0 ? band.q : Math.SQRT1_2;
    freqs.add(center);
    // Sample on each side inside and beyond the bandwidth, including near Nyquist.
    for (const offset of [0.0625, 0.125, 0.25, 0.5, 1, 2, 4]) {
      freqs.add(fs / Math.PI * Math.atan(warpedCenter * Math.exp(-offset / q)));
      freqs.add(fs / Math.PI * Math.atan(warpedCenter * Math.exp(offset / q)));
    }
  }
  return [...freqs].sort((a, b) => a - b);
}

function responsePeakDb(response: EqChannelResponse, freqs: number[], fs: number): number {
  if (response.coeffs.length === 0) return 0;
  const samples = freqs.map((freq) => evaluateChannelResponseDb(response, freq, fs));
  let peak = -Infinity;
  for (let i = 0; i < samples.length; i++) {
    const current = samples[i];
    peak = Math.max(peak, current);
    const before = samples[i - 1];
    const after = samples[i + 1];
    if (!(current >= before && current >= after && current > Math.min(before, after) + 1e-8)) {
      continue;
    }
    let left = freqs[i - 1];
    let right = freqs[i + 1];
    for (let step = 0; step < 24; step++) {
      const lower = left + (right - left) / 3;
      const upper = right - (right - left) / 3;
      const lowerDb = evaluateChannelResponseDb(response, lower, fs);
      const upperDb = evaluateChannelResponseDb(response, upper, fs);
      peak = Math.max(peak, lowerDb, upperDb);
      if (lowerDb < upperDb) left = lower;
      else right = upper;
    }
  }
  return peak;
}

export function computeEffectivePeakDb(
  bands: FilterBand[],
  preamp: number,
  outputs: OutputFormats = DEFAULT_FS,
  presetChannel = "all"
): number {
  const formats = typeof outputs === "number" ? [{ sampleRate: outputs }] : outputs;
  const evaluated = new Set<string>();
  const preampPositions = channelPositions(presetChannel);
  const offset = Number.isFinite(preamp) ? preamp : 0;
  let peak = -Infinity;
  for (const format of formats.length ? formats : [{}]) {
    const fs = getSampleRate(format.sampleRate ?? undefined);
    const layout = format.channelLayout?.length ? format.channelLayout : null;
    const key = `${fs}:${layout?.join(",") ?? ""}`;
    if (evaluated.has(key)) continue;
    evaluated.add(key);

    const freqs = peakScanFrequencies(bands, fs);
    const scoped = scopedCoeffs(bands, fs, presetChannel);
    const responses = layout
      ? responsesForLayout(scoped, preampPositions, layout)
      : responsesForUnknownLayout(scoped, preampPositions);
    for (const response of responses) {
      peak = Math.max(peak, responsePeakDb(response, freqs, fs) + (response.hasPreamp ? offset : 0));
    }
  }
  return peak;
}

export function computeMaxPeakDb(
  bands: FilterBand[],
  outputs: OutputFormats = DEFAULT_FS,
  presetChannel = "all"
): number {
  return computeEffectivePeakDb(bands, 0, outputs, presetChannel);
}

/** Attenuation needed to offset the estimated worst-channel frequency response. */
export function computeAutoPreamp(
  bands: FilterBand[],
  outputs: OutputFormats = DEFAULT_FS,
  presetChannel = "all"
): number {
  const maxPeak = computeMaxPeakDb(bands, outputs, presetChannel);
  if (maxPeak <= 1e-7) return 0;
  return -Math.ceil((maxPeak - 1e-7) * 10) / 10;
}

/**
 * Convert frequency in Hz to nearest musical note name (A4 = 440 Hz).
 */
export function freqToNote(freq: number): string {
  if (!Number.isFinite(freq) || freq <= 0) return "--";
  const midi = Math.round(69 + 12 * Math.log2(freq / 440));
  const noteIdx = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[noteIdx]}${octave}`;
}
