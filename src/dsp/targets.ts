import {
  computeAutoPreamp,
  computeBandMagnitudeDb,
  computeBiquadCoeffs,
  evaluateBiquadMagnitudeDb,
  getSampleRate,
} from "./biquad";
import { generateId, type FilterBand, type FilterType } from "../types/eq";

export type TargetId =
  | "none"
  | "harman_oe_2018"
  | "harman_ie_2019"
  | "jm1_tilt"
  | "ief_neutral"
  | "df_tilt"
  | "warm_tilt"
  | "bright_tilt";

export interface FrPoint {
  freq: number;
  db: number;
}

export const TARGET_IDS: TargetId[] = [
  "none",
  "harman_oe_2018",
  "harman_ie_2019",
  "jm1_tilt",
  "ief_neutral",
  "df_tilt",
  "warm_tilt",
  "bright_tilt",
];

export const FR_REF_FREQ = 500;
export const FR_REF_DB = 60;

/**
 * Returns true for absolute IEC 711 / coupler target curves that include
 * ear/pinna gain and therefore MUST be fitted against a measured headphone FR
 * (`Target - HeadphoneFR`) rather than applied raw as an EQ curve.
 */
export function isAbsoluteTarget(id: TargetId): boolean {
  return (
    id === "harman_oe_2018" ||
    id === "harman_ie_2019" ||
    id === "jm1_tilt" ||
    id === "ief_neutral" ||
    id === "df_tilt"
  );
}

function toPoints(pairs: ReadonlyArray<readonly [number, number]>): FrPoint[] {
  return pairs.map(([freq, db]) => ({ freq, db }));
}

/**
 * Built-in Squiglink / IEC 711 target curves, defined on log-spaced anchor
 * frequencies from 20 Hz to 20 kHz and normalized to 60.0 dB SPL at 500 Hz
 * (exact Squiglink standard matching the 30..85 dB FR graph scale).
 */
const BUILTIN_CURVES: Record<Exclude<TargetId, "none" | "warm_tilt" | "bright_tilt">, FrPoint[]> = {
  // Harman In-Ear 2019v2 (IEC 711, +10.6 dB pinna gain @ 3 kHz, 60 dB @ 500 Hz)
  harman_ie_2019: toPoints([
    [20, 68.5],
    [30, 68.6],
    [40, 68.4],
    [50, 67.8],
    [60, 67.0],
    [80, 65.5],
    [100, 64.0],
    [125, 62.5],
    [150, 61.2],
    [200, 60.0],
    [250, 59.6],
    [300, 59.5],
    [400, 59.6],
    [500, 60.0],
    [600, 60.2],
    [800, 60.4],
    [1000, 60.8],
    [1250, 62.0],
    [1500, 63.6],
    [2000, 66.5],
    [2500, 69.2],
    [3000, 70.6],
    [3200, 70.7],
    [3500, 70.5],
    [4000, 69.8],
    [5000, 68.5],
    [6000, 67.4],
    [7000, 66.2],
    [8000, 64.5],
    [10000, 60.0],
    [12000, 56.2],
    [15000, 52.0],
    [17000, 47.0],
    [20000, 41.0],
  ]),

  // JM-1 (Meta) + Tilt (IEC 711, 60 dB @ 500 Hz)
  jm1_tilt: toPoints([
    [20, 66.8],
    [30, 66.8],
    [40, 66.5],
    [50, 66.0],
    [60, 65.4],
    [80, 64.2],
    [100, 63.0],
    [150, 61.2],
    [200, 60.3],
    [300, 59.9],
    [500, 60.0],
    [800, 60.4],
    [1000, 61.0],
    [1500, 63.2],
    [2000, 65.8],
    [2500, 67.8],
    [3000, 68.6],
    [3500, 68.3],
    [4000, 67.5],
    [5000, 66.2],
    [6000, 65.2],
    [8000, 62.8],
    [10000, 59.2],
    [12000, 56.0],
    [15000, 51.5],
    [20000, 44.0],
  ]),

  // IEF Neutral 2023 (IEC 711, 60 dB @ 500 Hz)
  ief_neutral: toPoints([
    [20, 61.5],
    [40, 61.3],
    [60, 61.0],
    [100, 60.5],
    [200, 60.0],
    [500, 60.0],
    [1000, 60.8],
    [1500, 63.2],
    [2000, 66.2],
    [2500, 68.2],
    [3000, 69.0],
    [3500, 68.5],
    [4000, 67.5],
    [5000, 65.8],
    [6000, 64.2],
    [8000, 62.0],
    [10000, 59.5],
    [15000, 53.0],
    [20000, 45.0],
  ]),

  // Harman Over-Ear 2018 (60 dB @ 500 Hz)
  harman_oe_2018: toPoints([
    [20, 66.2],
    [30, 66.3],
    [50, 66.0],
    [80, 65.0],
    [100, 64.0],
    [150, 62.0],
    [200, 60.8],
    [300, 60.1],
    [500, 60.0],
    [1000, 60.2],
    [1500, 62.0],
    [2000, 64.8],
    [3000, 67.8],
    [3500, 67.5],
    [4000, 66.8],
    [5000, 65.5],
    [6000, 64.5],
    [8000, 62.8],
    [10000, 59.8],
    [15000, 54.0],
    [20000, 48.0],
  ]),

  // Diffuse Field -1 dB/oct (IEC 711, 60 dB @ 500 Hz)
  df_tilt: toPoints([
    [20, 64.6],
    [50, 63.3],
    [100, 62.3],
    [200, 61.3],
    [500, 60.0],
    [1000, 60.5],
    [1500, 63.0],
    [2000, 66.2],
    [3000, 69.5],
    [4000, 67.5],
    [5000, 65.0],
    [6000, 63.5],
    [8000, 61.5],
    [10000, 58.0],
    [15000, 51.0],
    [20000, 43.0],
  ]),
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Log-frequency linear interpolation of a sorted FR point array.
 */
export function interpolateFr(points: FrPoint[], freq: number): number {
  if (points.length === 0) return 0;
  if (points.length === 1) return points[0].db;

  const first = points[0];
  const last = points[points.length - 1];
  if (freq <= first.freq) return first.db;
  if (freq >= last.freq) return last.db;

  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].freq <= freq) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const p0 = points[lo];
  const p1 = points[hi];
  if (p1.freq <= p0.freq) return p0.db;

  const logF = Math.log(freq);
  const log0 = Math.log(p0.freq);
  const log1 = Math.log(p1.freq);
  const t = (logF - log0) / (log1 - log0);
  return p0.db + t * (p1.db - p0.db);
}

export interface FrDiagnostic {
  line: number;
  reason: "ambiguousComma" | "malformedRow" | "invalidFrequency";
}

interface FrParseResult {
  points: FrPoint[];
  diagnostics: FrDiagnostic[];
}

type FrDelimiter = "," | ";" | "\t";

function* frRecords(text: string): Generator<{ line: number; contents: string }> {
  let contents = "";
  let firstLine = 1;
  let quoted = false;
  const lines = text.split(/\r\n|\n|\r/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!quoted) {
      firstLine = i + 1;
      if (!line.trim() || /^\s*[#*;]/.test(line)) continue;
    }
    contents += line;
    let fieldStart = !quoted;
    for (let j = 0; j < line.length; j++) {
      const character = line[j];
      if (character === '"') {
        if (quoted && line[j + 1] === '"') {
          j++;
        } else if (quoted || fieldStart) {
          quoted = !quoted;
        }
        fieldStart = false;
      } else if (!quoted && /[,;\t]/.test(character)) {
        fieldStart = true;
      } else if (!/\s/.test(character)) {
        fieldStart = false;
      }
    }
    if (quoted) {
      contents += "\n";
    } else {
      yield { line: firstLine, contents };
      contents = "";
    }
  }
  if (contents) yield { line: firstLine, contents };
}

function splitFrRecord(record: string, separator: FrDelimiter): string[] | null {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  for (let i = 0; i < record.length; i++) {
    const character = record[i];
    if (quoted) {
      if (character === '"' && record[i + 1] === '"') {
        field += '"';
        i++;
      } else if (character === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        field += character;
      }
    } else if (character === separator) {
      fields.push(field.trim());
      field = "";
      closedQuote = false;
    } else if (character === '"') {
      if (closedQuote || field.trim()) return null;
      field = "";
      quoted = true;
    } else if (closedQuote && !/\s/.test(character)) {
      return null;
    } else {
      field += character;
    }
  }
  if (quoted) return null;
  fields.push(field.trim());
  return fields;
}

function hasFrequencyHeader(field?: string): boolean {
  return /^(freq(?:uency)?\b|hz\b)/i.test(field ?? "");
}

function startsWithNumber(contents: string): boolean {
  return /^\s*"?\s*(?:[+-]?(?:\d|[.,]\d)|[+-]?(?:nan|inf(?:inity)?)\b)/i.test(
    contents
  );
}

function commaRowIsAmbiguous(contents: string, fields: string[]): boolean {
  if (fields.length <= 2 || contents.includes('"')) return false;
  if (fields.length > 3) return true;
  // With no CSV header, "100,5,72" could contain one decimal comma.
  // Whitespace around a separator is sufficient to show field boundaries.
  const adjacent = contents.trim().split(",");
  return adjacent.some((field, index) => {
    const next = adjacent[index + 1];
    return next !== undefined &&
      field.trimEnd() === field &&
      next.trimStart() === next &&
      Number.isFinite(parseFrNumber(`${field},${next}`));
  });
}

/**
 * Parses measured frequency and SPL (with optional phase) and keeps line
 * diagnostics so callers can reject a partially corrupted measurement.
 */
export function parseFrTextDetailed(text: string): FrParseResult {
  const raw: FrPoint[] = [];
  const diagnostics: FrDiagnostic[] = [];
  let csvHeader: string[] | null = null;
  let declaredDelimiter: FrDelimiter | null = null;

  for (const { line, contents } of frRecords(text)) {
    const delimiterDirective = /^\s*sep=([,;\t])\s*$/i.exec(contents);
    if (delimiterDirective) {
      declaredDelimiter = delimiterDirective[1] as FrDelimiter;
      continue;
    }

    const semicolonFields = contents.includes(";") ? splitFrRecord(contents, ";") : null;
    const tabFields = contents.includes("\t") ? splitFrRecord(contents, "\t") : null;
    const commaFields = contents.includes(",") ? splitFrRecord(contents, ",") : null;
    const whitespaceFields = contents.trim().split(/\s+/);
    const isNumericWhitespaceRow = whitespaceFields.length >= 2 &&
      whitespaceFields.every((field) => Number.isFinite(parseFrNumber(field)));
    let selectedDelimiter = declaredDelimiter;
    if (selectedDelimiter === null) {
      if (semicolonFields && semicolonFields.length >= 2) selectedDelimiter = ";";
      else if (tabFields && tabFields.length >= 2) selectedDelimiter = "\t";
      else if (!isNumericWhitespaceRow && contents.includes(",")) selectedDelimiter = ",";
    }
    const delimitedFields = { ";": semicolonFields, "\t": tabFields, ",": commaFields };
    const fields = selectedDelimiter === null ? whitespaceFields : delimitedFields[selectedDelimiter];
    const isCommaCsv = selectedDelimiter === ",";
    if (hasFrequencyHeader(fields?.[0])) {
      if (isCommaCsv && fields && fields.length >= 2) csvHeader = fields;
      continue;
    }
    const expectedDelimitedRecord = selectedDelimiter !== null &&
      (declaredDelimiter !== null || (isCommaCsv && csvHeader !== null) ||
        Number.isFinite(parseFrNumber(fields?.[1])));
    if (!startsWithNumber(contents) && !expectedDelimitedRecord) {
      continue;
    }
    const frequency = parseFrNumber(fields?.[0]);
    const level = parseFrNumber(fields?.[1]);
    if (!fields || fields.length < 2 || !Number.isFinite(frequency) || !Number.isFinite(level)) {
      diagnostics.push({ line, reason: "malformedRow" });
      continue;
    }
    if (frequency <= 0) {
      diagnostics.push({ line, reason: "invalidFrequency" });
      continue;
    }
    if (isCommaCsv && declaredDelimiter === null && csvHeader === null &&
      commaRowIsAmbiguous(contents, fields)) {
      diagnostics.push({ line, reason: "ambiguousComma" });
      continue;
    }
    const header = isCommaCsv ? csvHeader : null;
    const expectsPhase = header === null || /^phase\b/i.test(header[2] ?? "");
    if ((header !== null && fields.length !== header.length) ||
      (header === null && fields.length > 3) ||
      (expectsPhase && fields.length >= 3 && fields[2] !== "" && !Number.isFinite(parseFrNumber(fields[2])))) {
      diagnostics.push({ line, reason: "malformedRow" });
      continue;
    }
    raw.push({ freq: frequency, db: level });
  }

  if (raw.length === 0) return { points: [], diagnostics };

  raw.sort((a, b) => a.freq - b.freq);

  // Deduplicate identical frequencies by averaging
  const deduped: FrPoint[] = [];
  let duplicateCount = 0;
  for (let i = 0; i < raw.length; i++) {
    const pt = raw[i];
    if (deduped.length > 0 && Math.abs(deduped[deduped.length - 1].freq - pt.freq) < 1e-6) {
      const group = deduped[deduped.length - 1];
      duplicateCount++;
      group.db += (pt.db - group.db) / duplicateCount;
    } else {
      deduped.push({ ...pt });
      duplicateCount = 1;
    }
  }

  // Normalize to 60 dB SPL at 500 Hz (Squiglink standard)
  const ref500 = interpolateFr(deduped, FR_REF_FREQ);
  const normalized = deduped.map((pt) => ({
    freq: pt.freq,
    db: pt.db - ref500 + FR_REF_DB,
  }));
  return { points: normalized.every(({ db }) => Number.isFinite(db)) ? normalized : [], diagnostics };
}

export function parseFrText(text: string): FrPoint[] {
  const { points, diagnostics } = parseFrTextDetailed(text);
  return diagnostics.length ? [] : points;
}

function parseFrNumber(field?: string): number {
  const token = field?.trim() ?? "";
  if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(token)) return NaN;
  return Number(token.replace(",", "."));
}

/**
 * Evaluate a built-in target curve (or optional custom target points) in absolute
 * Squiglink SPL dB at `freq` (normalized to 60 dB at 500 Hz, ~30..85 dB scale).
 */
export function getTargetSplDb(
  targetId: TargetId,
  freq: number,
  customTarget?: FrPoint[]
): number {
  const safeFreq = Math.max(10, freq);
  if (customTarget && customTarget.length >= 2) {
    return interpolateFr(customTarget, safeFreq);
  }
  switch (targetId) {
    case "none":
      return FR_REF_DB;
    case "warm_tilt":
      // Smooth -1.0 dB/oct tilt around 60 dB @ 500 Hz
      return FR_REF_DB - 1.0 * Math.log2(safeFreq / FR_REF_FREQ);
    case "bright_tilt":
      // Smooth +0.8 dB/oct tilt around 60 dB @ 500 Hz
      return FR_REF_DB + 0.8 * Math.log2(safeFreq / FR_REF_FREQ);
    default:
      return interpolateFr(BUILTIN_CURVES[targetId], safeFreq);
  }
}

/**
 * Evaluate a built-in target curve (or optional custom target points) as a
 * relative-to-60dB offset (`getTargetSplDb - 60`, so 0 dB at 500 Hz).
 */
export function getTargetDb(
  targetId: TargetId,
  freq: number,
  customTarget?: FrPoint[]
): number {
  return getTargetSplDb(targetId, freq, customTarget) - FR_REF_DB;
}

export interface FitEqOptions {
  targetPoints: (freq: number) => number;
  bandCount?: number;
  useShelves?: boolean;
  maxGainDb?: number;
  minFreq?: number;
  maxFreq?: number;
  fs?: number;
}

export interface FitEqResult {
  bands: FilterBand[];
  preamp: number;
  rmseDb: number;
}

interface WorkingBand {
  filterType: FilterType;
  freq: number;
  gain: number;
  q: number;
}

const EVAL_POINTS = 96;

function evaluateBandOnGrid(
  filterType: FilterType,
  freq: number,
  gain: number,
  q: number,
  freqs: Float64Array,
  out: Float64Array,
  fs: number
): void {
  const coeffs = computeBiquadCoeffs(filterType, freq, gain, q, fs);
  for (let i = 0; i < freqs.length; i++) {
    out[i] = evaluateBiquadMagnitudeDb(coeffs, freqs[i], fs);
  }
}

function computeMseWithCandidate(
  target: Float64Array,
  baseResp: Float64Array,
  candResp: Float64Array
): number {
  let sumSq = 0;
  for (let i = 0; i < target.length; i++) {
    const err = target[i] - (baseResp[i] + candResp[i]);
    sumSq += err * err;
  }
  return sumSq / target.length;
}

/**
 * Fast, deterministic Shelf + Peak parametric EQ optimizer.
 * Fits a set of biquad bands (optionally starting with LSC + HSC shelves) to
 * minimize RMSE against `targetPoints(freq)` over the requested frequency range.
 */
export function fitEqToTarget(options: FitEqOptions): FitEqResult {
  const bandCount = clamp(Math.round(finiteOr(options.bandCount, 8)), 4, 12);
  const useShelves = options.useShelves ?? true;
  const maxGainDb = Math.max(1, finiteOr(options.maxGainDb, 12));
  const fs = getSampleRate(options.fs);
  const minFreq = Math.max(1, finiteOr(options.minFreq, 20));
  const maxFreq = Math.min(fs / 2 * (1 - 1e-8), finiteOr(options.maxFreq, 12000));
  if (maxFreq <= minFreq) return { bands: [], preamp: 0, rmseDb: 0 };

  // 1. Build evaluation points within the requested range.
  const evalFreqs = new Float64Array(EVAL_POINTS);
  const targetDb = new Float64Array(EVAL_POINTS);
  const logMin = Math.log10(minFreq);
  const logMax = Math.log10(maxFreq);

  for (let i = 0; i < EVAL_POINTS; i++) {
    const t = i / (EVAL_POINTS - 1);
    const f = clamp(Math.pow(10, logMin + t * (logMax - logMin)), minFreq, maxFreq);
    evalFreqs[i] = f;
    const value = options.targetPoints(f);
    if (!Number.isFinite(value)) return { bands: [], preamp: 0, rmseDb: 0 };
    targetDb[i] = clamp(value, -24, 24);
  }

  const totalResp = new Float64Array(EVAL_POINTS);
  const candResp = new Float64Array(EVAL_POINTS);
  const workingBands: WorkingBand[] = [];
  const bandResps: Float64Array[] = [];

  // Helper: fit a single shelf (LSC or HSC) greedily via coarse grid search
  const fitInitialShelf = (
    filterType: "LSC" | "HSC",
    freqCandidates: number[],
    qCandidates: number[]
  ) => {
    // Estimate sign/scale from relevant end of spectrum
    const edgeRatio = (maxFreq / minFreq) ** 0.15;
    const lowEdge = clamp(120, minFreq * edgeRatio, maxFreq);
    const highEdge = clamp(6000, minFreq, maxFreq / edgeRatio);
    let avgResidual = 0;
    let count = 0;
    for (let i = 0; i < EVAL_POINTS; i++) {
      const f = evalFreqs[i];
      if (
        (filterType === "LSC" && f <= lowEdge) ||
        (filterType === "HSC" && f >= highEdge)
      ) {
        avgResidual += targetDb[i] - totalResp[i];
        count++;
      }
    }
    const roughGain = count > 0 ? clamp(avgResidual / count, -maxGainDb, maxGainDb) : 0;

    let bestFreq = clamp(filterType === "LSC" ? 105 : 8000, minFreq, maxFreq);
    let bestQ = 0.71;
    let bestGain = 0;
    let bestMse = computeMseWithCandidate(targetDb, totalResp, new Float64Array(EVAL_POINTS));

    const gainMultipliers = [0.4, 0.7, 1.0, 1.25];
    for (const f of new Set(freqCandidates.map((freq) => clamp(freq, minFreq, maxFreq)))) {
      for (const q of qCandidates) {
        for (const mult of gainMultipliers) {
          const g = clamp(roughGain * mult, -maxGainDb, maxGainDb);
          if (Math.abs(g) < 0.15) continue;
          evaluateBandOnGrid(filterType, f, g, q, evalFreqs, candResp, fs);
          const mse = computeMseWithCandidate(targetDb, totalResp, candResp);
          if (mse < bestMse) {
            bestMse = mse;
            bestFreq = f;
            bestQ = q;
            bestGain = g;
          }
        }
      }
    }

    const resp = new Float64Array(EVAL_POINTS);
    evaluateBandOnGrid(filterType, bestFreq, bestGain, bestQ, evalFreqs, resp, fs);
    for (let i = 0; i < EVAL_POINTS; i++) {
      totalResp[i] += resp[i];
    }
    workingBands.push({ filterType, freq: bestFreq, gain: bestGain, q: bestQ });
    bandResps.push(resp);
  };

  // 2. Initialize LSC + HSC shelves first if enabled
  if (useShelves) {
    fitInitialShelf("LSC", [55, 80, 105, 145, 210], [0.55, 0.71, 0.95]);
    fitInitialShelf("HSC", [3200, 5000, 7000, 9000, 11500], [0.55, 0.71, 0.95]);
  }

  // 3. Greedily place remaining PK bands at largest residual error peaks
  const pkSlots = Math.max(0, bandCount - workingBands.length);
  const pkQCandidates = [0.65, 1.1, 1.8, 3.0, 4.8];
  const pkGainMults = [0.65, 0.9, 1.1];

  for (let slot = 0; slot < pkSlots; slot++) {
    let bestIdx = -1;
    let maxAbsErr = 0;
    for (let i = 0; i < EVAL_POINTS; i++) {
      const absErr = Math.abs(targetDb[i] - totalResp[i]);
      if (absErr > maxAbsErr) {
        maxAbsErr = absErr;
        bestIdx = i;
      }
    }

    if (bestIdx < 0 || maxAbsErr < 0.15) break;

    const peakFreq = evalFreqs[bestIdx];
    const peakErr = targetDb[bestIdx] - totalResp[bestIdx];

    let bestQ = 1.41;
    let bestGain = clamp(peakErr, -maxGainDb, maxGainDb);
    let bestMse = Infinity;

    for (const q of pkQCandidates) {
      for (const mult of pkGainMults) {
        const g = clamp(peakErr * mult, -maxGainDb, maxGainDb);
        evaluateBandOnGrid("PK", peakFreq, g, q, evalFreqs, candResp, fs);
        const mse = computeMseWithCandidate(targetDb, totalResp, candResp);
        if (mse < bestMse) {
          bestMse = mse;
          bestQ = q;
          bestGain = g;
        }
      }
    }

    const resp = new Float64Array(EVAL_POINTS);
    evaluateBandOnGrid("PK", peakFreq, bestGain, bestQ, evalFreqs, resp, fs);
    for (let i = 0; i < EVAL_POINTS; i++) {
      totalResp[i] += resp[i];
    }
    workingBands.push({
      filterType: "PK",
      freq: peakFreq,
      gain: bestGain,
      q: bestQ,
    });
    bandResps.push(resp);
  }

  // 4. Coordinate descent refinement (4 passes) over (gain, freq, q) for every band
  const baseResp = new Float64Array(EVAL_POINTS);
  const freqFactors = [1.22, 1.11, 1.05, 1.02];
  const gainSteps = [1.2, 0.5, 0.2, 0.08];
  const qFactors = [1.28, 1.14, 1.07, 1.03];

  for (let pass = 0; pass < 4; pass++) {
    const fFac = freqFactors[pass];
    const gStep = gainSteps[pass];
    const qFac = qFactors[pass];

    for (let b = 0; b < workingBands.length; b++) {
      const band = workingBands[b];
      const prevResp = bandResps[b];

      // Subtract current band contribution
      for (let i = 0; i < EVAL_POINTS; i++) {
        baseResp[i] = totalResp[i] - prevResp[i];
      }

      const isLsc = band.filterType === "LSC";
      const isHsc = band.filterType === "HSC";
      const fLo = isLsc ? clamp(25, minFreq, maxFreq) : isHsc ? clamp(1400, minFreq, maxFreq) : minFreq;
      const fHi = isLsc ? clamp(450, fLo, maxFreq) : isHsc ? clamp(14000, fLo, maxFreq) : maxFreq;
      const qLo = isLsc || isHsc ? 0.5 : 0.4;
      const qHi = isLsc || isHsc ? 1.5 : 6.0;

      let bestFreq = band.freq;
      let bestGain = band.gain;
      let bestQ = band.q;
      let bestMse = computeMseWithCandidate(targetDb, baseResp, prevResp);

      const tryParams = (f: number, g: number, q: number): boolean => {
        evaluateBandOnGrid(band.filterType, f, g, q, evalFreqs, candResp, fs);
        const mse = computeMseWithCandidate(targetDb, baseResp, candResp);
        if (mse + 1e-7 < bestMse) {
          bestMse = mse;
          bestFreq = f;
          bestGain = g;
          bestQ = q;
          return true;
        }
        return false;
      };

      // Optimize Gain
      for (const dir of [1, -1]) {
        for (let step = 0; step < 3; step++) {
          const nextG = clamp(bestGain + dir * gStep, -maxGainDb, maxGainDb);
          if (Math.abs(nextG - bestGain) < 1e-4) break;
          if (!tryParams(bestFreq, nextG, bestQ)) break;
        }
      }

      // Optimize Frequency
      for (const mul of [fFac, 1 / fFac]) {
        for (let step = 0; step < 2; step++) {
          const nextF = clamp(bestFreq * mul, fLo, fHi);
          if (Math.abs(nextF - bestFreq) < 0.1) break;
          if (!tryParams(nextF, bestGain, bestQ)) break;
        }
      }

      // Optimize Q
      for (const mul of [qFac, 1 / qFac]) {
        for (let step = 0; step < 2; step++) {
          const nextQ = clamp(bestQ * mul, qLo, qHi);
          if (Math.abs(nextQ - bestQ) < 1e-3) break;
          if (!tryParams(bestFreq, bestGain, nextQ)) break;
        }
      }

      // Commit updated band and refresh totalResp
      band.freq = bestFreq;
      band.gain = bestGain;
      band.q = bestQ;
      evaluateBandOnGrid(band.filterType, bestFreq, bestGain, bestQ, evalFreqs, prevResp, fs);
      for (let i = 0; i < EVAL_POINTS; i++) {
        totalResp[i] = baseResp[i] + prevResp[i];
      }
    }
  }

  // 5. Filter out negligible bands (|gain| < 0.2 dB), sort by frequency, round cleanly
  const finalBands: FilterBand[] = workingBands
    .filter((b) => Math.abs(b.gain) >= 0.2)
    .sort((a, b) => a.freq - b.freq)
    .map((b) => ({
      id: generateId("band"),
      enabled: true,
      filterType: b.filterType,
      freq: clamp(b.freq >= 1000 ? Math.round(b.freq) : Math.round(b.freq * 10) / 10, minFreq, maxFreq),
      gain: clamp(Math.round(b.gain * 10) / 10, -maxGainDb, maxGainDb),
      q: Math.round(b.q * 100) / 100,
      channel: "all",
    }));

  // 6. Compute final exact RMSE using computeBandMagnitudeDb
  let sumSq = 0;
  for (let i = 0; i < EVAL_POINTS; i++) {
    const f = evalFreqs[i];
    let eqDb = 0;
    for (let j = 0; j < finalBands.length; j++) {
      eqDb += computeBandMagnitudeDb(finalBands[j], f, fs);
    }
    const err = targetDb[i] - eqDb;
    sumSq += err * err;
  }
  const rmseDb = Math.round(Math.sqrt(sumSq / EVAL_POINTS) * 100) / 100;
  const preamp = computeAutoPreamp(finalBands, fs);

  return {
    bands: finalBands,
    preamp,
    rmseDb,
  };
}

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}
