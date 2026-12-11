import { createPortal } from "react-dom";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  computeBiquadCoeffs,
  evaluateBiquadMagnitudeDb,
  evaluateChannelResponseDb,
  freqToNote,
  getBandResponseChannel,
  getEqChannelResponses,
  getSampleRate,
  peakScanFrequencies,
} from "../dsp/biquad";
import {
  FR_REF_DB,
  getTargetSplDb,
  interpolateFr,
  type FrPoint,
  type TargetId,
} from "../dsp/targets";
import type { Theme, Translations } from "../i18n";
import {
  FILTER_TYPE_MAP,
  FILTER_TYPES,
  getBandColor,
  type DbScale,
  type FilterBand,
  type FilterType,
} from "../types/eq";

export type ViewMode = "eq" | "fr";

interface EqCanvasProps {
  bands: FilterBand[];
  selectedBandId: string | null;
  preamp: number;
  presetChannel?: string;
  sampleRate?: number | null;
  channelLayout?: readonly string[] | null;
  enabled: boolean;
  dbScale: DbScale;
  viewMode: ViewMode;
  showNodeStems: boolean;
  theme: Theme;
  targetId: TargetId;
  headphoneFr: FrPoint[] | null;
  headphoneFrName: string | null;
  t: Translations;
  onSelectBand: (id: string | null) => void;
  onAddBand: (
    freq: number,
    gain: number,
    filterType?: FilterType,
    q?: number
  ) => void;
  onUpdateBand: (id: string, patch: Partial<FilterBand>, commit?: boolean) => void;
  onDeleteBand: (id: string) => void;
  onBeginDrag?: () => void;
  onEndDrag?: () => void;
}

interface ContextMenuState {
  x: number;
  y: number;
  bandId: string;
}

const F_MIN = 20;
const F_MAX = 20000;
const LOG_MIN = Math.log10(F_MIN);
const LOG_MAX = Math.log10(F_MAX);

const FR_MIN_DB = 30;
const FR_MAX_DB = 85;
const FR_DB_SPAN = FR_MAX_DB - FR_MIN_DB;

const PAD_LEFT = 40;
const PAD_RIGHT = 14;
const PAD_TOP = 16;
const PAD_BOTTOM = 26;

const FREQ_GRID_LINES = [
  20, 30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900,
  1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 16000, 20000,
];

const FREQ_LABELS = [30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 16000];

const SQUIG_FREQ_TICKS = [
  20, 30, 40, 50, 60, 80, 100, 150, 200, 300, 400, 500, 600, 800, 1000, 1500,
  2000, 3000, 4000, 5000, 6000, 8000, 10000, 15000, 20000,
];

function formatFreqLabel(f: number): string {
  return f >= 1000 ? `${f / 1000}k` : `${f}`;
}

function formatSquigFreqLabel(f: number): string {
  if (f === 20) return "20Hz";
  if (f === 20000) return "20kHz";
  if (f >= 1000) {
    const khz = f / 1000;
    return Number.isInteger(khz) ? `${khz}k` : `${khz.toFixed(1)}k`;
  }
  return `${f}`;
}

function formatFreqExact(f: number, hzUnit: string, khzUnit: string): string {
  if (f >= 1000) {
    return `${(f / 1000).toFixed(2)} ${khzUnit}`;
  }
  return `${Math.round(f)} ${hzUnit}`;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace("#", "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(240, 240, 240, ${alpha})`;
}

function readThemePalette() {
  const styles = getComputedStyle(document.documentElement);
  const get = (name: string, fallback: string) =>
    styles.getPropertyValue(name).trim() || fallback;
  return {
    bg: get("--bg", "#101216"),
    surface: get("--surface", "#191c22"),
    border: get("--border", "#303338"),
    line: get("--line", "#26292d"),
    text: get("--text", "#f0f0f0"),
    muted: get("--muted", "#a4adba"),
    subtle: get("--subtle", "#8a93a3"),
    primary: get("--primary", "#eeeeee"),
    primaryText: get("--primary-text", "#17191b"),
    amber: get("--amber", "#d8c094"),
    red: get("--red", "#e0a1a1"),
  };
}

export const EqCanvas: React.FC<EqCanvasProps> = ({
  bands,
  selectedBandId,
  preamp,
  presetChannel = "all",
  sampleRate,
  channelLayout,
  enabled,
  dbScale,
  viewMode,
  showNodeStems,
  theme,
  targetId,
  headphoneFr,
  headphoneFrName,
  t,
  onSelectBand,
  onAddBand,
  onUpdateBand,
  onDeleteBand,
  onBeginDrag,
  onEndDrag,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 660, height: 360 });
  const [hoverPos, setHoverPos] = useState<{
    x: number;
    y: number;
    freq: number;
    db: number;
  } | null>(null);
  const [hoveredBandId, setHoveredBandId] = useState<string | null>(null);
  const wheelGesture = useRef<{ band: string; timeout: ReturnType<typeof setTimeout> } | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const hoverRafRef = useRef<number | null>(null);
  const pendingHoverRef = useRef<{
    x: number;
    y: number;
    freq: number;
    db: number;
  } | null | undefined>(undefined);

  const scheduleHoverPos = useCallback(
    (next: { x: number; y: number; freq: number; db: number } | null) => {
      pendingHoverRef.current = next;
      if (hoverRafRef.current !== null) return;
      hoverRafRef.current = requestAnimationFrame(() => {
        hoverRafRef.current = null;
        if (pendingHoverRef.current !== undefined) {
          setHoverPos(pendingHoverRef.current);
          pendingHoverRef.current = undefined;
        }
      });
    },
    []
  );

  useEffect(() => {
    return () => {
      if (hoverRafRef.current !== null) {
        cancelAnimationFrame(hoverRafRef.current);
      }
    };
  }, []);

  const dragRef = useRef<{
    bandId: string;
    pointerId: number;
    started: boolean;
    lastX: number;
    lastY: number;
    freq: number;
    gain: number;
    sentFreq: number;
    sentGain: number;
    hasGain: boolean;
  } | null>(null);

  const fs = getSampleRate(sampleRate ?? undefined);
  const maxPlotFreq = Math.min(F_MAX, fs / 2);
  const channelResponses = useMemo(
    () => getEqChannelResponses(bands, fs, presetChannel, channelLayout),
    [bands, fs, presetChannel, channelLayout]
  );
  const plotW = Math.max(100, size.width - PAD_LEFT - PAD_RIGHT);
  const plotH = Math.max(80, size.height - PAD_TOP - PAD_BOTTOM);
  const hasFr = Boolean(headphoneFr && headphoneFr.length >= 2);
  const isFrMode = viewMode === "fr";

  const freqToX = useCallback(
    (freq: number) => {
      const clamped = clamp(freq, F_MIN, F_MAX);
      const tNorm = (Math.log10(clamped) - LOG_MIN) / (LOG_MAX - LOG_MIN);
      return PAD_LEFT + tNorm * plotW;
    },
    [plotW]
  );

  const xToFreq = useCallback(
    (x: number) => {
      const tNorm = clamp((x - PAD_LEFT) / plotW, 0, 1);
      return Math.pow(10, LOG_MIN + tNorm * (LOG_MAX - LOG_MIN));
    },
    [plotW]
  );

  const dbToY = useCallback(
    (db: number) => {
      if (isFrMode) {
        const tNorm = (FR_MAX_DB - db) / FR_DB_SPAN;
        return PAD_TOP + tNorm * plotH;
      }
      const tNorm = (dbScale - db) / (2 * dbScale);
      return PAD_TOP + tNorm * plotH;
    },
    [isFrMode, dbScale, plotH]
  );

  const yToDb = useCallback(
    (y: number) => {
      const tNorm = (y - PAD_TOP) / plotH;
      if (isFrMode) {
        return FR_MAX_DB - tNorm * FR_DB_SPAN;
      }
      return dbScale - tNorm * (2 * dbScale);
    },
    [isFrMode, dbScale, plotH]
  );

  const evalTotalEqAt = useCallback(
    (freq: number, band?: FilterBand): number => {
      if (freq > maxPlotFreq) return 0;
      const channel = band ? getBandResponseChannel(band, presetChannel, channelLayout) : undefined;
      const response = channelResponses.find((curve) => curve.channel === channel)
        ?? channelResponses[0];
      return evaluateChannelResponseDb(response, freq, fs);
    },
    [channelResponses, fs, maxPlotFreq, presetChannel, channelLayout]
  );

  const getBandNodeDb = useCallback(
    (band: FilterBand): number => {
      if (isFrMode) {
        const base =
          hasFr && headphoneFr ? interpolateFr(headphoneFr, band.freq) : FR_REF_DB;
        return base + evalTotalEqAt(band.freq, band);
      }
      const meta = FILTER_TYPE_MAP[band.filterType];
      return meta?.hasGain ? band.gain : 0;
    },
    [isFrMode, hasFr, headphoneFr, evalTotalEqAt]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setSize({ width: Math.floor(width), height: Math.floor(height) });
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!contextMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    const onDown = () => setContextMenu(null);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [contextMenu]);

  const hitTestBand = useCallback(
    (px: number, py: number): FilterBand | null => {
      const ordered = [...bands].sort((a, b) =>
        a.id === selectedBandId ? -1 : b.id === selectedBandId ? 1 : 0
      );
      for (const band of ordered) {
        const bx = freqToX(band.freq);
        const by = clamp(dbToY(getBandNodeDb(band)), PAD_TOP + 6, PAD_TOP + plotH - 6);
        const dist = Math.hypot(px - bx, py - by);
        if (dist <= 16) {
          return band;
        }
      }
      return null;
    },
    [bands, selectedBandId, freqToX, dbToY, getBandNodeDb, plotH]
  );

  const finishWheelGesture = useCallback(() => {
    if (!wheelGesture.current) return;
    clearTimeout(wheelGesture.current.timeout);
    wheelGesture.current = null;
    onEndDrag?.();
  }, [onEndDrag]);

  useEffect(() => () => {
    if (wheelGesture.current) clearTimeout(wheelGesture.current.timeout);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const target = hitTestBand(px, py);
      if (!target || dragRef.current || e.deltaY === 0) return;
      const meta = FILTER_TYPE_MAP[target.filterType];
      if (!meta?.hasQ) return;

      e.preventDefault();
      const factor = e.shiftKey ? 1.02 : 1.1;
      const nextQ = e.deltaY < 0 ? target.q * factor : target.q / factor;
      const clampedQ = Math.round(clamp(nextQ, 0.1, 20.0) * 1000) / 1000;
      if (clampedQ === target.q) return;
      if (wheelGesture.current?.band !== target.id) finishWheelGesture();
      if (wheelGesture.current) clearTimeout(wheelGesture.current.timeout);
      else onBeginDrag?.();
      wheelGesture.current = { band: target.id, timeout: setTimeout(finishWheelGesture, 200) };
      onUpdateBand(target.id, { q: clampedQ }, false);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [finishWheelGesture, hitTestBand, onBeginDrag, onUpdateBand]);

  // Render canvas (only resize backing store when pixel dimensions actually change!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const palette = readThemePalette();

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.floor(size.width * dpr));
    const targetH = Math.max(1, Math.floor(size.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Flat Canvas Background
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, size.width, size.height);

    // 2. Frequency vertical grid lines
    if (isFrMode) {
      for (const f of SQUIG_FREQ_TICKS) {
        const x = Math.round(freqToX(f)) + 0.5;
        const isZoneDivider = f === 200 || f === 2000;
        const isDecade = f === 100 || f === 1000 || f === 10000;
        ctx.strokeStyle = isZoneDivider
          ? palette.subtle
          : isDecade
            ? palette.border
            : palette.line;
        ctx.lineWidth = isZoneDivider ? 1.25 : 1;
        ctx.beginPath();
        ctx.moveTo(x, PAD_TOP);
        ctx.lineTo(x, PAD_TOP + plotH);
        ctx.stroke();
      }
    } else {
      ctx.lineWidth = 1;
      for (const f of FREQ_GRID_LINES) {
        const x = Math.round(freqToX(f)) + 0.5;
        const isMajor = FREQ_LABELS.includes(f);
        ctx.strokeStyle = isMajor ? palette.border : palette.line;
        ctx.beginPath();
        ctx.moveTo(x, PAD_TOP);
        ctx.lineTo(x, PAD_TOP + plotH);
        ctx.stroke();
      }
    }

    // 3. dB horizontal grid lines
    ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";

    if (isFrMode) {
      for (let db = FR_MIN_DB; db <= FR_MAX_DB; db += 5) {
        const y = Math.round(dbToY(db)) + 0.5;
        const isRef = db === FR_REF_DB;
        ctx.strokeStyle = isRef ? palette.border : palette.line;
        ctx.lineWidth = isRef ? 1.25 : 1;
        ctx.beginPath();
        ctx.moveTo(PAD_LEFT, y);
        ctx.lineTo(PAD_LEFT + plotW, y);
        ctx.stroke();

        ctx.fillStyle = isRef ? palette.muted : palette.subtle;
        ctx.fillText(`${db}`, PAD_LEFT - 7, y);
      }
    } else {
      const dbStep = dbScale === 12 ? 3 : 6;
      for (let db = -dbScale; db <= dbScale; db += dbStep) {
        const y = Math.round(dbToY(db)) + 0.5;
        const isZero = db === 0;
        ctx.strokeStyle = isZero ? palette.border : palette.line;
        ctx.lineWidth = isZero ? 1.25 : 1;
        ctx.beginPath();
        ctx.moveTo(PAD_LEFT, y);
        ctx.lineTo(PAD_LEFT + plotW, y);
        ctx.stroke();

        ctx.fillStyle = isZero ? palette.muted : palette.subtle;
        const label = db > 0 ? `+${db}` : `${db}`;
        ctx.fillText(label, PAD_LEFT - 7, y);
      }
    }

    // Frequency axis labels
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = palette.subtle;
    if (isFrMode) {
      const rightLabelW = ctx.measureText(formatSquigFreqLabel(20000)).width;
      const rightGuardX = PAD_LEFT + plotW - rightLabelW - 6;
      let lastLabelRight = -Infinity;
      for (const f of SQUIG_FREQ_TICKS) {
        const x = freqToX(f);
        const text = formatSquigFreqLabel(f);
        const tw = ctx.measureText(text).width;
        const clampedX =
          f === 20
            ? Math.max(x, PAD_LEFT + tw / 2)
            : f === 20000
              ? Math.min(x, PAD_LEFT + plotW - tw / 2)
              : x;
        const leftEdge = clampedX - tw / 2;
        const rightEdge = clampedX + tw / 2;
        if (f !== 20000 && rightEdge > rightGuardX) {
          continue;
        }
        if (leftEdge - lastLabelRight >= 6 || f === 20000) {
          ctx.fillText(text, clampedX, PAD_TOP + plotH + 7);
          lastLabelRight = rightEdge;
        }
      }
    } else {
      for (const f of FREQ_LABELS) {
        const x = freqToX(f);
        ctx.fillText(formatFreqLabel(f), x, PAD_TOP + plotH + 7);
      }
    }

    // Crisp 1px plot border
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(PAD_LEFT + 0.5, PAD_TOP + 0.5, plotW - 1, plotH - 1);

    // Clip curves to plot area
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD_LEFT, PAD_TOP, plotW, plotH);
    ctx.clip();

    const gridSize = Math.min(640, Math.max(240, Math.floor(plotW)));
    const samples = new Set([F_MIN, F_MAX, maxPlotFreq]);
    for (let i = 1; i < gridSize - 1; i++) {
      samples.add(Math.pow(10, LOG_MIN + i / (gridSize - 1) * (LOG_MAX - LOG_MIN)));
    }
    for (const freq of peakScanFrequencies(bands, fs)) {
      if (freq > F_MIN && freq < maxPlotFreq) samples.add(freq);
    }
    const measurement = hasFr && headphoneFr ? headphoneFr : null;
    if (measurement) {
      for (const freq of [measurement[0].freq, measurement[measurement.length - 1].freq]) {
        if (freq > F_MIN && freq < F_MAX) samples.add(freq);
      }
    }
    const freqs = [...samples].filter((freq) => freq >= F_MIN).sort((a, b) => a - b);
    const sampleCount = freqs.length;
    const xs = freqs.map(freqToX);
    const channelCurves = channelResponses.map((response) =>
      freqs.map((freq) => evaluateChannelResponseDb(response, freq, fs))
    );
    const measuredLevels = freqs.map((freq) =>
      measurement && freq >= measurement[0].freq && freq <= measurement[measurement.length - 1].freq
        ? interpolateFr(measurement, freq)
        : null
    );
    const trace = (valueAt: (i: number) => number | null) => {
      ctx.beginPath();
      let connected = false;
      for (let i = 0; i < sampleCount; i++) {
        const value = valueAt(i);
        if (value === null) {
          connected = false;
          continue;
        }
        const y = dbToY(value);
        if (connected) ctx.lineTo(xs[i], y);
        else ctx.moveTo(xs[i], y);
        connected = true;
      }
    };

    if (isFrMode) {
      const frBlue = theme === "dark" ? "#4b7bec" : "#1e40af";
      const eqGreen = theme === "dark" ? "#22c55e" : "#16a34a";

      // 1. Target curve (when selected): 1.8px grey dashed line (--subtle)
      if (targetId !== "none") {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < sampleCount; i++) {
          const y = dbToY(getTargetSplDb(targetId, freqs[i]));
          if (i === 0) ctx.moveTo(xs[i], y);
          else ctx.lineTo(xs[i], y);
        }
        ctx.strokeStyle = palette.subtle;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Headphone raw FR (when loaded): 1.8px calm steel-blue line
      if (measurement) {
        ctx.save();
        trace((i) => measuredLevels[i]);
        ctx.strokeStyle = frBlue;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();
      }

      // 3. Resulting FR + EQ curve (or 60 + EQ(f) if no FR loaded): 2.2px calm green line
      ctx.save();
      ctx.lineWidth = 2.2;
      channelCurves.forEach((levels, channelIndex) => {
        trace((i) => {
          if (freqs[i] > maxPlotFreq || (measurement && measuredLevels[i] === null)) return null;
          return (measuredLevels[i] ?? FR_REF_DB) + levels[i];
        });
        ctx.strokeStyle = !enabled ? palette.subtle :
          channelCurves.length === 1 ? eqGreen : getBandColor(channelIndex);
        ctx.stroke();
      });
      ctx.restore();
    } else {
      const zeroY = dbToY(0);

      // 3.5. In pure EQ mode, only show FR correction overlay when a headphone FR is loaded
      if (measurement) {
        ctx.save();
        trace((i) => {
          const level = measuredLevels[i];
          return level === null ? null : getTargetSplDb(targetId, freqs[i]) - level;
        });
        ctx.strokeStyle = palette.amber;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Selected band subtle 8% --text fill + fine monochrome stroke
      const selectedBand = bands.find((b) => b.id === selectedBandId) ?? null;
      if (selectedBand) {
        const selCoeffs = computeBiquadCoeffs(
          selectedBand.filterType,
          selectedBand.freq,
          selectedBand.gain,
          selectedBand.q,
          fs,
          selectedBand.bandwidthOct
        );
        const selActive = selectedBand.enabled && enabled;
        const lastIndex = freqs.filter((freq) => freq <= maxPlotFreq).length - 1;
        const selectedResponse = (i: number) =>
          i <= lastIndex ? evaluateBiquadMagnitudeDb(selCoeffs, freqs[i], fs) : null;

        if (lastIndex >= 0) {
          trace(selectedResponse);
          ctx.save();
          ctx.lineTo(xs[lastIndex], zeroY);
          ctx.lineTo(xs[0], zeroY);
          ctx.closePath();
          ctx.fillStyle = hexToRgba(palette.text, selActive ? 0.08 : 0.03);
          ctx.fill();
          ctx.restore();
        }
        trace(selectedResponse);
        ctx.strokeStyle = selActive
          ? hexToRgba(palette.text, 0.35)
          : hexToRgba(palette.subtle, 0.25);
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      channelCurves.forEach((levels, channelIndex) => {
        trace((i) => freqs[i] <= maxPlotFreq ? levels[i] : null);
        const color = channelCurves.length === 1 ? palette.text : getBandColor(channelIndex);
        ctx.strokeStyle = enabled ? color : palette.subtle;
        ctx.lineWidth = 2;
        ctx.stroke();

        const offset = channelResponses[channelIndex].hasPreamp ? preamp : 0;
        if (!enabled || (Math.abs(offset) <= 0.001 && !levels.some((level) => level > 0.05))) return;
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = channelCurves.length === 1 ? palette.subtle : color;
        trace((i) => freqs[i] <= maxPlotFreq ? levels[i] + offset : null);
        ctx.stroke();

        ctx.strokeStyle = palette.red;
        ctx.setLineDash([]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const limit = 0.05;
        for (let i = 1; i < sampleCount && freqs[i] <= maxPlotFreq; i++) {
          const before = levels[i - 1] + offset;
          const after = levels[i] + offset;
          if (before <= limit && after <= limit) continue;
          const crossX = xs[i - 1] + (xs[i] - xs[i - 1]) * (limit - before) / (after - before);
          ctx.moveTo(before > limit ? xs[i - 1] : crossX, dbToY(Math.max(before, limit)));
          ctx.lineTo(after > limit ? xs[i] : crossX, dbToY(Math.max(after, limit)));
        }
        ctx.stroke();
        ctx.restore();
      });
    }

    // 7. Hover Crosshair
    if (hoverPos && !dragRef.current) {
      ctx.save();
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hoverPos.x, PAD_TOP);
      ctx.lineTo(hoverPos.x, PAD_TOP + plotH);
      ctx.moveTo(PAD_LEFT, hoverPos.y);
      ctx.lineTo(PAD_LEFT + plotW, hoverPos.y);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore(); // End plot clip

    // 8. Band Nodes — Pure Monochrome (positioned on resulting curve in FR mode)
    bands.forEach((band, idx) => {
      const bx = freqToX(band.freq);
      const by = clamp(
        dbToY(getBandNodeDb(band)),
        PAD_TOP + 6,
        PAD_TOP + plotH - 6
      );
      const isSelected = band.id === selectedBandId;
      const isHovered = band.id === hoveredBandId;
      const isActive = band.enabled && enabled;
      const radius = isSelected ? 10 : isHovered ? 9.5 : 8.5;

      // Optional vertical dashed stem connecting floating EQ node to the summed curve
      if (!isFrMode && showNodeStems && isActive) {
        const curveDbAtBand = evalTotalEqAt(band.freq, band);
        const curveY = clamp(dbToY(curveDbAtBand), PAD_TOP, PAD_TOP + plotH);
        if (Math.abs(curveY - by) > radius + 3) {
          ctx.save();
          ctx.setLineDash([2, 3]);
          ctx.strokeStyle = hexToRgba(palette.text, isSelected ? 0.55 : 0.28);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(bx, by + (curveY > by ? radius : -radius));
          ctx.lineTo(bx, curveY);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(bx, curveY, isSelected ? 2.8 : 2.2, 0, Math.PI * 2);
          ctx.fillStyle = isSelected ? palette.primary : palette.muted;
          ctx.fill();
          ctx.restore();
        }
      }

      ctx.save();
      ctx.beginPath();
      ctx.arc(bx, by, radius, 0, Math.PI * 2);

      if (!isActive) {
        ctx.fillStyle = palette.bg;
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.setLineDash([3, 2]);
        ctx.strokeStyle = palette.subtle;
        ctx.stroke();
      } else if (isSelected) {
        ctx.fillStyle = palette.primary;
        ctx.fill();
      } else {
        ctx.fillStyle = palette.surface;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = isHovered ? palette.text : palette.muted;
        ctx.stroke();
      }
      ctx.restore();

      // Band number
      ctx.font = "600 9.5px 'Segoe UI', -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if (!isActive) {
        ctx.fillStyle = palette.subtle;
      } else if (isSelected) {
        ctx.fillStyle = palette.primaryText;
      } else {
        ctx.fillStyle = palette.text;
      }
      ctx.fillText(String(idx + 1), bx, by + 0.5);

      // Channel tag if non-"all"
      if (band.channel && band.channel !== "all") {
        const tag = band.channel.toUpperCase();
        ctx.font = "600 8.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        const tw = ctx.measureText(tag).width + 6;
        const tx = bx + radius - 1;
        const ty = by - radius - 7;
        ctx.fillStyle = palette.surface;
        ctx.strokeStyle = isSelected ? palette.primary : palette.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(tx - tw / 2, ty - 6, tw, 12, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isSelected ? palette.text : palette.muted;
        ctx.fillText(tag, tx, ty + 0.5);
      }
    });
  }, [
    size,
    bands,
    channelResponses,
    fs,
    maxPlotFreq,
    selectedBandId,
    hoveredBandId,
    preamp,
    enabled,
    dbScale,
    viewMode,
    showNodeStems,
    isFrMode,
    hasFr,
    theme,
    targetId,
    headphoneFr,
    hoverPos,
    plotW,
    plotH,
    freqToX,
    dbToY,
    evalTotalEqAt,
    getBandNodeDb,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || !e.isPrimary || dragRef.current) return;
    finishWheelGesture();
    setContextMenu(null);

    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const hit = hitTestBand(px, py);

    if (hit) {
      onSelectBand(hit.id);
      const meta = FILTER_TYPE_MAP[hit.filterType];
      dragRef.current = {
        bandId: hit.id,
        pointerId: e.pointerId,
        started: false,
        lastX: px,
        lastY: py,
        freq: hit.freq,
        gain: hit.gain,
        sentFreq: hit.freq,
        sentGain: hit.gain,
        hasGain: Boolean(meta?.hasGain),
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    if (dragRef.current) {
      const drag = dragRef.current;
      if (drag.pointerId !== e.pointerId) return;
      const dx = px - drag.lastX;
      const dy = py - drag.lastY;
      if (!drag.started && Math.hypot(dx, dy) < 2) return;
      drag.lastX = px;
      drag.lastY = py;

      const precision = e.shiftKey ? 0.2 : 1.0;
      const lockFreq = e.altKey;
      const lockGain = e.ctrlKey || e.metaKey;

      let nextFreq = drag.freq;
      let nextGain = drag.gain;

      if (!lockFreq) {
        const logSpan = LOG_MAX - LOG_MIN;
        const deltaLog = (dx / plotW) * logSpan * precision;
        const nextLog = clamp(Math.log10(drag.freq) + deltaLog, LOG_MIN, LOG_MAX);
        nextFreq = Math.pow(10, nextLog);
      }

      if (!lockGain && drag.hasGain) {
        const dbSpan = isFrMode ? FR_DB_SPAN : 2 * dbScale;
        const deltaDb = -(dy / plotH) * dbSpan * precision;
        nextGain = clamp(drag.gain + deltaDb, -24, 24);
      }

      const roundedFreq =
        nextFreq === drag.freq
          ? drag.sentFreq
          : nextFreq >= 1000
          ? Math.round(nextFreq)
          : Math.round(nextFreq * 10) / 10;
      const roundedGain = nextGain === drag.gain ? drag.sentGain : Math.round(nextGain * 100) / 100;
      drag.freq = nextFreq;
      drag.gain = nextGain;
      if (roundedFreq === drag.sentFreq && roundedGain === drag.sentGain) return;
      drag.sentFreq = roundedFreq;
      drag.sentGain = roundedGain;
      if (!drag.started) {
        drag.started = true;
        onBeginDrag?.();
      }

      onUpdateBand(
        drag.bandId,
        drag.hasGain
          ? { freq: roundedFreq, gain: roundedGain }
          : { freq: roundedFreq },
        false
      );

      const displayDb = isFrMode
        ? (hasFr && headphoneFr ? interpolateFr(headphoneFr, roundedFreq) : FR_REF_DB) +
          evalTotalEqAt(roundedFreq, bands.find((band) => band.id === drag.bandId))
        : drag.hasGain
          ? roundedGain
          : 0;
      scheduleHoverPos({
        x: freqToX(roundedFreq),
        y: dbToY(displayDb),
        freq: roundedFreq,
        db: displayDb,
      });
      return;
    }

    const inPlot =
      px >= PAD_LEFT &&
      px <= PAD_LEFT + plotW &&
      py >= PAD_TOP &&
      py <= PAD_TOP + plotH;

    if (inPlot) {
      scheduleHoverPos({
        x: px,
        y: py,
        freq: xToFreq(px),
        db: yToDb(py),
      });
    } else {
      scheduleHoverPos(null);
    }

    const hit = hitTestBand(px, py);
    setHoveredBandId(hit ? hit.id : null);
  };

  const finishDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (drag.started) onEndDrag?.();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    scheduleHoverPos(null);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    const hit = hitTestBand(px, py);
    if (hit) {
      onUpdateBand(hit.id, { enabled: !hit.enabled }, true);
      return;
    }

    if (
      px >= PAD_LEFT &&
      px <= PAD_LEFT + plotW &&
      py >= PAD_TOP &&
      py <= PAD_TOP + plotH
    ) {
      const freq = Math.round(xToFreq(px));
      const rawGain = isFrMode
        ? yToDb(py) -
          ((hasFr && headphoneFr ? interpolateFr(headphoneFr, freq) : FR_REF_DB) +
            evalTotalEqAt(freq))
        : yToDb(py);
      const gain = Math.round(clamp(rawGain, -24, 24) * 10) / 10;
      // Smart shelf/peak selection by frequency zone
      if (freq < 90) {
        onAddBand(freq, gain, "LSC", 0.71);
      } else if (freq > 8000) {
        onAddBand(freq, gain, "HSC", 0.71);
      } else {
        onAddBand(freq, gain, "PK", 1.41);
      }
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const hit = hitTestBand(px, py);
    if (!hit) {
      setContextMenu(null);
      return;
    }
    onSelectBand(hit.id);
    setContextMenu({
      x: Math.min(e.clientX, window.innerWidth - 216),
      y: Math.min(e.clientY, window.innerHeight - 278),
      bandId: hit.id,
    });
  };

  const contextBand = contextMenu
    ? bands.find((b) => b.id === contextMenu.bandId) || null
    : null;

  return (
    <div
      ref={containerRef}
      className="relative flex-1 min-h-0 w-full bg-[var(--bg)] overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full"
        style={{
          touchAction: "none",
          cursor: dragRef.current
            ? "grabbing"
            : hoveredBandId
              ? "grab"
              : "crosshair",
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        onPointerLeave={() => {
          if (!dragRef.current) {
            scheduleHoverPos(null);
            setHoveredBandId(null);
          }
        }}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
      />

      {channelResponses.length > 1 && (
        <div
          className="pointer-events-none absolute flex gap-2 text-[11px] font-medium"
          style={{ right: PAD_RIGHT + 8, top: PAD_TOP + 6 }}
        >
          {channelResponses.map(({ channel }, i) => (
            <span key={channel} style={{ color: getBandColor(i) }}>{channel}</span>
          ))}
        </div>
      )}

      {/* Bottom-left Squiglink-style legend in FR mode (clean plain text rows, NO boxy pill/border) */}
      {isFrMode && (
        <div
          className="pointer-events-none absolute flex flex-col gap-0.5 text-[11px] font-medium leading-tight select-none"
          style={{ left: PAD_LEFT + 10, bottom: PAD_BOTTOM + 8 }}
        >
          {targetId !== "none" && (
            <span className="text-[var(--subtle)]">
              {t.targets[targetId]} Target
            </span>
          )}
          {hasFr && (
            <span
              style={{ color: theme === "dark" ? "#4b7bec" : "#1e40af" }}
            >
              {headphoneFrName || t.frLegendPastedName}
            </span>
          )}
          <span
            style={{
              color: enabled
                ? theme === "dark"
                  ? "#22c55e"
                  : "#16a34a"
                : "var(--subtle)",
            }}
          >
            {hasFr
              ? `${headphoneFrName || t.frLegendPastedName} EQ`
              : t.frLegendEqNoFr}
          </span>
        </div>
      )}

      {/* Top-left Active FR Correction Label in EQ mode (only when headphone FR is loaded) */}
      {!isFrMode && hasFr && (
        <div
          className="pointer-events-none absolute flex items-center gap-1.5 px-1.5 py-0.5 rounded-[5px] bg-[var(--surface)]/90 border border-[var(--border)] text-[10px] text-[var(--muted)]"
          style={{ left: PAD_LEFT + 8, top: PAD_TOP + 6 }}
        >
          <span
            className="w-2.5 h-0 border-t-[1.5px] border-dashed shrink-0"
            style={{ borderColor: "var(--amber)" }}
          />
          <span className="truncate max-w-[200px]">
            {targetId !== "none" ? t.targets[targetId] : "Flat (60 dB)"}
            {` · ${headphoneFrName || "FR"} (${t.canvasTargetCorrectionSuffix})`}
          </span>
        </div>
      )}

      {/* Top-right Hover Crosshair Readout */}
      <div className="pointer-events-none absolute top-2.5 right-4 flex items-center gap-1.5">
        {!enabled && (
          <span className="px-2 py-0.5 rounded-[6px] bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--muted)] text-[11px] font-medium">
            {t.bypassedBadge}
          </span>
        )}
        {hoverPos && (
          <div className="px-2 py-0.5 rounded-[6px] bg-[var(--surface)] border border-[var(--border)] text-[11px] font-mono tabular-nums text-[var(--muted)]">
            <span className="text-[var(--text)]">
              {formatFreqExact(hoverPos.freq, t.hzUnit, t.khzUnit)}
            </span>
            <span className="text-[var(--subtle)]"> ({freqToNote(hoverPos.freq)})</span>
            <span className="mx-1.5 text-[var(--border)]">·</span>
            <span className="text-[var(--text)]">
              {!isFrMode && hoverPos.db >= 0 ? "+" : ""}
              {hoverPos.db.toFixed(1)} {t.dbUnit}
            </span>
          </div>
        )}
      </div>

      {/* Right-Click Context Menu */}
      {contextMenu && contextBand && createPortal(
        <div
          className="fixed z-40 w-52 max-h-[calc(100vh-16px)] overflow-auto rounded-[8px] bg-[var(--surface)] border border-[var(--border)] py-1 text-xs text-[var(--text)]"
          style={{ left: Math.max(8, contextMenu.x), top: Math.max(8, contextMenu.y) }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-[var(--subtle)] border-b border-[var(--line)] mb-1 font-mono tabular-nums">
            {t.bandTitle(bands.findIndex((b) => b.id === contextBand.id) + 1)} ·{" "}
            {Math.round(contextBand.freq)} {t.hzUnit}
          </div>

          {/* Filter Type Grid */}
          <div className="px-2.5 py-1">
            <div className="text-[10px] text-[var(--subtle)] mb-1">
              {t.filterTypeLabel}
            </div>
            <div className="grid grid-cols-4 gap-1">
              {FILTER_TYPES.map((ft) => (
                <button
                  key={ft.type}
                  type="button"
                  title={t.filters[ft.type].label}
                  onClick={() => {
                    onUpdateBand(
                      contextBand.id,
                      { filterType: ft.type as FilterType },
                      true
                    );
                    setContextMenu(null);
                  }}
                  className={`px-1 py-0.5 rounded-[4px] text-[10px] font-mono border transition-colors cursor-pointer ${
                    contextBand.filterType === ft.type
                      ? "bg-[var(--primary)] text-[var(--primary-text)] border-[var(--primary)]"
                      : "bg-[var(--surface-raised)] text-[var(--muted)] border-[var(--border)] hover:text-[var(--text)]"
                  }`}
                >
                  {ft.type}
                </button>
              ))}
            </div>
          </div>

          {/* Channel Quick Switch */}
          <div className="px-2.5 py-1.5 border-t border-[var(--line)] mt-1">
            <div className="text-[10px] text-[var(--subtle)] mb-1">
              {t.channelLabel}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(["all", "L", "R"] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => {
                    onUpdateBand(contextBand.id, { channel: ch }, true);
                    setContextMenu(null);
                  }}
                  className={`px-2 py-0.5 rounded-[4px] text-[10px] font-medium border transition-colors cursor-pointer ${
                    contextBand.channel === ch
                      ? "bg-[var(--primary)] text-[var(--primary-text)] border-[var(--primary)]"
                      : "bg-[var(--surface-raised)] text-[var(--muted)] border-[var(--border)] hover:text-[var(--text)]"
                  }`}
                >
                  {t.channels[ch]?.short ?? ch}
                </button>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="border-t border-[var(--line)] mt-1 pt-1 flex flex-col">
            <button
              type="button"
              onClick={() => {
                onUpdateBand(contextBand.id, { enabled: !contextBand.enabled }, true);
                setContextMenu(null);
              }}
              className="px-2.5 py-1.5 text-left hover:bg-[var(--surface-hover)] transition-colors flex justify-between items-center cursor-pointer"
            >
              <span>{contextBand.enabled ? t.disableBand : t.enableBand}</span>
              <span className="text-[10px] font-mono text-[var(--subtle)]">
                {contextBand.enabled ? t.onShort : t.offShort}
              </span>
            </button>
            {FILTER_TYPE_MAP[contextBand.filterType]?.hasGain && (
              <button
                type="button"
                onClick={() => {
                  onUpdateBand(contextBand.id, { gain: 0 }, true);
                  setContextMenu(null);
                }}
                className="px-2.5 py-1.5 text-left hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
              >
                {t.resetGain}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onDeleteBand(contextBand.id);
                setContextMenu(null);
              }}
              className="px-2.5 py-1.5 text-left text-[var(--red)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              {t.deleteBand}
            </button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};
