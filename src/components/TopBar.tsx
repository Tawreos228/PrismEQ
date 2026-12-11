import { DraftNumberInput } from "./DraftNumberInput";
import React from "react";
import {
  ArrowDownToLine,
  Moon,
  PanelLeft,
  Power,
  Redo2,
  Sun,
  Undo2,
} from "lucide-react";
import type { Lang, Theme, Translations } from "../i18n";
import type { ApoMode, ApoStatus, AudioDevice } from "../types/eq";

interface TopBarProps {
  sidebarOpen: boolean;
  enabled: boolean;
  preamp: number;
  autoClip: boolean;
  effectivePeakDb: number;
  device: string;
  devices: AudioDevice[];
  apoStatus: ApoStatus | null;
  endpointStatus: "registered" | "disabled" | "unregistered" | "unmatched" | "unknown";
  activeSlot: "A" | "B";
  canUndo: boolean;
  canRedo: boolean;
  modeSwitching: boolean;
  updateVersion?: string;
  theme: Theme;
  lang: Lang;
  t: Translations;
  onToggleSidebar: () => void;
  onToggleBypass: () => void;
  onChangeDevice: (deviceId: string) => void;
  onChangePreamp: (preamp: number, commit?: boolean) => void;
  onBeginPreampDrag: () => void;
  onEndPreampDrag: () => void;
  onToggleAutoClip: () => void;
  onSwitchSlot: (slot: "A" | "B") => void;
  onCopyAtoB: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSwitchApoMode: (mode: ApoMode) => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onOpenUpdates: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  sidebarOpen,
  enabled,
  preamp,
  autoClip,
  effectivePeakDb,
  device,
  devices,
  apoStatus,
  endpointStatus,
  activeSlot,
  canUndo,
  canRedo,
  modeSwitching,
  updateVersion,
  theme,
  lang,
  t,
  onToggleSidebar,
  onToggleBypass,
  onChangeDevice,
  onChangePreamp,
  onBeginPreampDrag,
  onEndPreampDrag,
  onToggleAutoClip,
  onSwitchSlot,
  onCopyAtoB,
  onUndo,
  onRedo,
  onSwitchApoMode,
  onToggleTheme,
  onToggleLang,
  onOpenUpdates,
}) => {
  const preampDrag = React.useRef(false);

  const endPreampDrag = () => {
    if (!preampDrag.current) return;
    preampDrag.current = false;
    onEndPreampDrag();
  };

  const selectedDevice = devices.find((item) => item.id.toLowerCase() === device.toLowerCase())?.id ?? device;
  const routeConflict = apoStatus?.prismRouting === "ambiguous" ||
    apoStatus?.peaceRouting === "ambiguous" || Boolean(apoStatus?.prismActive && apoStatus?.peaceActive);
  const route = routeConflict ? "conflict" : apoStatus?.prismActive ? "prism" : apoStatus?.peaceActive ? "peace" : "off";
  const isClipping = enabled && effectivePeakDb > 0.05;
  const peakText = isClipping
    ? `+${effectivePeakDb.toFixed(1)}`
    : effectivePeakDb <= -0.05
      ? effectivePeakDb.toFixed(1)
      : "0.0";

  const iconBtn =
    "h-7 w-7 shrink-0 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--muted)] hover:text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-default";

  const smallIconBtn =
    "h-6 w-6 shrink-0 rounded-[5px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--muted)] hover:text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-default";

  return (
    <header className="min-h-10 shrink-0 bg-[var(--surface)] border-b border-[var(--line)] px-1.5 py-1 flex flex-wrap items-center justify-between gap-1 text-xs select-none">
      {/* Left: Sidebar Toggle, Power, Device, Preamp */}
      <div className="flex items-center gap-1 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          title={t.toggleSidebarTooltip}
          className={`h-7 w-7 shrink-0 rounded-[6px] border flex items-center justify-center transition-colors cursor-pointer ${
            sidebarOpen
              ? "bg-[var(--surface-raised)] border-[var(--border)] text-[var(--text)]"
              : "bg-[var(--surface)] border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          }`}
        >
          <PanelLeft className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleBypass}
          title={t.powerTooltip}
          className={`h-7 px-1.5 shrink-0 rounded-[6px] border text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
            enabled
              ? "bg-[var(--primary)] border-[var(--primary)] text-[var(--primary-text)] hover:bg-[var(--primary-hover)]"
              : "bg-[var(--surface)] border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
          }`}
        >
          <Power className="w-3 h-3 shrink-0" />
          <span>{enabled ? t.powerOn : t.powerOff}</span>
        </button>

        <select
          value={selectedDevice || "all"}
          onChange={(e) => onChangeDevice(e.target.value)}
          title={t.deviceLabel}
          className="h-7 px-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--input)] text-[var(--text)] text-[11px] w-[110px] min-w-0 truncate focus:outline-none focus:border-[var(--subtle)]"
        >
          {!devices.some((item) => item.id === "all") && <option value="all">{t.allDevices}</option>}
          {selectedDevice && selectedDevice !== "all" && !devices.some((item) => item.id === selectedDevice) && (
            <option value={selectedDevice}>{selectedDevice}</option>
          )}
          {devices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.id === "all" ? t.allDevices : (d.apoInstalled && !d.enhancementsDisabled ? "[APO] " : "") + d.name}
            </option>
          ))}
        </select>

        <div className="h-4 w-px bg-[var(--line)] shrink-0" />

        {/* Preamp */}
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="range"
            min={-24}
            max={12}
            step={0.1}
            value={preamp}
            title={t.preampLabel}
            onChange={(e) => onChangePreamp(e.currentTarget.valueAsNumber, !preampDrag.current)}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              preampDrag.current = true;
              onBeginPreampDrag();
            }}
            onPointerUp={endPreampDrag}
            onPointerCancel={endPreampDrag}
            onLostPointerCapture={endPreampDrag}
            className="w-12 cursor-pointer"
          />

          <DraftNumberInput
                        min={-24}
            max={12}
            step={0.1}
            value={preamp}
            title={`${t.preampLabel} (${t.dbUnit})`}
            onCommit={onChangePreamp}
            className="h-7 w-[46px] px-1 rounded-[6px] border border-[var(--border)] bg-[var(--input)] font-mono tabular-nums text-right text-[11px] text-[var(--text)] focus:outline-none focus:border-[var(--subtle)]"
          />

          <button
            type="button"
            onClick={onToggleAutoClip}
            title={t.autoClipTooltip}
            className={`h-7 px-1.5 shrink-0 rounded-[6px] border text-[11px] font-medium transition-colors cursor-pointer ${
              autoClip
                ? "bg-[var(--primary)] border-[var(--primary)] text-[var(--primary-text)] hover:bg-[var(--primary-hover)]"
                : "bg-[var(--surface)] border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
            }`}
          >
            {t.autoClip}
          </button>

          <span
            className={`shrink-0 font-mono tabular-nums text-[11px] whitespace-nowrap ${
              isClipping ? "text-[var(--red)] font-medium" : "text-[var(--subtle)]"
            }`}
          >
            {peakText} {t.dbUnit}
          </span>
        </div>
      </div>

      {/* Right: Compact A/B, Undo/Redo, APO Badge, RU/EN, Theme */}
      <div className="flex items-center gap-1 shrink-0">
        {/* Single compact A/B toggle (click toggles A↔B, right-click copies A→B / B→A) */}
        <button
          type="button"
          onClick={() => onSwitchSlot(activeSlot === "A" ? "B" : "A")}
          onContextMenu={(e) => {
            e.preventDefault();
            onCopyAtoB();
          }}
          title={t.abToggleTooltip}
          className="h-7 px-1.5 shrink-0 rounded-[6px] border border-[var(--border)] bg-[var(--input)] hover:bg-[var(--surface-hover)] font-mono text-[11px] font-semibold flex items-center gap-0.5 transition-colors cursor-pointer"
        >
          <span
            className={
              activeSlot === "A" ? "text-[var(--text)]" : "text-[var(--subtle)]"
            }
          >
            A
          </span>
          <span className="text-[var(--border)]">/</span>
          <span
            className={
              activeSlot === "B" ? "text-[var(--text)]" : "text-[var(--subtle)]"
            }
          >
            B
          </span>
        </button>

        {/* Undo / Redo */}
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title={t.undoTooltip}
          className={smallIconBtn}
        >
          <Undo2 className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          title={t.redoTooltip}
          className={smallIconBtn}
        >
          <Redo2 className="w-3 h-3" />
        </button>

        {apoStatus?.installed ? (
          <div className="flex items-center gap-1">
            <span
              aria-label={t.apoEndpointStatus[endpointStatus]}
              title={t.apoEndpointStatus[endpointStatus]}
              className={`text-[10px] whitespace-nowrap ${endpointStatus === "registered" ? "text-[var(--green)]" : "text-[var(--amber)]"}`}
            >
              {endpointStatus === "registered" ? "APO ✓" : endpointStatus === "unknown" ? "APO ?" : "APO —"}
            </span>
            {apoStatus.peaceInstalled ? <select
              aria-label={t.apoRouteLabel}
              title={t.apoRouteLabel}
              value={route}
              disabled={modeSwitching || !apoStatus.writable}
              onChange={(event) => {
                const mode = event.currentTarget.value;
                if (mode === "prism" || mode === "peace" || mode === "off") onSwitchApoMode(mode);
              }}
              className="h-7 px-1 rounded-[6px] border border-[var(--border)] bg-[var(--input)] text-[11px] text-[var(--text)] disabled:opacity-50 cursor-pointer"
            >
              {routeConflict && <option value="conflict" disabled>{t.apoRouteConflict}</option>}
              <option value="prism">Prism</option>
              <option value="peace">Peace</option>
              <option value="off">{t.apoRouteOff}</option>
            </select> : route !== "prism" && (
              <button
                type="button"
                disabled={modeSwitching || !apoStatus.writable}
                onClick={() => onSwitchApoMode("prism")}
                className="h-7 px-2 rounded-[6px] border border-[var(--border)] bg-[var(--input)] text-[11px] text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:opacity-50 cursor-pointer"
              >
                {t.connectPrism}
              </button>
            )}
          </div>
        ) : (
          <span className="text-[11px] whitespace-nowrap text-[var(--subtle)]">
            {apoStatus ? t.apoNotFound : t.apoStatusUnknown}
          </span>
        )}

        <button
          type="button"
          aria-label={t.updater.title}
          aria-haspopup="dialog"
          title={updateVersion ? t.updater.available(updateVersion) : t.updater.title}
          onClick={onOpenUpdates}
          className={`${iconBtn} relative focus-visible:outline focus-visible:outline-[var(--primary)]`}
        >
          <ArrowDownToLine aria-hidden="true" className="w-3.5 h-3.5" />
          {updateVersion && (
            <span aria-hidden="true" className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-[var(--primary)] border border-[var(--surface)]" />
          )}
        </button>
        <span className="sr-only" role="status">{updateVersion ? t.updater.available(updateVersion) : ""}</span>

        {/* RU / EN */}
        <button
          type="button"
          onClick={onToggleLang}
          title={t.switchLangTooltip}
          className="h-7 w-7 shrink-0 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--muted)] hover:text-[var(--text)] font-mono text-[11px] font-semibold flex items-center justify-center transition-colors cursor-pointer"
        >
          {lang.toUpperCase()}
        </button>

        {/* Theme */}
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === "dark" ? t.switchThemeToLight : t.switchThemeToDark}
          className={iconBtn}
        >
          {theme === "dark" ? (
            <Sun className="w-3.5 h-3.5" />
          ) : (
            <Moon className="w-3.5 h-3.5" />
          )}
        </button>
      </div>
    </header>
  );
};
