import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  activatePrism,
  applyPresetLive,
  confirmAction,
  deletePreset,
  exportApoTxt,
  getApoStatus,
  importEqText,
  isTauriRuntime,
  listAudioDevices,
  listPresets,
  listenTrayBypass,
  listenWindowClose,
  loadCurrentActiveEq,
  loadPreset,
  pickExportFile,
  pickFrFile,
  pickImportFile,
  readTextFile,
  previewApoConfig,
  savePreset,
  setApoMode,
} from "./api/tauri";
import { BandInspector } from "./components/BandInspector";
import { BottomDrawer } from "./components/BottomDrawer";
import { EqCanvas, type ViewMode } from "./components/EqCanvas";
import { FrImportPreview } from "./components/FrImportPreview";
import { PresetsSidebar } from "./components/PresetsSidebar";
import { TopBar } from "./components/TopBar";
import { UpdateDialog } from "./components/UpdateDialog";
import { computeAutoPreamp, computeEffectivePeakDb, DEFAULT_FS, type EqOutputFormat } from "./dsp/biquad";
import {
  fitEqToTarget,
  getTargetDb,
  getTargetSplDb,
  interpolateFr,
  isAbsoluteTarget,
  parseFrTextDetailed,
  type FrPoint,
  type TargetId,
} from "./dsp/targets";
import { useAppUpdater } from "./hooks/useAppUpdater";
import {
  loadSavedLang,
  loadSavedTheme,
  saveLang,
  saveTheme,
  TRANSLATIONS,
  type Lang,
  type Theme,
} from "./i18n";
import {
  clonePreset,
  createDefaultPreset,
  generateId,
  type ApoMode,
  type ApoStatus,
  type AudioDevice,
  type DbScale,
  type EqPreset,
  type FilterBand,
  type FilterType,
  type PresetSummary,
} from "./types/eq";

const MAX_HISTORY = 50;
const SESSION_KEY = "prismeq_editor_session_v1";
type Slot = "A" | "B";
type FitDestination = "current" | "other";

function matchingAudioOutputs(devices: AudioDevice[], selector: string): AudioDevice[] {
  const patterns = (selector.trim() || "all").toLowerCase().split(";")
    .map((pattern) => pattern.trim().split(/\s+/)).filter((words) => words[0]);
  return devices.filter((device) => {
    if (device.id === "all") return false;
    const name = `${device.name} ${device.connectionName}`.toLowerCase();
    const id = device.id.toLowerCase();
    return patterns.some((words) => words.length === 1 && words[0] === "all" ||
      words.every((word) => word.includes("{") ? `${name} ${id}`.includes(word) : name.includes(word)));
  });
}

function hasActiveApo(device: AudioDevice): boolean {
  return device.apoInstalled && !device.enhancementsDisabled;
}

const assumedOutputFormat: EqOutputFormat = { sampleRate: DEFAULT_FS, channelLayout: null };

interface EditSnapshot {
  preset: EqPreset;
  dirty: boolean;
}

interface SlotState extends EditSnapshot {
  undo: EditSnapshot[];
  redo: EditSnapshot[];
}

interface EditorState {
  activeSlot: Slot;
  slots: Record<Slot, SlotState>;
}

interface EditorSession {
  editor: EditorState;
  pendingApply: boolean;
  sidebarOpen: boolean;
  selectedBandId: string | null;
  dbScale: DbScale;
  viewMode: ViewMode;
  autoClip: boolean;
  targetId: TargetId;
  useShelves: boolean;
  fitBandCount: number;
  fitMinFreq: number;
  fitMaxFreq: number;
  headphoneFr: FrPoint[] | null;
  headphoneFrName: string | null;
  lastFitRmse: number | null;
}

function readEditorSession(): EditorSession | null {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null") as EditorSession | null;
    if (saved?.editor.slots.A.preset && saved.editor.slots.B.preset) return saved;
  } catch {
    // Older or unreadable editor caches can fall back to the backend session.
  }
  return null;
}

function initialEditor(): EditorState {
  const slot = (): SlotState => ({ preset: createDefaultPreset(), dirty: false, undo: [], redo: [] });
  return { activeSlot: "A", slots: { A: slot(), B: slot() } };
}

function withSlot(editor: EditorState, slot: Slot, value: SlotState): EditorState {
  return { ...editor, slots: { ...editor.slots, [slot]: value } };
}

function audioSettingsMatch(left: EqPreset, right: EqPreset): boolean {
  const settings = (preset: EqPreset) => [
    preset.device, preset.channel, preset.preamp, preset.bands,
    preset.extraCommandsBefore, preset.extraCommandsAfter,
  ];
  return JSON.stringify(settings(left)) === JSON.stringify(settings(right));
}

function pushHistory(history: EditSnapshot[], snapshot: EditSnapshot): EditSnapshot[] {
  return [...history.slice(-(MAX_HISTORY - 1)), { preset: snapshot.preset, dirty: snapshot.dirty }];
}


interface ToastState {
  message: string;
  tone: "info" | "success" | "error";
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(() => loadSavedTheme());
  const [lang, setLang] = useState<Lang>(() => loadSavedLang());
  const t = TRANSLATIONS[lang];

  // Apply theme & language attributes synchronously before paint so canvas reads updated CSS vars
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
    saveLang(lang);
  }, [lang]);

  const [savedSession] = useState(readEditorSession);
  const [sidebarOpen, setSidebarOpen] = useState(savedSession?.sidebarOpen ?? true);
  const [editor, setEditor] = useState(() => savedSession?.editor ?? initialEditor());
  const editorRef = useRef(editor);
  const { activeSlot, slots } = editor;
  const { preset, dirty: isDirty, undo: undoStack, redo: redoStack } = slots[activeSlot];
  const replaceEditor = useCallback((next: EditorState) => {
    editorRef.current = next;
    setEditor(next);
  }, []);

  const [selectedBandId, setSelectedBandId] = useState<string | null>(
    () => savedSession?.selectedBandId ?? preset.bands[0]?.id ?? null
  );
  const [dbScale, setDbScale] = useState<DbScale>(savedSession?.dbScale ?? 18);
  const [viewMode, setViewMode] = useState<ViewMode>(savedSession?.viewMode ?? "eq");
  const [autoClip, setAutoClip] = useState(savedSession?.autoClip ?? false);
  const [ready, setReady] = useState(false);
  const updater = useAppUpdater(ready);
  const { open: updateDialogOpen, installingRef: installingUpdate } = updater;
  const [pendingApply, setPendingApply] = useState(savedSession?.pendingApply ?? false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [modeSwitching, setModeSwitching] = useState(false);
  const modeSwitchRef = useRef(false);
  const pendingRef = useRef<EqPreset | null>(null);
  const applyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushingRef = useRef<Promise<void> | null>(null);
  const nextLoadRef = useRef(0);
  const integrationRevision = useRef(0);
  const checkingIntegration = useRef(false);
  const nextFrLoadRef = useRef(0);

  const [apoStatus, setApoStatus] = useState<ApoStatus | null>(null);
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const [devicesKnown, setDevicesKnown] = useState(false);
  const [presets, setPresets] = useState<PresetSummary[]>([]);
  const [apoPreviewText, setApoPreviewText] = useState<string>("");

  const dragSnapshotRef = useRef<{ slot: Slot; snapshot: EditSnapshot } | null>(null);

  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [saveAsName, setSaveAsName] = useState("");
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteName, setPasteName] = useState(
    () => TRANSLATIONS[loadSavedLang()].defaultPasteName
  );
  const [pasteText, setPasteText] = useState("");
  const [targetId, setTargetId] = useState<TargetId>(savedSession?.targetId ?? "none");
  const [showNodeStems, setShowNodeStems] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem("prismeq_node_stems");
      return v === null ? true : v === "true";
    } catch {
      return true;
    }
  });
  const [useShelves, setUseShelves] = useState(savedSession?.useShelves ?? true);
  const [fitBandCount, setFitBandCount] = useState(savedSession?.fitBandCount ?? 7);
  const [fitMinFreq, setFitMinFreq] = useState(savedSession?.fitMinFreq ?? 20);
  const [fitMaxFreq, setFitMaxFreq] = useState(savedSession?.fitMaxFreq ?? 8000);
  const [headphoneFr, setHeadphoneFr] = useState<FrPoint[] | null>(savedSession?.headphoneFr ?? null);
  const [headphoneFrName, setHeadphoneFrName] = useState<string | null>(savedSession?.headphoneFrName ?? null);
  const [lastFitRmse, setLastFitRmse] = useState<number | null>(savedSession?.lastFitRmse ?? null);
  const [frModalOpen, setFrModalOpen] = useState(false);
  const [frPasteText, setFrPasteText] = useState("");
  const [frReview, setFrReview] = useState<{ points: FrPoint[]; name: string | null } | null>(null);
  const [frPasteError, setFrPasteError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const frFileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback(
    (message: string, tone: ToastState["tone"] = "info") => {
      setToast({ message, tone });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const outputFormatsFor = useCallback((selector: string): EqOutputFormat[] => {
    const matches = matchingAudioOutputs(devices, selector);
    const registered = matches.filter(hasActiveApo);
    const candidates = registered.length ? registered : matches;
    return candidates.length
      ? candidates.map(({ sampleRate, channelLayout }) => ({ sampleRate, channelLayout }))
      : [assumedOutputFormat];
  }, [devices]);

  const withAutoPreamp = useCallback((next: EqPreset): EqPreset => {
    const bands = next.channel === "all" ? next.bands : next.bands.map((band) =>
      band.channel.trim() ? band : { ...band, channel: next.channel || "all" }
    );
    const preamp = computeAutoPreamp(bands, outputFormatsFor(next.device), "all");
    if (next.channel === "all" && preamp === next.preamp) return next;
    return { ...next, channel: "all", bands, preamp };
  }, [outputFormatsFor]);

  const prepareForApply = useCallback(
    (next: EqPreset) => autoClip ? withAutoPreamp(next) : next,
    [autoClip, withAutoPreamp],
  );

  const flushLive = useCallback((): Promise<void> => {
    if (applyTimer.current !== null) {
      clearTimeout(applyTimer.current);
      applyTimer.current = null;
    }
    if (flushingRef.current) return flushingRef.current;
    if (!pendingRef.current) return Promise.resolve();

    const drain = async () => {
      while (pendingRef.current) {
        const next = pendingRef.current;
        pendingRef.current = null;
        try {
          await applyPresetLive(next);
          if (!pendingRef.current) {
            setPendingApply(false);
            setApplyError(null);
          }
        } catch (error) {
          if (!pendingRef.current) {
            setApplyError(String(error));
            throw error;
          }
        }
      }
    };
    flushingRef.current = drain().finally(() => { flushingRef.current = null; });
    return flushingRef.current;
  }, []);

  const queueLive = useCallback((next: EqPreset) => {
    pendingRef.current = next;
    setRestoreError(null);
    setPendingApply(true);
    if (applyTimer.current !== null) clearTimeout(applyTimer.current);
    applyTimer.current = setTimeout(() => { void flushLive().catch(() => {}); }, 40);
  }, [flushLive]);

  const changePreset = useCallback((
    next: EqPreset,
    options: { commit?: boolean; markDirty?: boolean; apply?: boolean } = {}
  ) => {
    if (installingUpdate.current) return;
    const current = editorRef.current;
    const slot = current.slots[current.activeSlot];
    const { commit = true, markDirty = true, apply = true } = options;
    replaceEditor(withSlot(current, current.activeSlot, {
      preset: next,
      dirty: markDirty,
      undo: commit ? pushHistory(slot.undo, slot) : slot.undo,
      redo: commit ? [] : slot.redo,
    }));
    if (apply) queueLive(next);
  }, [installingUpdate, queueLive, replaceEditor]);

  const updatePreset = useCallback((
    update: (previous: EqPreset) => EqPreset,
    options: { commit?: boolean; markDirty?: boolean; applyAuto?: boolean } = {}
  ) => {
    if (modeSwitchRef.current || installingUpdate.current) return;
    const current = editorRef.current;
    const slot = current.slots[current.activeSlot];
    let next = update(slot.preset);
    if (next === slot.preset) return;
    if (options.applyAuto !== false) next = prepareForApply(next);
    changePreset(next, { ...options, markDirty: options.markDirty ?? true });
  }, [changePreset, installingUpdate, prepareForApply]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getApoStatus().catch(() => null),
      listAudioDevices().catch(() => null),
      listPresets().catch(() => []),
      loadCurrentActiveEq().then(
        (preset) => ({ preset, error: null }),
        (error) => ({ preset: null, error: String(error) }),
      ),
    ]).then(([status, devList, presetList, active]) => {
      if (cancelled) return;
      setApoStatus(status);
      setDevices(devList ?? []);
      setDevicesKnown(devList !== null);
      setPresets(presetList);
      const current = editorRef.current;
      const activeEq = active.preset;
      if (active.error) setRestoreError(active.error);
      if (activeEq && (!savedSession || (isTauriRuntime() && !savedSession.pendingApply))) {
        const cached = current.slots[current.activeSlot];
        const sameSettings = audioSettingsMatch(activeEq, cached.preset);
        const restored = savedSession
          ? withSlot(current, current.activeSlot, {
            ...(sameSettings || activeEq.id === cached.preset.id
              ? cached
              : { dirty: false, undo: [], redo: [] }),
            preset: sameSettings ? { ...cached.preset, enabled: activeEq.enabled } : activeEq,
          })
          : { activeSlot: current.activeSlot, slots: {
            A: { ...current.slots.A, preset: activeEq },
            B: { ...current.slots.B, preset: clonePreset(activeEq) },
          }};
        replaceEditor(restored);
        setSelectedBandId((id) =>
          activeEq.bands.some((band) => band.id === id) ? id : activeEq.bands[0]?.id ?? null
        );
      }
      setReady(true);
    });
    return () => { cancelled = true; };
  }, [replaceEditor, savedSession]);

  const refreshIntegration = useCallback(async () => {
    if (modeSwitchRef.current || checkingIntegration.current) return;
    const revision = ++integrationRevision.current;
    checkingIntegration.current = true;
    try {
      const [status, outputs] = await Promise.all([
        getApoStatus().catch(() => null),
        listAudioDevices().catch(() => null),
      ]);
      if (revision !== integrationRevision.current || modeSwitchRef.current) return;
      setApoStatus(status);
      setDevicesKnown(outputs !== null);
      if (outputs) {
        setDevices((old) => JSON.stringify(old) === JSON.stringify(outputs) ? old : outputs);
      }
    } finally {
      checkingIntegration.current = false;
    }
  }, []);

  useEffect(() => {
    if (!ready || !isTauriRuntime()) return;
    const check = () => {
      if (document.visibilityState === "visible") void refreshIntegration();
    };
    const timer = setInterval(check, 3000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
      integrationRevision.current++;
    };
  }, [ready, refreshIntegration]);

  const persistSession = useCallback((hasPendingApply: boolean) => {
    const session: EditorSession = {
      editor: editorRef.current, pendingApply: hasPendingApply,
      sidebarOpen, selectedBandId, dbScale, viewMode, autoClip,
      targetId, useShelves, fitBandCount, fitMinFreq, fitMaxFreq, headphoneFr,
      headphoneFrName, lastFitRmse,
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }, [sidebarOpen, selectedBandId, dbScale, viewMode, autoClip, targetId, useShelves,
    fitBandCount, fitMinFreq, fitMaxFreq, headphoneFr, headphoneFrName, lastFitRmse]);

  useLayoutEffect(() => {
    if (!ready) return;
    try {
      persistSession(pendingApply);
    } catch {
      // Storage limits can be reached with large measurements and undo history.
    }
  }, [ready, editor, pendingApply, persistSession]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    previewApoConfig(preset).then((text) => {
      if (!cancelled) setApoPreviewText(text);
    }).catch(() => {
      if (!cancelled) setApoPreviewText("");
    });
    return () => { cancelled = true; };
  }, [preset, ready]);

  useEffect(() => {
    if (!ready) return;
    let disposed = false;
    const subscriptions = [
      listenTrayBypass((applied) => {
        const current = editorRef.current;
        const slot = current.slots[current.activeSlot];
        if (slot.preset.enabled === applied.enabled) return;
        const updated = { ...slot.preset, enabled: applied.enabled };
        const hasPending = Boolean(pendingRef.current || flushingRef.current);
        changePreset(updated, { markDirty: slot.dirty, apply: hasPending });
      }, setApplyError),
      listenWindowClose(async () => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        await flushLive().catch(() => {});
      }),
    ];
    const unsubscribers: (() => void)[] = [];
    subscriptions.forEach((subscription) => {
      void subscription.then((unlisten) => {
        if (disposed) unlisten();
        else unsubscribers.push(unlisten);
      }).catch((error) => setApplyError(String(error)));
    });
    return () => {
      disposed = true;
      unsubscribers.forEach((unlisten) => unlisten());
    };
  }, [changePreset, flushLive, ready]);

  const matchingOutputs = useMemo(() => matchingAudioOutputs(devices, preset.device), [devices, preset.device]);
  const defaultOutput = matchingOutputs.find((output) => output.isDefault) ?? matchingOutputs.find(hasActiveApo) ?? matchingOutputs[0];
  const sampleRate = defaultOutput?.sampleRate ?? DEFAULT_FS;
  const channelLayout = defaultOutput?.channelLayout ?? null;
  const outputFormats = useMemo(() => outputFormatsFor(preset.device), [outputFormatsFor, preset.device]);
  const endpointStatus = !devicesKnown ? "unknown"
    : matchingOutputs.some(hasActiveApo) ? "registered"
    : matchingOutputs.some((output) => output.apoInstalled && output.enhancementsDisabled) ? "disabled"
    : matchingOutputs.length ? "unregistered"
    : preset.device.trim().toLowerCase() === "all" ? "unregistered" : "unmatched";
  const routingMessage = apoStatus?.routingWarnings?.join(" · ");
  const showPendingDraft = pendingApply && savedSession?.pendingApply;
  const hasExtraDsp = [...preset.extraCommandsBefore, ...preset.extraCommandsAfter]
    .some((command) => /^\s*(Copy|Convolution|Delay|GraphicEQ|Filter|VSTPlugin|Include)\b/i.test(command));
  const effectivePeakDb = useMemo(
    () => computeEffectivePeakDb(preset.bands, preset.preamp, outputFormats, preset.channel),
    [preset.bands, preset.preamp, preset.channel, outputFormats]
  );

  const restoreHistory = useCallback((direction: "undo" | "redo") => {
    if (modeSwitchRef.current) return;
    const current = editorRef.current;
    const slot = current.slots[current.activeSlot];
    const history = slot[direction];
    const snapshot = history[history.length - 1];
    if (!snapshot) return;
    const other = direction === "undo" ? "redo" : "undo";
    const restored = prepareForApply(snapshot.preset);
    replaceEditor(withSlot(current, current.activeSlot, {
      ...snapshot,
      preset: restored,
      [direction]: history.slice(0, -1),
      [other]: pushHistory(slot[other], slot),
    } as SlotState));
    setSelectedBandId((id) =>
      snapshot.preset.bands.some((band) => band.id === id) ? id : snapshot.preset.bands[0]?.id ?? null
    );
    queueLive(restored);
  }, [prepareForApply, queueLive, replaceEditor]);

  const handleUndo = useCallback(() => restoreHistory("undo"), [restoreHistory]);
  const handleRedo = useCallback(() => restoreHistory("redo"), [restoreHistory]);

  const handleAddBand = useCallback(
    (freq = 1000, gain = 0, filterType: FilterType = "PK", q = 1.41) => {
      if (preset.bands.length >= 32) {
        showToast(t.toastMaxBands, "error");
        return;
      }
      const newBand: FilterBand = {
        id: generateId("band"),
        enabled: true,
        filterType,
        freq,
        gain,
        q,
        channel: "all",
      };
      updatePreset((p) => ({ ...p, bands: [...p.bands, newBand] }), { commit: true });
      setSelectedBandId(newBand.id);
    },
    [preset.bands.length, updatePreset, showToast, t.toastMaxBands]
  );

  const handleFitEq = useCallback((destination: FitDestination) => {
    if (modeSwitchRef.current) return;
    const hasFr = Boolean(headphoneFr && headphoneFr.length >= 2);
    if (targetId === "none" && !hasFr) {
      showToast(t.toastTargetSelectFirst, "info");
      return;
    }
    if (isAbsoluteTarget(targetId) && !hasFr) {
      showToast(t.toastFitRequiresFr, "info");
      return;
    }

    const lo = Math.max(20, fitMinFreq, headphoneFr?.[0]?.freq ?? 20);
    const lowestRate = Math.min(...outputFormats.map((format) => format.sampleRate ?? sampleRate));
    const hi = Math.min(20000, fitMaxFreq, lowestRate / 2 - 1,
      headphoneFr?.[headphoneFr.length - 1]?.freq ?? 20000);
    if (lo >= hi) {
      showToast(t.toastFitRangeInvalid, "error");
      return;
    }

    const result = fitEqToTarget({
      targetPoints: (freq) =>
        hasFr && headphoneFr
          ? getTargetSplDb(targetId, freq) - interpolateFr(headphoneFr, freq)
          : getTargetDb(targetId, freq),
      bandCount: fitBandCount,
      useShelves,
      minFreq: lo,
      maxFreq: hi,
      fs: sampleRate,
    });

    const current = editorRef.current;
    const original = current.slots[current.activeSlot].preset;
    const fitted = withAutoPreamp({ ...original, bands: result.bands });

    if (destination === "other") {
      const other = current.activeSlot === "A" ? "B" : "A";
      const previous = current.slots[other];
      replaceEditor(withSlot(current, other, {
        preset: { ...fitted, id: generateId("preset"), sourcePath: null },
        dirty: true,
        undo: pushHistory(previous.undo, previous),
        redo: [],
      }));
      showToast(t.toastFittedInOtherSlot(other), "success");
    } else {
      changePreset(fitted);
      setSelectedBandId(result.bands[0]?.id ?? null);
      showToast(t.toastFitted(result.bands.length, result.rmseDb), "success");
    }
    setLastFitRmse(result.rmseDb);
  }, [targetId, headphoneFr, fitBandCount, fitMinFreq, fitMaxFreq, useShelves,
    sampleRate, outputFormats, withAutoPreamp, replaceEditor, changePreset, showToast, t]);

  const reviewFrText = (text: string, name: string | null) => {
    const { points, diagnostics } = parseFrTextDetailed(text);
    const first = diagnostics[0];
    const error = first
      ? t.toastFrRowError(first.line, t.frDiagnosticReasons[first.reason])
      : points.length < 2 ? t.toastFrInvalid : null;
    if (error) {
      if (name === null) setFrPasteError(error);
      else showToast(error, "error");
      return;
    }
    setFrPasteError(null);
    setFrModalOpen(false);
    setFrReview({ points, name });
  };

  const handleConfirmFrPaste = (event: React.FormEvent) => {
    event.preventDefault();
    nextFrLoadRef.current++;
    reviewFrText(frPasteText, null);
  };

  const handleAcceptFr = () => {
    if (!frReview) return;
    setHeadphoneFr(frReview.points);
    setHeadphoneFrName(frReview.name);
    setViewMode("fr");
    setLastFitRmse(null);
    setFrReview(null);
    if (frReview.name === null) setFrPasteText("");
    showToast(t.toastFrLoaded(frReview.points.length), "success");
  };

  const handleLoadFrFile = async () => {
    if (!isTauriRuntime()) {
      frFileInputRef.current?.click();
      return;
    }
    const request = ++nextFrLoadRef.current;
    try {
      const picked = await pickFrFile();
      if (!picked) return;
      const text = await readTextFile(picked.path);
      if (request === nextFrLoadRef.current) reviewFrText(text, picked.name);
    } catch (error) {
      if (request === nextFrLoadRef.current) showToast(t.toastFrReadFailed(String(error)), "error");
    }
  };

  const handleBrowserFrFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const request = ++nextFrLoadRef.current;
    try {
      const text = await file.text();
      if (request === nextFrLoadRef.current) reviewFrText(text, file.name.replace(/\.[^.]+$/, ""));
    } catch (error) {
      if (request === nextFrLoadRef.current) showToast(t.toastFrReadFailed(String(error)), "error");
    }
  };

  const handleClearHeadphoneFr = () => {
    nextFrLoadRef.current++;
    setHeadphoneFr(null);
    setHeadphoneFrName(null);
    setLastFitRmse(null);
    showToast(t.toastFrCleared, "info");
  };

  const handleUpdateBand = useCallback(
    (id: string, patch: Partial<FilterBand>, commit = true) => {
      updatePreset(
        (p) => ({
          ...p,
          bands: p.bands.map((b) => (b.id === id ? {
            ...b,
            ...("q" in patch || "filterType" in patch ? { bandwidthOct: undefined } : {}),
            ...patch,
          } : b)),
        }),
        { commit }
      );
    },
    [updatePreset]
  );

  const handleDeleteBand = useCallback(
    (id: string) => {
      updatePreset(
        (p) => {
          const remaining = p.bands.filter((b) => b.id !== id);
          if (selectedBandId === id) {
            setSelectedBandId(remaining[0]?.id ?? null);
          }
          return { ...p, bands: remaining };
        },
        { commit: true }
      );
    },
    [selectedBandId, updatePreset]
  );

  const handleFlattenAll = useCallback(() => {
    updatePreset(
      (p) => ({
        ...p,
        preamp: 0,
        bands: p.bands.map((b) => ({ ...b, gain: 0 })),
      }),
      { commit: true }
    );
    showToast(t.toastFlattened, "info");
  }, [updatePreset, showToast, t.toastFlattened]);

  const handleBeginDrag = useCallback(() => {
    const current = editorRef.current;
    dragSnapshotRef.current = { slot: current.activeSlot, snapshot: current.slots[current.activeSlot] };
  }, []);

  const handleEndDrag = useCallback(() => {
    const drag = dragSnapshotRef.current;
    dragSnapshotRef.current = null;
    if (!drag) return;
    const current = editorRef.current;
    const slot = current.slots[drag.slot];
    if (slot.preset === drag.snapshot.preset) return;
    replaceEditor(withSlot(current, drag.slot, {
      ...slot, undo: pushHistory(slot.undo, drag.snapshot), redo: [],
    }));
  }, [replaceEditor]);

  const handleInstallUpdate = () => {
    void updater.install(async () => {
      if (modeSwitchRef.current) throw t.updater.eqBusy;
      nextLoadRef.current++;
      handleEndDrag();
      if (pendingApply && !pendingRef.current && !flushingRef.current) {
        const current = editorRef.current;
        pendingRef.current = current.slots[current.activeSlot].preset;
      }
      await flushLive();
      try {
        persistSession(false);
      } catch {
        throw t.updater.sessionSaveFailed;
      }
    });
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!ready || updateDialogOpen || installingUpdate.current) return;
      if (saveAsOpen || pasteModalOpen || frModalOpen || frReview) {
        if (e.key === "Escape") {
          setSaveAsOpen(false);
          setPasteModalOpen(false);
          setFrModalOpen(false);
          setFrReview(null);
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (isEditingText) return;
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        if (isEditingText) return;
        e.preventDefault();
        handleRedo();
        return;
      }

      if (isEditingText) return;

      if (e.key === "Delete" && selectedBandId) {
        e.preventDefault();
        handleDeleteBand(selectedBandId);
      } else if (e.code === "Space" && !target?.closest("button, a, [role=button]")) {
        e.preventDefault();
        updatePreset((p) => ({ ...p, enabled: !p.enabled }), {
          commit: true,
          applyAuto: false,
        });
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ready, updateDialogOpen, installingUpdate, saveAsOpen, pasteModalOpen, frModalOpen, frReview, handleUndo, handleRedo,
    handleDeleteBand, selectedBandId, updatePreset]);

  const handleSwitchSlot = (slot: Slot) => {
    const current = editorRef.current;
    if (slot === current.activeSlot || modeSwitchRef.current || installingUpdate.current) return;
    handleEndDrag();
    const next = editorRef.current;
    const target = next.slots[slot];
    const targetPreset = prepareForApply(target.preset);
    replaceEditor(withSlot({ ...next, activeSlot: slot }, slot, {
      ...target, preset: targetPreset, dirty: target.dirty || targetPreset !== target.preset,
    }));
    queueLive(targetPreset);
    if (!targetPreset.bands.some((band) => band.id === selectedBandId)) {
      setSelectedBandId(targetPreset.bands[0]?.id ?? null);
    }
  };

  const handleCopyAtoB = () => {
    const current = editorRef.current;
    const other = current.activeSlot === "A" ? "B" : "A";
    const source = current.slots[current.activeSlot];
    const previous = current.slots[other];
    replaceEditor(withSlot(current, other, {
      preset: clonePreset(source.preset),
      dirty: source.dirty,
      undo: pushHistory(previous.undo, previous),
      redo: [],
    }));
    showToast(other === "B" ? t.toastCopiedAtoB : t.toastCopiedBtoA, "info");
  };

  const refreshPresetList = async () => {
    const list = await listPresets().catch(() => []);
    setPresets(list);
  };

  const finishSave = (slot: Slot, original: EqPreset, savedPreset: EqPreset) => {
    const current = editorRef.current;
    const state = current.slots[slot];
    if (state.preset !== original) return;
    replaceEditor(withSlot(current, slot, { ...state, preset: savedPreset, dirty: false }));
    if (pendingRef.current === original) pendingRef.current = savedPreset;
  };

  const handleQuickSave = async () => {
    try {
      const saved = await savePreset(preset);
      finishSave(activeSlot, preset, {
        ...preset, id: saved.id, sourceFormat: "prism", sourcePath: saved.path,
      });
      await refreshPresetList();
      showToast(t.toastSaved(saved.name), "success");
    } catch (err) {
      showToast(t.toastSaveFailed(String(err)), "error");
    }
  };

  const handleOpenSaveAs = () => {
    setSaveAsName(preset.name);
    setSaveAsOpen(true);
  };

  const handleConfirmSaveAs = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = saveAsName.trim();
    if (!trimmed) return;
    try {
      const toSave: EqPreset = {
        ...clonePreset(preset),
        id: generateId("preset"),
        name: trimmed,
        sourceFormat: "prism",
        sourcePath: null,
      };
      const saved = await savePreset(toSave);
      finishSave(activeSlot, preset, { ...toSave, id: saved.id, sourcePath: saved.path });
      setSaveAsOpen(false);
      await refreshPresetList();
      showToast(t.toastSavedAs(saved.name), "success");
    } catch (err) {
      showToast(t.toastSaveAsFailed(String(err)), "error");
    }
  };

  const openPreset = async (load: () => Promise<EqPreset | null>, imported: boolean) => {
    const request = ++nextLoadRef.current;
    const slot = activeSlot;
    const original = preset;
    const loaded = await load();
    const current = editorRef.current;
    if (!loaded || modeSwitchRef.current || request !== nextLoadRef.current ||
      current.activeSlot !== slot || current.slots[slot].preset !== original) return null;
    const prepared = prepareForApply(loaded);
    changePreset(prepared, { markDirty: imported || prepared !== loaded });
    setSelectedBandId(loaded.bands[0]?.id ?? null);
    return loaded;
  };

  const handleLoadPresetSummary = async (summary: PresetSummary) => {
    try {
      const loaded = await openPreset(() => loadPreset(summary.path, summary.sourceFormat), false);
      if (loaded) showToast(t.toastLoaded(loaded.name), "success");
    } catch (err) {
      showToast(t.toastLoadFailed(String(err)), "error");
    }
  };

  const handleDeletePresetSummary = async (summary: PresetSummary) => {
    try {
      if (!(await confirmAction(t.confirmDeletePreset(summary.name)))) return;
      await deletePreset(summary.path);
      let current = editorRef.current;
      for (const slot of ["A", "B"] as const) {
        const state = current.slots[slot];
        if (state.preset.sourcePath === summary.path) {
          current = withSlot(current, slot, {
            ...state, preset: { ...state.preset, sourcePath: null }, dirty: true,
          });
        }
      }
      replaceEditor(current);
      await refreshPresetList();
      showToast(t.toastDeleted(summary.name), "info");
    } catch (err) {
      showToast(t.toastDeleteFailed(String(err)), "error");
    }
  };

  const handleImportFile = async () => {
    if (!isTauriRuntime()) {
      fileInputRef.current?.click();
      return;
    }
    try {
      const loaded = await openPreset(async () => {
        const picked = await pickImportFile();
        return picked ? loadPreset(picked.path, picked.sourceFormat) : null;
      }, true);
      if (loaded) {
        if (loaded.sourceFormat === "peace") await refreshPresetList();
        showToast(t.toastImported(loaded.name, loaded.bands.length), "success");
      }
    } catch (err) {
      showToast(t.toastImportFailed(String(err)), "error");
    }
  };

  const handleBrowserFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    try {
      const loaded = await openPreset(async () => {
        const text = await file.text();
        const baseName = file.name.replace(/\.[^.]+$/, "");
        return importEqText(text, baseName);
      }, true);
      if (loaded) showToast(t.toastImported(loaded.name, loaded.bands.length), "success");
    } catch (err) {
      showToast(t.toastImportFailed(String(err)), "error");
    }
  };

  const handleOpenPasteModal = () => {
    setPasteName(t.defaultPasteName);
    setPasteModalOpen(true);
  };

  const handleConfirmPasteImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteText.trim()) return;
    try {
      const imported = await openPreset(
        () => importEqText(pasteText, pasteName.trim() || t.defaultPasteName), true,
      );
      if (!imported) return;
      setPasteModalOpen(false);
      setPasteText("");
      showToast(t.toastImported(imported.name, imported.bands.length), "success");
    } catch (err) {
      showToast(t.toastParseFailed(String(err)), "error");
    }
  };

  const handleExportTxt = async () => {
    try {
      const path = await pickExportFile(preset.name);
      if (!path) return;
      await exportApoTxt({ ...preset, enabled: true }, path);
      showToast(t.toastExported, "success");
    } catch (err) {
      showToast(t.toastExportFailed(String(err)), "error");
    }
  };

  const handleSwitchApoMode = async (mode: ApoMode) => {
    if (modeSwitchRef.current || installingUpdate.current) return;
    modeSwitchRef.current = true;
    integrationRevision.current++;
    setModeSwitching(true);
    try {
      let nextStatus: ApoStatus;
      if (mode === "prism") {
        if (applyTimer.current !== null) clearTimeout(applyTimer.current);
        applyTimer.current = null;
        pendingRef.current = null;
        await flushingRef.current?.catch(() => {});
        const current = editorRef.current;
        const slot = current.slots[current.activeSlot];
        const prepared = prepareForApply(slot.preset);
        setPendingApply(true);
        nextStatus = await activatePrism(prepared);
        if (prepared !== slot.preset) {
          const latest = editorRef.current;
          const state = latest.slots[current.activeSlot];
          if (state.preset === slot.preset) {
            replaceEditor(withSlot(latest, current.activeSlot, { ...state, preset: prepared, dirty: true }));
          }
        }
        setPendingApply(false);
        setApplyError(null);
        setRestoreError(null);
      } else {
        await flushLive().catch(() => {});
        nextStatus = await setApoMode(mode);
      }
      setApoStatus(nextStatus);
      showToast(
        mode === "prism"
          ? t.toastApoSwitchedPrism
          : mode === "peace"
            ? t.toastApoSwitchedPeace
            : t.toastApoDisabled,
        "success"
      );
    } catch (error) {
      showToast(t.toastApoSwitchFailed(String(error)), "error");
    } finally {
      modeSwitchRef.current = false;
      setModeSwitching(false);
      void refreshIntegration();
    }
  };

  if (!ready) {
    return <main className="grid h-screen place-items-center text-sm text-[var(--text)]">{t.loadingSession}</main>;
  }

  return (
    <div className="h-screen w-screen flex bg-[var(--bg)] text-[var(--text)] overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept=".peace,.txt,.json"
        onChange={handleBrowserFileSelected}
        className="hidden"
      />
      <input
        ref={frFileInputRef}
        type="file"
        accept=".txt,.csv"
        onChange={handleBrowserFrFileSelected}
        className="hidden"
      />

      {/* Left Presets Sidebar */}
      {sidebarOpen && (
        <PresetsSidebar
          presets={presets}
          currentPresetPath={preset.sourcePath}
          isDirty={isDirty}
          t={t}
          onLoadPreset={handleLoadPresetSummary}
          onDeletePreset={handleDeletePresetSummary}
          onQuickSave={handleQuickSave}
          onOpenSaveAs={handleOpenSaveAs}
          onImportFile={handleImportFile}
          onOpenPasteModal={handleOpenPasteModal}
          onExportTxt={handleExportTxt}
        />
      )}

      {/* Right Main Column */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <TopBar
          sidebarOpen={sidebarOpen}
          enabled={preset.enabled}
          preamp={preset.preamp}
          autoClip={autoClip}
          effectivePeakDb={effectivePeakDb}
          device={preset.device}
          devices={devices}
          apoStatus={apoStatus}
          endpointStatus={endpointStatus}
          activeSlot={activeSlot}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          modeSwitching={modeSwitching}
          updateVersion={updater.check?.status === "available" ? updater.check.offer.version : undefined}
          theme={theme}
          lang={lang}
          t={t}
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
          onToggleBypass={() =>
            updatePreset((p) => ({ ...p, enabled: !p.enabled }), {
              commit: true,
              applyAuto: true,
            })
          }
          onChangeDevice={(dev) =>
            updatePreset((p) => ({ ...p, device: dev }), {
              commit: true,
              applyAuto: true,
            })
          }
          onChangePreamp={(val, commit = true) => {
            if (autoClip) setAutoClip(false);
            const rounded = Math.round(val * 10) / 10;
            updatePreset((p) => rounded === p.preamp ? p : { ...p, preamp: rounded }, {
              commit,
              applyAuto: false,
            });
          }}
          onBeginPreampDrag={handleBeginDrag}
          onEndPreampDrag={handleEndDrag}
          onToggleAutoClip={() => {
            if (modeSwitchRef.current) return;
            if (!autoClip) updatePreset(withAutoPreamp, { applyAuto: false });
            setAutoClip(!autoClip);
          }}
          onSwitchSlot={handleSwitchSlot}
          onCopyAtoB={handleCopyAtoB}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onSwitchApoMode={handleSwitchApoMode}
          onToggleTheme={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
          onToggleLang={() => setLang((prev) => (prev === "ru" ? "en" : "ru"))}
          onOpenUpdates={updater.show}
        />

        {(routingMessage || (apoStatus?.installed && apoStatus.prismActive && endpointStatus !== "registered")) && (
          <div className="shrink-0 truncate px-2 py-1 text-[11px] text-[var(--amber)]" role="status"
            title={routingMessage || t.apoEndpointStatus[endpointStatus]}>
            {routingMessage || t.apoEndpointStatus[endpointStatus]}
          </div>
        )}
        {(applyError || restoreError || showPendingDraft || (preset.enabled && hasExtraDsp) || (apoStatus?.prismActive && apoStatus.hasOtherProcessing)) && (
          <div className="shrink-0 flex items-center gap-2 px-2 py-1 text-[11px] text-[var(--text)]" role="status">
            {applyError ? (
              <span className="truncate text-[var(--red)]" title={applyError}>{t.toastApplyFailed(applyError)}</span>
            ) : restoreError ? (
              <span className="truncate text-[var(--red)]" title={restoreError}>{t.toastLoadFailed(restoreError)}</span>
            ) : showPendingDraft ? (
              <span>{t.pendingApply}</span>
            ) : preset.enabled && hasExtraDsp ? (
              <span>{t.extraDspHint}</span>
            ) : (
              <span>{t.apoOtherProcessing}</span>
            )}
            {(applyError || showPendingDraft) && (
              <button type="button" className="shrink-0 underline cursor-pointer" onClick={() => {
                updatePreset(prepareForApply, { applyAuto: false });
                const current = editorRef.current;
                queueLive(current.slots[current.activeSlot].preset);
                void flushLive().catch(() => {});
              }}>{t.retryApply}</button>
            )}
          </div>
        )}

        <EqCanvas
          sampleRate={sampleRate}
          channelLayout={channelLayout}
          presetChannel={preset.channel}
          bands={preset.bands}
          selectedBandId={selectedBandId}
          preamp={preset.preamp}
          enabled={preset.enabled}
          dbScale={dbScale}
          viewMode={viewMode}
          showNodeStems={showNodeStems}
          theme={theme}
          targetId={targetId}
          headphoneFr={headphoneFr}
          headphoneFrName={headphoneFrName}
          t={t}
          onSelectBand={setSelectedBandId}
          onAddBand={handleAddBand}
          onUpdateBand={handleUpdateBand}
          onDeleteBand={handleDeleteBand}
          onBeginDrag={handleBeginDrag}
          onEndDrag={handleEndDrag}
        />

        <BandInspector
          sampleRate={sampleRate}
          bands={preset.bands}
          selectedBandId={selectedBandId}
          dbScale={dbScale}
          viewMode={viewMode}
          showNodeStems={showNodeStems}
          t={t}
          onChangeDbScale={setDbScale}
          onChangeViewMode={setViewMode}
          onToggleNodeStems={() =>
            setShowNodeStems((prev) => {
              const next = !prev;
              try {
                localStorage.setItem("prismeq_node_stems", String(next));
              } catch {
                // ignore storage errors
              }
              return next;
            })
          }
          onSelectBand={setSelectedBandId}
          onUpdateBand={handleUpdateBand}
          onAddBand={() => handleAddBand(1000, 0)}
          onDeleteBand={handleDeleteBand}
        />

        <BottomDrawer
          activeSlot={activeSlot}
          sampleRate={sampleRate}
          bands={preset.bands}
          selectedBandId={selectedBandId}
          apoPreviewText={apoPreviewText}
          extraCommandsBefore={preset.extraCommandsBefore}
          extraCommandsAfter={preset.extraCommandsAfter}
          targetId={targetId}
          useShelves={useShelves}
          fitBandCount={fitBandCount}
          fitMinFreq={fitMinFreq}
          fitMaxFreq={fitMaxFreq}
          headphoneFr={headphoneFr}
          headphoneFrName={headphoneFrName}
          lastFitRmse={lastFitRmse}
          t={t}
          onChangeFitRange={(minF, maxF) => {
            setFitMinFreq(minF);
            setFitMaxFreq(maxF);
            setLastFitRmse(null);
          }}
          onSelectBand={setSelectedBandId}
          onUpdateBand={handleUpdateBand}
          onDeleteBand={handleDeleteBand}
          onAddBand={() => handleAddBand(1000, 0)}
          onFlattenAll={handleFlattenAll}
          onUpdateExtraCommands={(before, after) =>
            updatePreset(
              (p) => ({
                ...p,
                extraCommandsBefore: before,
                extraCommandsAfter: after,
              }),
              { commit: true, applyAuto: false }
            )
          }
          onChangeTargetId={(id) => {
            setTargetId(id);
            setLastFitRmse(null);
            if (id !== "none") {
              setViewMode("fr");
            }
          }}
          onChangeUseShelves={setUseShelves}
          onChangeFitBandCount={setFitBandCount}
          onFitEq={handleFitEq}
          onLoadFrFile={handleLoadFrFile}
          onOpenFrPasteModal={() => {
            nextFrLoadRef.current++;
            setFrPasteError(null);
            setFrModalOpen(true);
          }}
          onClearHeadphoneFr={handleClearHeadphoneFr}
        />
      </div>

      {/* Save As Modal */}
      {saveAsOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setSaveAsOpen(false)}
        >
          <form
            onSubmit={handleConfirmSaveAs}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[8px] bg-[var(--surface)] border border-[var(--border)] p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t.saveAsTitle}
              </h3>
              <button
                type="button"
                onClick={() => setSaveAsOpen(false)}
                className="text-[var(--subtle)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={saveAsName}
              onChange={(e) => setSaveAsName(e.target.value)}
              placeholder={t.saveAsPlaceholder}
              className="w-full px-2.5 py-1.5 rounded-[6px] bg-[var(--input)] border border-[var(--border)] text-xs text-[var(--text)] placeholder:text-[var(--subtle)] focus:outline-none focus:border-[var(--subtle)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveAsOpen(false)}
                className="px-3 py-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-[6px] bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-xs font-medium text-[var(--primary-text)] cursor-pointer"
              >
                {t.savePresetConfirm}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Paste AutoEQ / Squiglink Modal */}
      {pasteModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setPasteModalOpen(false)}
        >
          <form
            onSubmit={handleConfirmPasteImport}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[8px] bg-[var(--surface)] border border-[var(--border)] p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t.pasteModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setPasteModalOpen(false)}
                className="text-[var(--subtle)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-[var(--subtle)]">
                {t.presetNameLabel}
              </label>
              <input
                type="text"
                value={pasteName}
                onChange={(e) => setPasteName(e.target.value)}
                placeholder={t.presetNamePlaceholder}
                className="px-2.5 py-1.5 rounded-[6px] bg-[var(--input)] border border-[var(--border)] text-xs text-[var(--text)] placeholder:text-[var(--subtle)] focus:outline-none focus:border-[var(--subtle)]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-[var(--subtle)]">
                {t.apoFilterLinesLabel}
              </label>
              <textarea
                rows={7}
                autoFocus
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={`Preamp: -6.2 dB\nFilter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.71\nFilter 2: ON PK Fc 210 Hz Gain -2.4 dB Q 0.90`}
                className="px-2.5 py-2 rounded-[6px] bg-[var(--input)] border border-[var(--border)] text-xs font-mono text-[var(--text)] placeholder:text-[var(--subtle)] focus:outline-none focus:border-[var(--subtle)]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasteModalOpen(false)}
                className="px-3 py-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-[6px] bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-xs font-medium text-[var(--primary-text)] cursor-pointer"
              >
                {t.importEqConfirm}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Paste Headphone FR Measurement Modal */}
      {frModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setFrModalOpen(false)}
        >
          <form
            onSubmit={handleConfirmFrPaste}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[8px] bg-[var(--surface)] border border-[var(--border)] p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t.frModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setFrModalOpen(false)}
                className="text-[var(--subtle)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-[var(--subtle)]">
                {t.frModalSubtitle}
              </label>
              <textarea
                rows={7}
                autoFocus
                value={frPasteText}
                onChange={(e) => {
                  setFrPasteText(e.target.value);
                  setFrPasteError(null);
                }}
                placeholder={t.frModalPlaceholder}
                className="px-2.5 py-2 rounded-[6px] bg-[var(--input)] border border-[var(--border)] text-xs font-mono text-[var(--text)] placeholder:text-[var(--subtle)] focus:outline-none focus:border-[var(--subtle)]"
              />
            </div>

            {frPasteError && <p className="text-xs text-[var(--red)]" role="alert">{frPasteError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFrModalOpen(false)}
                className="px-3 py-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-[6px] bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-xs font-medium text-[var(--primary-text)] cursor-pointer"
              >
                {t.frPreview}
              </button>
            </div>
          </form>
        </div>
      )}

      {frReview && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setFrReview(null)}>
          <div role="dialog" aria-modal="true" aria-label={t.frPreview}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-lg rounded-[8px] bg-[var(--surface)] border border-[var(--border)] p-4 flex flex-col gap-3">
            {frReview.name && <div className="truncate text-sm font-medium">{frReview.name}</div>}
            <FrImportPreview points={frReview.points} t={t} />
            <div className="flex justify-end gap-2">
              <button type="button" className="px-3 py-1.5 rounded-[6px] border border-[var(--border)] text-xs cursor-pointer"
                onClick={() => {
                  setFrReview(null);
                  if (frReview.name === null) setFrModalOpen(true);
                }}>
                {frReview.name === null ? t.frPreviewBack : t.cancel}
              </button>
              <button type="button" autoFocus
                className="px-3 py-1.5 rounded-[6px] bg-[var(--primary)] text-[var(--primary-text)] text-xs cursor-pointer"
                onClick={handleAcceptFr}>
                {t.frApplyConfirm}
              </button>
            </div>
          </div>
        </div>
      )}

      <UpdateDialog updater={updater} t={t.updater} onInstall={handleInstallUpdate} />

      {/* Calm Monochrome / Status Toast */}
      {toast && (
        <div
          className={`fixed bottom-10 right-3 z-50 px-2.5 py-1.5 rounded-[6px] border text-xs font-medium ${
            toast.tone === "error"
              ? "bg-[var(--red-bg)] border-[var(--border)] text-[var(--red)]"
              : toast.tone === "success"
                ? "bg-[var(--green-bg)] border-[var(--border)] text-[var(--green)]"
                : "bg-[var(--surface-raised)] border-[var(--border)] text-[var(--text)]"
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
