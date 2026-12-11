import { displayedBandQ } from "../dsp/biquad";
import { DraftNumberInput } from "./DraftNumberInput";
import React from "react";
import { Plus, Power, Trash2 } from "lucide-react";
import type { Translations } from "../i18n";
import {
  CHANNEL_OPTIONS,
  FILTER_TYPE_MAP,
  type DbScale,
  type FilterBand,
  type FilterType,
} from "../types/eq";
import type { ViewMode } from "./EqCanvas";

const CORE_FILTER_TYPES: FilterType[] = ["PK", "LSC", "HSC", "HPQ", "LPQ"];
const SECONDARY_FILTER_TYPES: FilterType[] = ["LS", "HS", "LP", "HP", "BP", "NO", "AP"];

interface BandInspectorProps {
  bands: FilterBand[];
  sampleRate: number;
  selectedBandId: string | null;
  dbScale: DbScale;
  viewMode: ViewMode;
  showNodeStems: boolean;
  t: Translations;
  onChangeDbScale: (scale: DbScale) => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onToggleNodeStems: () => void;
  onSelectBand: (id: string) => void;
  onUpdateBand: (id: string, patch: Partial<FilterBand>, commit?: boolean) => void;
  onAddBand: () => void;
  onDeleteBand: (id: string) => void;
}

export const BandInspector: React.FC<BandInspectorProps> = ({
  bands,
  sampleRate,
  selectedBandId,
  dbScale,
  viewMode,
  showNodeStems,
  t,
  onChangeDbScale,
  onChangeViewMode,
  onToggleNodeStems,
  onSelectBand,
  onUpdateBand,
  onAddBand,
  onDeleteBand,
}) => {
  const selectedIndex = bands.findIndex((b) => b.id === selectedBandId);
  const band = selectedIndex >= 0 ? bands[selectedIndex] : null;
  const meta = band ? FILTER_TYPE_MAP[band.filterType] : null;

  return (
    <div className="min-h-9 shrink-0 bg-[var(--surface)] border-t border-[var(--line)] px-1.5 py-1 flex flex-wrap items-center gap-1 text-xs select-none">
      {band && meta ? (
        <>
          {/* Band pill selector (B1, B2...) */}
          <select
            value={band.id}
            onChange={(e) => onSelectBand(e.target.value)}
            className="h-6 w-[46px] px-1 rounded-[5px] bg-[var(--surface-raised)] border border-[var(--border)] font-mono tabular-nums font-semibold text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--subtle)] cursor-pointer shrink-0"
          >
            {bands.map((b, i) => (
              <option key={b.id} value={b.id}>
                B{i + 1}
              </option>
            ))}
          </select>

          {/* On/Off Toggle */}
          <button
            type="button"
            onClick={() => onUpdateBand(band.id, { enabled: !band.enabled }, true)}
            title={band.enabled ? t.bypassBandTooltip : t.enableBandTooltip}
            className={`h-6 w-6 shrink-0 rounded-[5px] border flex items-center justify-center transition-colors cursor-pointer ${
              band.enabled
                ? "bg-[var(--primary)] border-[var(--primary)] text-[var(--primary-text)] hover:bg-[var(--primary-hover)]"
                : "bg-[var(--surface)] border-[var(--border)] text-[var(--subtle)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
            }`}
          >
            <Power className="w-3 h-3" />
          </button>

          {/* Core Filter Type Quick-Switch (PK / LSC / HSC / HPQ / LPQ) */}
          <div
            className="h-6 rounded-[5px] border border-[var(--border)] bg-[var(--input)] flex items-center overflow-hidden shrink-0"
            role="group"
            aria-label={t.filterTypeLabel}
          >
            {CORE_FILTER_TYPES.map((ft, idx) => {
              const isActive = band.filterType === ft;
              return (
                <button
                  key={ft}
                  type="button"
                  title={t.filters[ft].label}
                  onClick={() => onUpdateBand(band.id, { filterType: ft }, true)}
                  className={`h-full px-1.5 font-mono text-[10.5px] font-medium transition-colors cursor-pointer ${
                    idx > 0 ? "border-l border-[var(--line)]" : ""
                  } ${
                    isActive
                      ? "bg-[var(--primary)] text-[var(--primary-text)]"
                      : "text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                  }`}
                >
                  {ft}
                </button>
              );
            })}
          </div>

          {/* Secondary Filter Types (LS / HS / LP / HP / BP / NO / AP) */}
          <select
            value={
              SECONDARY_FILTER_TYPES.includes(band.filterType)
                ? band.filterType
                : ""
            }
            onChange={(e) => {
              if (e.target.value) {
                onUpdateBand(
                  band.id,
                  { filterType: e.target.value as FilterType },
                  true
                );
              }
            }}
            title={t.filterTypeLabel}
            className={`h-6 w-[48px] px-1 rounded-[5px] border font-mono text-[10.5px] focus:outline-none focus:border-[var(--subtle)] cursor-pointer shrink-0 ${
              SECONDARY_FILTER_TYPES.includes(band.filterType)
                ? "bg-[var(--primary)] border-[var(--primary)] text-[var(--primary-text)] font-medium"
                : "bg-[var(--input)] border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            <option value="" disabled>
              …
            </option>
            {SECONDARY_FILTER_TYPES.map((ft) => (
              <option key={ft} value={ft}>
                {ft} — {t.filters[ft].short}
              </option>
            ))}
          </select>

          {/* Channel */}
          <select
            value={band.channel || "all"}
            onChange={(e) =>
              onUpdateBand(band.id, { channel: e.target.value }, true)
            }
            title={t.targetChannelTooltip}
            className="h-6 w-[46px] px-1 rounded-[5px] bg-[var(--input)] border border-[var(--border)] text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--subtle)] shrink-0"
          >
            {band.channel && !CHANNEL_OPTIONS.some((ch) => ch.value === band.channel) && (
              <option value={band.channel}>{band.channel}</option>
            )}
            {CHANNEL_OPTIONS.map((ch) => (
              <option key={ch.value} value={ch.value}>
                {t.channels[ch.value]?.short ?? ch.value}
              </option>
            ))}
          </select>

          {/* Freq */}
          <DraftNumberInput
                        min={20}
            max={20000}
            step={1}
            key={band.id + ":freq"}
            value={band.freq}
            title={t.colFreq}
            onCommit={(value) => onUpdateBand(band.id, { freq: value }, true)}
            className="h-6 w-[52px] px-1 rounded-[5px] bg-[var(--input)] border border-[var(--border)] font-mono tabular-nums text-right text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--subtle)] shrink-0"
          />

          {/* Gain */}
          <DraftNumberInput
                        min={-24}
            max={24}
            step={0.1}
            disabled={!meta.hasGain}
            key={band.id + ":gain"}
            value={band.gain}
            title={t.colGain}
            onCommit={(value) => onUpdateBand(band.id, { gain: value }, true)}
            className={`h-6 w-[46px] px-1 rounded-[5px] bg-[var(--input)] border border-[var(--border)] font-mono tabular-nums text-right text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--subtle)] shrink-0 ${
              !meta.hasGain ? "opacity-40 pointer-events-none" : ""
            }`}
          />

          {/* Q */}
          <DraftNumberInput
                        min={0.1}
            max={20}
            step={0.05}
            disabled={!meta.hasQ}
            key={band.id + ":q"}
            value={displayedBandQ(band, sampleRate)}
            title={band.bandwidthOct ? `BW ${band.bandwidthOct} oct · ${t.qLabel}` : t.qLabel}
            onCommit={(value) => onUpdateBand(band.id, { q: value }, true)}
            className={`h-6 w-[42px] px-1 rounded-[5px] bg-[var(--input)] border border-[var(--border)] font-mono tabular-nums text-right text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--subtle)] shrink-0 ${
              !meta.hasQ ? "opacity-40 pointer-events-none" : ""
            }`}
          />
        </>
      ) : (
        <span className="text-[11px] text-[var(--subtle)] px-1 truncate">
          {t.noBandSelected}
        </span>
      )}

      {/* Right: +, Trash, EQ|FR toggle, Scale (EQ mode only) */}
      <div className="ml-auto flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onAddBand}
          disabled={bands.length >= 32}
          title={t.addBandTooltip}
          className="h-6 w-6 shrink-0 rounded-[5px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-default"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        {band && (
          <button
            type="button"
            onClick={() => onDeleteBand(band.id)}
            title={t.deleteBandTooltip}
            className="h-6 w-6 shrink-0 rounded-[5px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--muted)] hover:text-[var(--red)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        )}

        {/* EQ | FR Graph Mode Toggle */}
        <div
          className="h-6 rounded-[5px] border border-[var(--border)] bg-[var(--input)] flex items-center overflow-hidden shrink-0"
          role="group"
          title={t.viewModeTooltip}
        >
          {(["eq", "fr"] as const).map((mode, idx) => {
            const active = viewMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeViewMode(mode)}
                className={`h-full px-1.5 font-mono text-[10.5px] font-semibold transition-colors cursor-pointer ${
                  idx > 0 ? "border-l border-[var(--line)]" : ""
                } ${
                  active
                    ? "bg-[var(--primary)] text-[var(--primary-text)]"
                    : "text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                }`}
              >
                {mode === "eq" ? t.viewModeEq : t.viewModeFr}
              </button>
            );
          })}
        </div>

        {/* Node-to-curve stem toggle (EQ mode only) */}
        {viewMode === "eq" && (
          <button
            type="button"
            onClick={onToggleNodeStems}
            title={t.nodeStemsTooltip}
            className={`h-6 w-6 shrink-0 rounded-[5px] border flex items-center justify-center transition-colors cursor-pointer ${
              showNodeStems
                ? "bg-[var(--primary)] border-[var(--primary)] text-[var(--primary-text)]"
                : "bg-[var(--surface)] border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
            }`}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4">
              <circle cx="6" cy="3" r="1.8" />
              <line x1="6" y1="5" x2="6" y2="9.5" strokeDasharray="1.5 1.5" />
              <circle cx="6" cy="10" r="1.1" fill="currentColor" stroke="none" />
            </svg>
          </button>
        )}

        {/* dB Scale (only shown in EQ mode; FR mode is fixed 30..85 dB) */}
        {viewMode === "eq" && (
          <select
            value={dbScale}
            onChange={(e) => onChangeDbScale(Number(e.target.value) as DbScale)}
            title={t.dbScaleTooltip}
            className="h-6 w-[52px] px-1 rounded-[5px] bg-[var(--input)] border border-[var(--border)] font-mono tabular-nums text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--subtle)] cursor-pointer shrink-0"
          >
            <option value={12}>±12</option>
            <option value={18}>±18</option>
            <option value={24}>±24</option>
          </select>
        )}
      </div>
    </div>
  );
};
