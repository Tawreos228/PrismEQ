import React, { useMemo, useState } from "react";
import {
  ClipboardPaste,
  Download,
  FolderOpen,
  Save,
  SaveAll,
  Search,
  Trash2,
} from "lucide-react";
import type { Translations } from "../i18n";
import type { PresetSummary } from "../types/eq";

interface PresetsSidebarProps {
  presets: PresetSummary[];
  currentPresetPath?: string | null;
  isDirty: boolean;
  t: Translations;
  onLoadPreset: (summary: PresetSummary) => void;
  onDeletePreset: (summary: PresetSummary) => void;
  onQuickSave: () => void;
  onOpenSaveAs: () => void;
  onImportFile: () => void;
  onOpenPasteModal: () => void;
  onExportTxt: () => void;
}

export const PresetsSidebar: React.FC<PresetsSidebarProps> = ({
  presets,
  currentPresetPath,
  isDirty,
  t,
  onLoadPreset,
  onDeletePreset,
  onQuickSave,
  onOpenSaveAs,
  onImportFile,
  onOpenPasteModal,
  onExportTxt,
}) => {
  const [search, setSearch] = useState("");

  const filteredPresets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return presets;
    return presets.filter((p) => p.name.toLowerCase().includes(q));
  }, [presets, search]);

  const nameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const preset of presets) {
      counts.set(preset.name, (counts.get(preset.name) ?? 0) + 1);
    }
    return counts;
  }, [presets]);

  return (
    <aside className="w-[196px] shrink-0 h-full bg-[var(--sidebar)] border-r border-[var(--line)] flex flex-col select-none">
      {/* Search */}
      <div className="shrink-0 p-2 border-b border-[var(--line)]">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--subtle)] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.searchPresetsPlaceholder}
            className="w-full h-7 pl-7 pr-2 rounded-[6px] bg-[var(--input)] border border-[var(--border)] text-xs text-[var(--text)] placeholder:text-[var(--subtle)] focus:outline-none focus:border-[var(--subtle)]"
          />
        </div>
      </div>

      {/* Scrollable Preset List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5">
        {filteredPresets.length === 0 ? (
          <div className="px-2 py-6 text-center text-[11px] text-[var(--subtle)]">
            {t.noMatchingPresets}
          </div>
        ) : (
          filteredPresets.map((p) => {
            const isActive = currentPresetPath === p.path;
            const source = p.sourceFormat === "prism" ? "Prism" : p.sourceFormat === "peace" ? "Peace" : "APO";
            const showSource = (nameCounts.get(p.name) ?? 0) > 1;

            return (
              <div
                key={p.path}
                role="button"
                tabIndex={0}
                title={`${p.name} · ${p.path}`}
                onClick={() => onLoadPreset(p)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onLoadPreset(p);
                  }
                }}
                className={`group h-[30px] px-2 rounded-[6px] flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                  isActive
                    ? "bg-[var(--surface-raised)] font-semibold text-[var(--text)]"
                    : "text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs truncate">{p.name}</span>
                  {showSource && <span className="shrink-0 text-[9px] text-[var(--subtle)]">{source}</span>}
                  {isActive && isDirty && (
                    <span
                      className="w-[5px] h-[5px] rounded-full bg-[var(--amber)] shrink-0"
                      title={t.unsavedChanges}
                    />
                  )}
                </div>

                {p.sourceFormat === "prism" && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeletePreset(p);
                    }}
                    title={t.deletePresetTooltip}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded text-[var(--subtle)] hover:text-[var(--red)] transition-opacity cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Compact Actions */}
      <div className="shrink-0 p-1.5 border-t border-[var(--line)] flex flex-col gap-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onQuickSave}
            title={t.saveTooltip}
            className="flex-1 h-7 px-2 rounded-[6px] bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface-hover)] text-[var(--text)] text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Save className="w-3 h-3 text-[var(--muted)] shrink-0" />
            <span className="truncate">{t.save}</span>
          </button>
          <button
            type="button"
            onClick={onOpenSaveAs}
            title={t.saveAsTooltip}
            className="h-7 w-7 shrink-0 rounded-[6px] bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface-hover)] text-[var(--muted)] hover:text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <SaveAll className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onExportTxt}
            title={t.exportTooltip}
            className="h-7 w-7 shrink-0 rounded-[6px] bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface-hover)] text-[var(--muted)] hover:text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Download className="w-3 h-3" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onImportFile}
            title={t.importTooltip}
            className="flex-1 h-7 px-1.5 rounded-[6px] bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface-hover)] text-[var(--muted)] hover:text-[var(--text)] text-[11px] flex items-center justify-center gap-1 transition-colors cursor-pointer min-w-0"
          >
            <FolderOpen className="w-3 h-3 shrink-0" />
            <span className="truncate">{t.importBtn}</span>
          </button>
          <button
            type="button"
            onClick={onOpenPasteModal}
            title={t.pasteTooltip}
            className="flex-1 h-7 px-1.5 rounded-[6px] bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface-hover)] text-[var(--muted)] hover:text-[var(--text)] text-[11px] flex items-center justify-center gap-1 transition-colors cursor-pointer min-w-0"
          >
            <ClipboardPaste className="w-3 h-3 shrink-0" />
            <span className="truncate">{t.pasteBtn}</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
