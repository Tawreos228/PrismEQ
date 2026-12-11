import { displayedBandQ } from "../dsp/biquad";
import { DraftNumberInput } from "./DraftNumberInput";
import { FrImportPreview } from "./FrImportPreview";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  FolderOpen,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { isAbsoluteTarget, TARGET_IDS, type FrPoint, type TargetId } from "../dsp/targets";
import type { Translations } from "../i18n";
import {
  CHANNEL_OPTIONS,
  FILTER_TYPE_MAP,
  FILTER_TYPES,
  type FilterBand,
  type FilterType,
} from "../types/eq";

type DrawerTab = "bands" | "target" | "preview" | "commands";

const FIT_BAND_COUNTS = [5, 7, 10] as const;
const MIN_DRAWER_HEIGHT = 180;
const DEFAULT_BANDS_HEIGHT = 232;
const GRAPH_SPACE = 190;
const BAND_SCROLL_STEP = 28;

interface BottomDrawerProps {
  bands: FilterBand[];
  sampleRate: number;
  selectedBandId: string | null;
  apoPreviewText: string;
  extraCommandsBefore: string[];
  extraCommandsAfter: string[];
  targetId: TargetId;
  useShelves: boolean;
  fitBandCount: number;
  fitMinFreq: number;
  fitMaxFreq: number;
  activeSlot: "A" | "B";
  headphoneFr: FrPoint[] | null;
  headphoneFrName: string | null;
  lastFitRmse: number | null;
  t: Translations;
  onChangeFitRange: (minFreq: number, maxFreq: number) => void;
  onSelectBand: (id: string) => void;
  onUpdateBand: (id: string, patch: Partial<FilterBand>, commit?: boolean) => void;
  onDeleteBand: (id: string) => void;
  onAddBand: () => void;
  onFlattenAll: () => void;
  onUpdateExtraCommands: (before: string[], after: string[]) => void;
  onChangeTargetId: (id: TargetId) => void;
  onChangeUseShelves: (use: boolean) => void;
  onChangeFitBandCount: (count: number) => void;
  onFitEq: (destination: "current" | "other") => void;
  onLoadFrFile: () => void;
  onOpenFrPasteModal: () => void;
  onClearHeadphoneFr: () => void;
}

export const BottomDrawer: React.FC<BottomDrawerProps> = ({
  bands,
  sampleRate,
  selectedBandId,
  apoPreviewText,
  extraCommandsBefore,
  extraCommandsAfter,
  targetId,
  useShelves,
  fitBandCount,
  fitMinFreq,
  fitMaxFreq,
  activeSlot,
  headphoneFr,
  headphoneFrName,
  lastFitRmse,
  t,
  onChangeFitRange,
  onSelectBand,
  onUpdateBand,
  onDeleteBand,
  onAddBand,
  onFlattenAll,
  onUpdateExtraCommands,
  onChangeTargetId,
  onChangeUseShelves,
  onChangeFitBandCount,
  onFitEq,
  onLoadFrFile,
  onOpenFrPasteModal,
  onClearHeadphoneFr,
}) => {
  const [collapsed, setCollapsed] = useState(true);
  const [activeTab, setActiveTab] = useState<DrawerTab>("bands");
  const [bandsHeight, setBandsHeight] = useState(DEFAULT_BANDS_HEIGHT);
  const drawer = useRef<HTMLElement>(null);
  const bandsScroll = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; top: number; height: number } | null>(null);
  const showBands = !collapsed && activeTab === "bands";

  const resizeBands = (height: number) => {
    const max = Math.max(MIN_DRAWER_HEIGHT, window.innerHeight - GRAPH_SPACE);
    setBandsHeight(Math.round(Math.min(max, Math.max(MIN_DRAWER_HEIGHT, height))));
  };

  useEffect(() => {
    const scroll = bandsScroll.current;
    if (!showBands || !scroll) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)
        || scroll.scrollHeight <= scroll.clientHeight) return;
      event.preventDefault();
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? event.deltaY * scroll.clientHeight
        : event.deltaY;
      scroll.scrollTop += Math.sign(pixels) * Math.min(Math.abs(pixels), BAND_SCROLL_STEP);
    };
    scroll.addEventListener("wheel", onWheel, { passive: false });
    return () => scroll.removeEventListener("wheel", onWheel);
  }, [showBands]);
  const [copied, setCopied] = useState(false);
  const [fitDestination, setFitDestination] = useState<"current" | "other">("current");
  const otherSlot = activeSlot === "A" ? "B" : "A";

  const apoSnippets = useMemo(
    () => [
      {
        label: t.snippetCrossfeed,
        target: "after" as const,
        cmd: "Copy: L=0.8*L+0.2*R R=0.8*R+0.2*L",
      },
      {
        label: t.snippetReverseStereo,
        target: "after" as const,
        cmd: "Copy: L=R R=L",
      },
      {
        label: t.snippetDelay50,
        target: "after" as const,
        cmd: "Delay: 50 ms",
      },
      {
        label: t.snippetPreMix,
        target: "before" as const,
        cmd: "Stage: pre-mix",
      },
      {
        label: t.snippetPostMix,
        target: "before" as const,
        cmd: "Stage: post-mix",
      },
    ],
    [t]
  );

  const handleCopyPreview = async () => {
    try {
      await navigator.clipboard.writeText(apoPreviewText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleInsertSnippet = (target: "before" | "after", cmd: string) => {
    if (target === "before") {
      onUpdateExtraCommands([...extraCommandsBefore, cmd], extraCommandsAfter);
    } else {
      onUpdateExtraCommands(extraCommandsBefore, [...extraCommandsAfter, cmd]);
    }
  };

  const hasFr = Boolean(headphoneFr && headphoneFr.length >= 2);
  const fitRequiresFr = isAbsoluteTarget(targetId) && !hasFr;
  const hasTargetActive = targetId !== "none" || hasFr;

  const tabs: Array<{ id: DrawerTab; label: string; count?: number; dot?: boolean }> = [
    { id: "bands", label: t.tabBands, count: bands.length },
    { id: "target", label: t.tabTarget, dot: hasTargetActive },
    { id: "preview", label: t.tabPreview },
    { id: "commands", label: t.tabCommands },
  ];

  const handleTabClick = (tabId: DrawerTab) => {
    if (!collapsed && activeTab === tabId) {
      setCollapsed(true);
    } else {
      setActiveTab(tabId);
      setCollapsed(false);
    }
  };

  return (
    <section
      ref={drawer}
      style={{
        height: collapsed ? 30 : showBands ? bandsHeight : MIN_DRAWER_HEIGHT,
        maxHeight: showBands ? `max(${MIN_DRAWER_HEIGHT}px, calc(100dvh - ${GRAPH_SPACE}px))` : undefined,
      }}
      className="shrink-0 bg-[var(--bg)] border-t border-[var(--line)] flex flex-col select-none"
    >
      {showBands && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t.resizeBands}
          title={t.resizeBands}
          tabIndex={0}
          className="h-2 shrink-0 flex items-center justify-center cursor-row-resize touch-none bg-[var(--surface)] hover:bg-[var(--surface-hover)] focus-visible:bg-[var(--surface-hover)]"
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary || !drawer.current) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { pointerId: event.pointerId, top: event.clientY, height: drawer.current.offsetHeight };
          }}
          onPointerMove={(event) => {
            const start = drag.current;
            if (start?.pointerId === event.pointerId) resizeBands(start.height + start.top - event.clientY);
          }}
          onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            const height = drawer.current?.offsetHeight ?? bandsHeight;
            resizeBands(height + (event.key === "ArrowUp" ? BAND_SCROLL_STEP : -BAND_SCROLL_STEP));
          }}
        >
          <span aria-hidden="true" className="w-9 h-0.5 rounded-full bg-[var(--subtle)]" />
        </div>
      )}
      <div className="shrink-0 h-[30px] px-2.5 flex items-center justify-between bg-[var(--surface)] border-b border-[var(--line)]">
        <div className="flex items-center gap-3 h-full">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id && !collapsed;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabClick(tab.id)}
                className={`h-full flex items-center gap-1.5 text-[11px] font-medium border-b-2 transition-colors cursor-pointer ${
                  isActive
                    ? "border-[var(--primary)] text-[var(--text)]"
                    : "border-transparent text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === "number" && (
                  <span className="text-[10px] font-mono tabular-nums px-1 rounded bg-[var(--surface-raised)] text-[var(--subtle)]">
                    {tab.count}
                  </span>
                )}
                {tab.dot && (
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: "var(--amber)" }}
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          title={collapsed ? t.expandDrawer : t.collapseDrawer}
          className="p-0.5 rounded hover:bg-[var(--surface-hover)] text-[var(--subtle)] hover:text-[var(--text)] transition-colors cursor-pointer"
        >
          {collapsed ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {!collapsed && (
        <div className="flex-1 min-h-0 overflow-hidden p-2">
          {/* TAB 1: Bands Table */}
          {activeTab === "bands" && (
            <div className="h-full flex flex-col gap-1.5">
              <div className="flex items-center justify-between shrink-0">
                <span className="text-[11px] text-[var(--subtle)] font-mono tabular-nums">
                  {t.activeBandsSummary(
                    bands.filter((b) => b.enabled).length,
                    bands.length
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onFlattenAll}
                    className="h-6 px-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[11px] text-[var(--muted)] hover:text-[var(--text)] flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t.flattenAll}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onAddBand}
                    disabled={bands.length >= 32}
                    className="h-6 px-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[11px] text-[var(--text)] flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{t.addBand}</span>
                  </button>
                </div>
              </div>

              <div
                ref={bandsScroll}
                role="region"
                aria-label={t.tabBands}
                tabIndex={0}
                className="flex-1 min-h-0 overflow-auto overscroll-contain scroll-pt-6 rounded-[6px] border border-[var(--border)] bg-[var(--surface)]"
              >
                <table className="w-full text-[11px] text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-[var(--surface-raised)] border-b border-[var(--line)] text-[10px] uppercase tracking-wider text-[var(--subtle)]">
                    <tr>
                      <th className="py-1 px-2 font-medium">{t.colIndex}</th>
                      <th className="py-1 px-2 font-medium">{t.colOn}</th>
                      <th className="py-1 px-2 font-medium">{t.colType}</th>
                      <th className="py-1 px-2 font-medium">{t.colChannel}</th>
                      <th className="py-1 px-2 font-medium">{t.colFreq}</th>
                      <th className="py-1 px-2 font-medium">{t.colGain}</th>
                      <th className="py-1 px-2 font-medium">{t.colQ}</th>
                      <th className="py-1 px-2 font-medium text-right">{t.colDel}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {bands.map((band, idx) => {
                      const isSel = band.id === selectedBandId;
                      const meta = FILTER_TYPE_MAP[band.filterType];
                      return (
                        <tr
                          key={band.id}
                          onClick={() => onSelectBand(band.id)}
                          className={`cursor-pointer transition-colors ${
                            isSel
                              ? "bg-[var(--surface-raised)]"
                              : "hover:bg-[var(--surface-hover)]"
                          }`}
                        >
                          <td className="py-1 px-2 font-mono tabular-nums text-[var(--muted)]">
                            <span
                              className={
                                isSel ? "text-[var(--text)] font-semibold" : undefined
                              }
                            >
                              {idx + 1}
                            </span>
                          </td>
                          <td className="py-1 px-2">
                            <input
                              type="checkbox"
                              checked={band.enabled}
                              onChange={(e) =>
                                onUpdateBand(
                                  band.id,
                                  { enabled: e.target.checked },
                                  true
                                )
                              }
                              style={{ accentColor: "var(--primary)" }}
                              className="cursor-pointer"
                            />
                          </td>
                          <td className="py-1 px-2">
                            <select
                              value={band.filterType}
                              onChange={(e) =>
                                onUpdateBand(
                                  band.id,
                                  { filterType: e.target.value as FilterType },
                                  true
                                )
                              }
                              className="bg-[var(--input)] border border-[var(--border)] rounded-[4px] px-1 py-0.5 text-[11px] font-mono text-[var(--text)] focus:outline-none focus:border-[var(--subtle)]"
                            >
                              {FILTER_TYPES.map((ft) => (
                                <option key={ft.type} value={ft.type}>
                                  {ft.type} — {t.filters[ft.type].short}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-1 px-2">
                            <select
                              value={band.channel || "all"}
                              onChange={(e) =>
                                onUpdateBand(band.id, { channel: e.target.value }, true)
                              }
                              className="bg-[var(--input)] border border-[var(--border)] rounded-[4px] px-1 py-0.5 text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--subtle)]"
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
                          </td>
                          <td className="py-1 px-2">
                            <DraftNumberInput
                                                            min={20}
                              max={20000}
                              step={1}
                              value={band.freq}
                              onCommit={(value) => onUpdateBand(band.id, { freq: value }, true)}
                              className="w-16 bg-[var(--input)] border border-[var(--border)] rounded-[4px] px-1.5 py-0.5 font-mono tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--subtle)]"
                            />
                          </td>
                          <td className="py-1 px-2">
                            <DraftNumberInput
                                                            min={-24}
                              max={24}
                              step={0.1}
                              disabled={!meta?.hasGain}
                              value={band.gain}
                              onCommit={(value) => onUpdateBand(band.id, { gain: value }, true)}
                              className="w-14 bg-[var(--input)] border border-[var(--border)] rounded-[4px] px-1.5 py-0.5 font-mono tabular-nums text-[var(--text)] disabled:opacity-35 focus:outline-none focus:border-[var(--subtle)]"
                            />
                          </td>
                          <td className="py-1 px-2">
                            <DraftNumberInput
                                                            min={0.1}
                              max={20}
                              step={0.05}
                              disabled={!meta?.hasQ}
                              value={displayedBandQ(band, sampleRate)}
                              title={band.bandwidthOct ? `BW ${band.bandwidthOct} oct · ${t.qLabel}` : t.qLabel}
                              onCommit={(value) => onUpdateBand(band.id, { q: value }, true)}
                              className="w-14 bg-[var(--input)] border border-[var(--border)] rounded-[4px] px-1.5 py-0.5 font-mono tabular-nums text-[var(--text)] disabled:opacity-35 focus:outline-none focus:border-[var(--subtle)]"
                            />
                          </td>
                          <td className="py-1 px-2 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteBand(band.id);
                              }}
                              title={t.deleteBand}
                              className="p-0.5 rounded text-[var(--subtle)] hover:text-[var(--red)] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: Target Curve & Auto-Fit */}
          {activeTab === "target" && (
            <div className="h-full grid grid-cols-2 gap-3 text-xs">
              {/* Left Column: Target selector, Shelves toggle, Band count, Fit EQ */}
              <div className="h-full flex flex-col justify-between rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-[var(--subtle)] shrink-0">
                    {t.targetCurveLabel}
                  </label>
                  <select
                    value={targetId}
                    onChange={(e) => onChangeTargetId(e.target.value as TargetId)}
                    className="flex-1 min-w-0 h-6 px-1.5 rounded-[6px] bg-[var(--input)] border border-[var(--border)] text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--subtle)] cursor-pointer"
                  >
                    {TARGET_IDS.map((id) => (
                      <option key={id} value={id}>
                        {t.targets[id]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useShelves}
                      onChange={(e) => onChangeUseShelves(e.target.checked)}
                      style={{ accentColor: "var(--primary)" }}
                      className="cursor-pointer"
                    />
                    <span>{t.useShelvesLabel}</span>
                  </label>

                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[10px] text-[var(--subtle)]">
                      {t.bandCountLabel}
                    </span>
                    <div className="h-6 rounded-[6px] border border-[var(--border)] bg-[var(--input)] flex items-center overflow-hidden">
                      {FIT_BAND_COUNTS.map((cnt, idx) => {
                        const isSel = fitBandCount === cnt;
                        return (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => onChangeFitBandCount(cnt)}
                            className={`h-full px-1.5 font-mono tabular-nums text-[10px] font-medium transition-colors cursor-pointer ${
                              idx > 0 ? "border-l border-[var(--line)]" : ""
                            } ${
                              isSel
                                ? "bg-[var(--primary)] text-[var(--primary-text)]"
                                : "text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                            }`}
                          >
                            {cnt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div role="group" aria-label={t.fitRangeLabel} className="flex items-center gap-1 shrink-0 text-[10px] text-[var(--subtle)]">
                    <DraftNumberInput
                      min={20}
                      max={2000}
                      step={10}
                      value={fitMinFreq}
                      onCommit={(value) => onChangeFitRange(value, fitMaxFreq)}
                      title={t.fitRangeLabel}
                      className="w-11 h-6 px-1 rounded-[4px] bg-[var(--input)] border border-[var(--border)] font-mono tabular-nums text-[10px] text-[var(--text)] text-right focus:outline-none focus:border-[var(--subtle)]"
                    />
                    <span>–</span>
                    <DraftNumberInput
                      min={1000}
                      max={20000}
                      step={500}
                      value={fitMaxFreq}
                      onCommit={(value) => onChangeFitRange(fitMinFreq, value)}
                      title={t.fitRangeLabel}
                      className="w-14 h-6 px-1 rounded-[4px] bg-[var(--input)] border border-[var(--border)] font-mono tabular-nums text-[10px] text-[var(--text)] text-right focus:outline-none focus:border-[var(--subtle)]"
                    />
                    <span>{t.hzUnit}</span>
                  </div>
                  {fitRequiresFr ? (
                    <span title={t.fitRequiresFr} className="text-[10px] text-[var(--amber)] truncate">
                      {t.fitRequiresFr}
                    </span>
                  ) : lastFitRmse !== null ? (
                    <span className="text-[11px] font-mono tabular-nums text-[var(--muted)] truncate">
                      {t.fitRmseLabel(lastFitRmse)}
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-2">
                  <select
                    aria-label={t.fitDestination}
                    value={fitDestination}
                    onChange={(e) => setFitDestination(e.target.value === "other" ? "other" : "current")}
                    className="h-7 flex-1 min-w-0 px-1.5 rounded-[6px] bg-[var(--input)] border border-[var(--border)] text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--subtle)] cursor-pointer"
                  >
                    <option value="current">{t.fitDestinationCurrent(activeSlot)}</option>
                    <option value="other">{t.fitDestinationOther(otherSlot)}</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => onFitEq(fitDestination)}
                    disabled={!hasTargetActive || fitRequiresFr}
                    title={fitRequiresFr ? t.fitRequiresFr : undefined}
                    className="h-7 px-3 rounded-[6px] bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[11px] font-medium text-[var(--primary-text)] transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-default shrink-0"
                  >
                    {t.fitEqBtn}
                  </button>
                </div>
              </div>

              {/* Right Column: Optional Headphone FR Measurement */}
              <div className="h-full flex flex-col justify-between rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="text-[11px] font-medium text-[var(--text)] truncate">
                    {t.headphoneFrLabel}
                  </span>
                </div>

                {headphoneFr && hasFr ? (
                  <div className="min-w-0">
                    {headphoneFrName && (
                      <p title={headphoneFrName} className="text-[11px] text-[var(--text)] truncate">
                        {headphoneFrName}
                      </p>
                    )}
                    <FrImportPreview points={headphoneFr} t={t} />
                  </div>
                ) : (
                  <p className="text-[11px] text-[var(--subtle)] leading-snug">
                    {t.noFrLoadedHint}
                  </p>
                )}

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={onLoadFrFile}
                    className="h-7 px-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] text-[11px] text-[var(--text)] flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <FolderOpen className="w-3 h-3 text-[var(--muted)] shrink-0" />
                    <span>{t.loadFrFileBtn}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenFrPasteModal}
                    className="h-7 px-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] text-[11px] text-[var(--text)] flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <ClipboardPaste className="w-3 h-3 text-[var(--muted)] shrink-0" />
                    <span>{t.pasteFrBtn}</span>
                  </button>

                  {hasFr && (
                    <button
                      type="button"
                      onClick={onClearHeadphoneFr}
                      aria-label={t.clearFrBtn}
                      className="h-7 px-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[11px] text-[var(--muted)] hover:text-[var(--red)] flex items-center gap-1 transition-colors cursor-pointer"
                      title={t.clearFrBtn}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Live APO Preview */}
          {activeTab === "preview" && (
            <div className="h-full flex flex-col gap-1.5">
              <div className="flex items-center justify-between shrink-0">
                <span className="text-[11px] text-[var(--subtle)]">
                  {t.previewSubtitle}
                </span>
                <button
                  type="button"
                  onClick={handleCopyPreview}
                  className="h-6 px-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[11px] text-[var(--text)] flex items-center gap-1 transition-colors cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3 h-3 text-[var(--green)]" />
                      <span>{t.copiedBtn}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 text-[var(--muted)]" />
                      <span>{t.copyBtn}</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="flex-1 min-h-0 overflow-auto rounded-[6px] bg-[var(--surface)] border border-[var(--border)] p-2 text-[11px] font-mono tabular-nums text-[var(--text)] leading-relaxed select-text">
                {apoPreviewText || t.generatingPreview}
              </pre>
            </div>
          )}

          {/* TAB 3: Raw APO Commands */}
          {activeTab === "commands" && (
            <div className="h-full flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-1 shrink-0">
                <span className="text-[11px] text-[var(--subtle)] mr-1">
                  {t.snippetsLabel}
                </span>
                {apoSnippets.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => handleInsertSnippet(s.target, s.cmd)}
                    className="px-1.5 py-0.5 rounded-[4px] bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface-hover)] text-[10px] text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
                  >
                    + {s.label}
                  </button>
                ))}
              </div>
              <div className="flex-1 min-h-0 grid grid-cols-2 gap-2">
                <div className="flex flex-col min-h-0">
                  <label className="text-[10px] text-[var(--subtle)] mb-0.5">
                    {t.preEqCommandsLabel}
                  </label>
                  <textarea
                    value={extraCommandsBefore.join("\n")}
                    onChange={(e) =>
                      onUpdateExtraCommands(
                        e.target.value ? e.target.value.split("\n") : [],
                        extraCommandsAfter
                      )
                    }
                    placeholder={t.preEqPlaceholder}
                    className="flex-1 resize-none rounded-[6px] bg-[var(--input)] border border-[var(--border)] p-1.5 text-[11px] font-mono text-[var(--text)] placeholder:text-[var(--subtle)] focus:outline-none focus:border-[var(--subtle)]"
                  />
                </div>
                <div className="flex flex-col min-h-0">
                  <label className="text-[10px] text-[var(--subtle)] mb-0.5">
                    {t.postEqCommandsLabel}
                  </label>
                  <textarea
                    value={extraCommandsAfter.join("\n")}
                    onChange={(e) =>
                      onUpdateExtraCommands(
                        extraCommandsBefore,
                        e.target.value ? e.target.value.split("\n") : []
                      )
                    }
                    placeholder={t.postEqPlaceholder}
                    className="flex-1 resize-none rounded-[6px] bg-[var(--input)] border border-[var(--border)] p-1.5 text-[11px] font-mono text-[var(--text)] placeholder:text-[var(--subtle)] focus:outline-none focus:border-[var(--subtle)]"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
