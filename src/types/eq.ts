export type FilterType =
  | "PK"
  | "LSC"
  | "HSC"
  | "LS"
  | "HS"
  | "LPQ"
  | "HPQ"
  | "LP"
  | "HP"
  | "BP"
  | "NO"
  | "AP";

export type SourceFormat = "prism" | "peace" | "apo_txt";

export interface FilterBand {
  id: string;
  enabled: boolean;
  filterType: FilterType;
  freq: number;
  gain: number;
  q: number;
  bandwidthOct?: number;
  channel: string;
}

export interface EqPreset {
  id: string;
  name: string;
  description: string;
  device: string;
  channel: string;
  preamp: number;
  enabled: boolean;
  bands: FilterBand[];
  extraCommandsBefore: string[];
  extraCommandsAfter: string[];
  sourceFormat: SourceFormat;
  sourcePath?: string | null;
}

export type ApoMode = "prism" | "peace" | "off";
export type ApoRoute = "none" | "direct" | "indirect" | "ambiguous";

export interface ApoStatus {
  installed: boolean;
  apoDir: string;
  configDir: string;
  writable: boolean;
  prismActive: boolean;
  peaceActive: boolean;
  peaceInstalled: boolean;
  prismRouting: ApoRoute;
  peaceRouting: ApoRoute;
  routingWarnings: string[];
  playbackApoRegistered: boolean;
  otherIncludes: string[];
  hasOtherProcessing: boolean;
  configTxtContent: string;
}

export interface AudioDevice {
  id: string;
  name: string;
  connectionName: string;
  apoInstalled: boolean;
  sampleRate: number | null;
  channelMask: number | null;
  channelLayout: string[] | null;
  apoPreMix: boolean;
  apoPostMix: boolean;
  enhancementsDisabled: boolean;
  isDefault?: boolean;
}

export interface PresetSummary {
  id: string;
  name: string;
  sourceFormat: SourceFormat;
  path: string;
  bandCount: number;
  preamp: number;
}

export type DbScale = 12 | 18 | 24;

export interface FilterTypeMeta {
  type: FilterType;
  label: string;
  shortLabel: string;
  hasGain: boolean;
  hasQ: boolean;
}

export const FILTER_TYPES: FilterTypeMeta[] = [
  { type: "PK", label: "Peak / Bell (PK)", shortLabel: "Peak", hasGain: true, hasQ: true },
  { type: "LSC", label: "Low Shelf Q (LSC)", shortLabel: "Low Shelf Q", hasGain: true, hasQ: true },
  { type: "HSC", label: "High Shelf Q (HSC)", shortLabel: "High Shelf Q", hasGain: true, hasQ: true },
  { type: "LS", label: "Low Shelf Slope (LS)", shortLabel: "Low Shelf", hasGain: true, hasQ: false },
  { type: "HS", label: "High Shelf Slope (HS)", shortLabel: "High Shelf", hasGain: true, hasQ: false },
  { type: "LPQ", label: "Low Pass Q (LPQ)", shortLabel: "Low Pass Q", hasGain: false, hasQ: true },
  { type: "HPQ", label: "High Pass Q (HPQ)", shortLabel: "High Pass Q", hasGain: false, hasQ: true },
  { type: "LP", label: "Low Pass (LP)", shortLabel: "Low Pass", hasGain: false, hasQ: false },
  { type: "HP", label: "High Pass (HP)", shortLabel: "High Pass", hasGain: false, hasQ: false },
  { type: "BP", label: "Band Pass (BP)", shortLabel: "Band Pass", hasGain: false, hasQ: true },
  { type: "NO", label: "Notch (NO)", shortLabel: "Notch", hasGain: false, hasQ: true },
  { type: "AP", label: "All Pass (AP)", shortLabel: "All Pass", hasGain: false, hasQ: true },
];

export const FILTER_TYPE_MAP: Record<FilterType, FilterTypeMeta> = FILTER_TYPES.reduce(
  (acc, item) => {
    acc[item.type] = item;
    return acc;
  },
  {} as Record<FilterType, FilterTypeMeta>
);

export const CHANNEL_OPTIONS = [
  { value: "all", label: "All" },
  { value: "L", label: "Left (L)" },
  { value: "R", label: "Right (R)" },
  { value: "C", label: "Center (C)" },
  { value: "SUB", label: "Sub (SUB)" },
  { value: "RL", label: "Rear L (RL)" },
  { value: "RR", label: "Rear R (RR)" },
  { value: "SL", label: "Side L (SL)" },
  { value: "SR", label: "Side R (SR)" },
] as const;

/** 12 harmonious studio colors inspired by FabFilter Pro-Q */
export const BAND_COLORS: string[] = [
  "#38bdf8", // sky cyan
  "#a78bfa", // violet
  "#34d399", // emerald
  "#fbbf24", // amber
  "#f472b6", // pink
  "#60a5fa", // blue
  "#fb923c", // orange
  "#2dd4bf", // teal
  "#c084fc", // purple
  "#facc15", // yellow
  "#fb7185", // rose
  "#4ade80", // green
];

export function getBandColor(index: number): string {
  return BAND_COLORS[index % BAND_COLORS.length];
}

export function generateId(prefix = "id"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createDefaultPreset(): EqPreset {
  return {
    id: generateId("preset"),
    name: "Studio Neutral",
    description: "Default PrismEQ parametric curve",
    device: "all",
    channel: "all",
    preamp: 0,
    enabled: true,
    bands: [
      {
        id: generateId("band"),
        enabled: true,
        filterType: "LSC",
        freq: 85,
        gain: 2.0,
        q: 0.71,
        channel: "all",
      },
      {
        id: generateId("band"),
        enabled: true,
        filterType: "PK",
        freq: 250,
        gain: -1.5,
        q: 1.4,
        channel: "all",
      },
      {
        id: generateId("band"),
        enabled: true,
        filterType: "PK",
        freq: 3200,
        gain: 1.8,
        q: 1.8,
        channel: "all",
      },
      {
        id: generateId("band"),
        enabled: true,
        filterType: "HSC",
        freq: 10000,
        gain: 1.2,
        q: 0.71,
        channel: "all",
      },
    ],
    extraCommandsBefore: [],
    extraCommandsAfter: [],
    sourceFormat: "prism",
    sourcePath: null,
  };
}

export function clonePreset(preset: EqPreset): EqPreset {
  return {
    ...preset,
    bands: preset.bands.map((b) => ({ ...b })),
    extraCommandsBefore: [...preset.extraCommandsBefore],
    extraCommandsAfter: [...preset.extraCommandsAfter],
  };
}
