import type { TargetId } from "./dsp/targets";
import type { FilterType } from "./types/eq";

export type Lang = "ru" | "en";
export type Theme = "dark" | "light";

const LANG_STORAGE_KEY = "prismeq.lang";
const THEME_STORAGE_KEY = "prismeq.theme";

export function loadSavedLang(): Lang {
  try {
    const val = localStorage.getItem(LANG_STORAGE_KEY);
    if (val === "ru" || val === "en") return val;
  } catch {
    // ignore storage errors
  }
  return "ru";
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore storage errors
  }
}

export function loadSavedTheme(): Theme {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === "dark" || val === "light") return val;
  } catch {
    // ignore storage errors
  }
  return "dark";
}

export function saveTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

export interface Translations {
  // Sidebar
  toggleSidebarTooltip: string;
  searchPresetsPlaceholder: string;
  noMatchingPresets: string;
  deletePresetTooltip: string;
  save: string;
  saveTooltip: string;
  saveAsTooltip: string;
  importBtn: string;
  importTooltip: string;
  pasteBtn: string;
  pasteTooltip: string;
  exportTooltip: string;
  unsavedChanges: string;

  // TopBar
  powerOn: string;
  powerOff: string;
  powerTooltip: string;
  deviceLabel: string;
  allDevices: string;
  preampLabel: string;
  autoClip: string;
  autoClipTooltip: string;
  copyAtoB: string;
  copyBtoA: string;
  abToggleTooltip: string;
  undoTooltip: string;
  redoTooltip: string;
  apoNotFound: string;
  apoStatusUnknown: string;
  apoRouteLabel: string;
  apoRouteConflict: string;
  apoRouteOff: string;
  connectPrism: string;
  apoEndpointStatus: Record<"registered" | "disabled" | "unregistered" | "unmatched" | "unknown", string>;
  apoPrismShort: string;
  apoPrismTooltip: string;
  apoPrismOffTooltip: string;
  apoPeaceShort: string;
  apoPeaceTooltip: string;
  apoInactiveShort: string;
  apoInactiveTooltip: string;
  switchThemeToLight: string;
  switchThemeToDark: string;
  switchLangTooltip: string;

  updater: {
    title: string;
    currentVersion: (version: string) => string;
    available: (version: string) => string;
    checking: string;
    checkAgain: string;
    idle: string;
    current: string;
    unconfigured: string;
    portable: string;
    releaseNotes: string;
    noNotes: string;
    install: string;
    confirm: (version: string) => string;
    confirmInstall: string;
    preparing: string;
    downloading: string;
    installing: string;
    handedOff: string;
    checkFailed: string;
    prepareFailed: string;
    installFailed: string;
    eqBusy: string;
    sessionSaveFailed: string;
    retry: string;
    back: string;
    close: string;
    errors: Record<string, string>;
  };

  // Save As Modal
  saveAsTitle: string;
  saveAsPlaceholder: string;
  cancel: string;
  savePresetConfirm: string;

  // Paste Modal
  pasteModalTitle: string;
  presetNameLabel: string;
  presetNamePlaceholder: string;
  defaultPasteName: string;
  apoFilterLinesLabel: string;
  importEqConfirm: string;

  // Canvas
  bypassedBadge: string;
  bandTitle: (index: number) => string;
  filterTypeLabel: string;
  channelLabel: string;
  disableBand: string;
  enableBand: string;
  onShort: string;
  offShort: string;
  resetGain: string;
  deleteBand: string;

  // BandInspector
  noBandSelected: string;
  bypassBandTooltip: string;
  enableBandTooltip: string;
  targetChannelTooltip: string;
  otherFilterTypeLabel: string;
  freqShort: string;
  gainShort: string;
  qLabel: string;
  addBandTooltip: string;
  addBand: string;
  deleteBandTooltip: string;
  viewModeEq: string;
  viewModeFr: string;
  viewModeTooltip: string;
  nodeStemsTooltip: string;
  dbScaleTooltip: string;
  hzUnit: string;
  khzUnit: string;
  dbUnit: string;

  // BottomDrawer tabs
  tabBands: string;
  tabTarget: string;
  tabPreview: string;
  tabCommands: string;
  expandDrawer: string;
  collapseDrawer: string;
  resizeBands: string;

  // Target tab & FR modal
  targetCurveLabel: string;
  useShelvesLabel: string;
  bandCountLabel: string;
  fitRangeLabel: string;
  fitRequiresFr: string;
  toastFitRequiresFr: string;
  fitEqBtn: string;
  fitDestination: string;
  fitDestinationCurrent: (slot: "A" | "B") => string;
  fitDestinationOther: (slot: "A" | "B") => string;
  headphoneFrLabel: string;
  loadFrFileBtn: string;
  pasteFrBtn: string;
  clearFrBtn: string;
  noFrLoadedHint: string;
  frLoadedSummary: (count: number) => string;
  fitRmseLabel: (rmse: number) => string;
  frModalTitle: string;
  frModalSubtitle: string;
  frModalPlaceholder: string;
  frApplyConfirm: string;
  canvasTargetCorrectionSuffix: string;
  frLegendEqNoFr: string;
  frLegendPastedName: string;
  targets: Record<TargetId, string>;

  // Bands tab
  activeBandsSummary: (active: number, total: number) => string;
  flattenAll: string;
  colIndex: string;
  colOn: string;
  colType: string;
  colChannel: string;
  colFreq: string;
  colGain: string;
  colQ: string;
  colDel: string;

  // Preview tab
  previewSubtitle: string;
  copyBtn: string;
  copiedBtn: string;
  generatingPreview: string;

  // Commands tab
  snippetsLabel: string;
  snippetCrossfeed: string;
  snippetReverseStereo: string;
  snippetDelay50: string;
  snippetPreMix: string;
  snippetPostMix: string;
  preEqCommandsLabel: string;
  postEqCommandsLabel: string;
  preEqPlaceholder: string;
  postEqPlaceholder: string;

  // Toasts
  toastMaxBands: string;
  toastFlattened: string;
  toastCopiedAtoB: string;
  toastCopiedBtoA: string;
  toastSaved: (name: string) => string;
  toastSaveFailed: (err: string) => string;
  toastSavedAs: (name: string) => string;
  toastSaveAsFailed: (err: string) => string;
  toastLoaded: (name: string) => string;
  toastLoadFailed: (err: string) => string;
  toastDeleted: (name: string) => string;
  toastDeleteFailed: (err: string) => string;
  toastImported: (name: string, count: number) => string;
  toastImportFailed: (err: string) => string;
  toastParseFailed: (err: string) => string;
  toastExported: string;
  toastExportFailed: (err: string) => string;
  toastApoSwitchedPrism: string;
  toastApoSwitchedPeace: string;
  toastApoDisabled: string;
  toastApoSwitchFailed: (err: string) => string;
  toastApplyFailed: (err: string) => string;
  toastFitRangeInvalid: string;
  confirmDeletePreset: (name: string) => string;
  loadingSession: string;
  pendingApply: string;
  retryApply: string;
  apoOtherProcessing: string;
  extraDspHint: string;
  toastFitted: (count: number, rmse: number) => string;
  toastTargetSelectFirst: string;
  toastFrLoaded: (count: number) => string;
  toastFrInvalid: string;
  toastFrRowError: (line: number, reason: string) => string;
  frDiagnosticReasons: Record<"ambiguousComma" | "malformedRow" | "invalidFrequency", string>;
  frPreview: string;
  frPreviewBack: string;
  frPreviewRange: (minFreq: number, maxFreq: number) => string;
  frPreviewLevels: (minDb: number, maxDb: number) => string;
  toastFittedInOtherSlot: (slot: "A" | "B") => string;
  toastFrCleared: string;
  toastFrReadFailed: (err: string) => string;

  // Filters & Channels
  filters: Record<FilterType, { label: string; short: string }>;
  channels: Record<string, { label: string; short: string }>;
}

export const TRANSLATIONS: Record<Lang, Translations> = {
  ru: {
    toggleSidebarTooltip: "Скрыть / показать список пресетов",
    searchPresetsPlaceholder: "Поиск…",
    noMatchingPresets: "Пресеты не найдены",
    deletePresetTooltip: "Удалить пресет",
    save: "Сохранить",
    saveTooltip: "Сохранить текущий пресет",
    saveAsTooltip: "Сохранить как…",
    importBtn: "Импорт",
    importTooltip: "Импорт файла .peace или .txt",
    pasteBtn: "Вставить",
    pasteTooltip: "Вставить текст AutoEQ / Squiglink / APO",
    exportTooltip: "Экспорт в Equalizer APO (.txt)",
    unsavedChanges: "Есть несохранённые изменения",

    powerOn: "Вкл",
    powerOff: "Выкл",
    powerTooltip: "Включить / выключить эквалайзер (Пробел)",
    deviceLabel: "Устройство",
    allDevices: "Все устройства",
    preampLabel: "Преамп",
    autoClip: "Авто",
    autoClipTooltip: "Автоматически подбирать преамп против клиппинга",
    copyAtoB: "Копировать A → B",
    copyBtoA: "Копировать B → A",
    abToggleTooltip: "Переключить A ↔ B (ПКМ — копировать)",
    undoTooltip: "Отменить (Ctrl+Z)",
    redoTooltip: "Повторить (Ctrl+Y)",
    apoNotFound: "APO отсутствует",
    apoStatusUnknown: "Статус APO неизвестен",
    apoRouteLabel: "Конфигурация, подключённая в config.txt",
    apoRouteConflict: "Конфликт",
    apoRouteOff: "Отключено",
    connectPrism: "Подключить Prism",
    apoEndpointStatus: {
      registered: "APO зарегистрирован на выбранном выходе",
      disabled: "Для выбранного выхода отключены звуковые эффекты Windows",
      unregistered: "На выбранных выходах APO не зарегистрирован",
      unmatched: "Шаблон устройства не совпал ни с одним активным выходом Windows",
      unknown: "Не удалось проверить регистрацию APO на выходах Windows",
    },
    apoPrismShort: "APO",
    apoPrismTooltip: "PrismEQ активен в Equalizer APO. Нажмите, чтобы вернуть Peace",
    apoPrismOffTooltip: "PrismEQ активен в Equalizer APO. Нажмите, чтобы отключить в config.txt",
    apoPeaceShort: "Peace",
    apoPeaceTooltip: "Активен Peace. Нажмите, чтобы переключить на PrismEQ",
    apoInactiveShort: "Подкл. APO",
    apoInactiveTooltip: "PrismEQ не подключён в config.txt. Нажмите, чтобы включить",
    switchThemeToLight: "Светлая тема",
    switchThemeToDark: "Тёмная тема",
    switchLangTooltip: "Switch to English",

    updater: {
      title: "Обновления Prism EQ",
      currentVersion: (version) => `Текущая версия ${version}`,
      available: (version) => `Доступна версия ${version}`,
      checking: "Проверяем наличие обновлений…",
      checkAgain: "Проверить обновления",
      idle: "Проверьте, вышла ли новая версия.",
      current: "У вас установлена актуальная версия.",
      unconfigured: "В этой сборке обновления не настроены.",
      portable: "Для портативной версии установите новый выпуск вручную.",
      releaseNotes: "Что нового",
      noNotes: "Описание выпуска отсутствует.",
      install: "Установить…",
      confirm: (version) => `Скачать и установить версию ${version}? Prism EQ сохранит состояние редактора и перезапустится после установки.`,
      confirmInstall: "Скачать и установить",
      preparing: "Сохраняем изменения эквалайзера…",
      downloading: "Скачиваем обновление…",
      installing: "Запускаем установщик…",
      handedOff: "Установщик запущен. Prism EQ может перезапуститься.",
      checkFailed: "Не удалось проверить обновления",
      prepareFailed: "Не удалось подготовить редактор к перезапуску",
      installFailed: "Не удалось установить обновление",
      eqBusy: "Дождитесь окончания переключения режима Equalizer APO и повторите попытку.",
      sessionSaveFailed: "Не удалось сохранить рабочую сессию. Проверьте доступное место и повторите попытку.",
      retry: "Повторить установку…",
      back: "Назад",
      close: "Закрыть",
      errors: {
        feedUnavailable: "Канал обновлений пока недоступен. Повторите проверку позже.",
        updateCheckFailed: "Проверьте подключение к интернету и повторите попытку.",
        updateDownloadFailed: "Не удалось скачать или проверить пакет. Повторите попытку.",
        updateInstallFailed: "Установщик не запустился. Выполните проверку обновлений и повторите попытку.",
        updateTokenExpired: "Сведения о выпуске устарели. Проверьте обновления снова.",
        updateBusy: "Другая операция обновления ещё выполняется.",
        updateUnavailable: "В этой сборке обновление недоступно.",
        updateInstallLocationChanged: "Место установки изменилось. Перезапустите Prism EQ и проверьте обновления.",
        insecureUpdateUrl: "Сервер вернул адрес пакета без защищённого соединения.",
      },
    },

    saveAsTitle: "Сохранить пресет как",
    saveAsPlaceholder: "Название пресета…",
    cancel: "Отмена",
    savePresetConfirm: "Сохранить",

    pasteModalTitle: "Вставить текст AutoEQ / Squiglink / APO",
    presetNameLabel: "Название пресета",
    presetNamePlaceholder: "Например: Sennheiser HD650 Harman",
    defaultPasteName: "Импорт AutoEQ",
    apoFilterLinesLabel: "Строки фильтров Equalizer APO",
    importEqConfirm: "Импортировать",

    bypassedBadge: "Выкл",
    bandTitle: (index) => `Полоса ${index}`,
    filterTypeLabel: "Тип фильтра",
    channelLabel: "Канал",
    disableBand: "Выключить полосу",
    enableBand: "Включить полосу",
    onShort: "ВКЛ",
    offShort: "ВЫКЛ",
    resetGain: "Сбросить усиление (0 дБ)",
    deleteBand: "Удалить полосу",

    noBandSelected: "Нет полосы",
    bypassBandTooltip: "Выключить полосу",
    enableBandTooltip: "Включить полосу",
    targetChannelTooltip: "Канал",
    otherFilterTypeLabel: "Ещё",
    freqShort: "Гц",
    gainShort: "дБ",
    qLabel: "Q",
    addBandTooltip: "Добавить полосу",
    addBand: "Полоса",
    deleteBandTooltip: "Удалить выбранную полосу (Delete)",
    viewModeEq: "EQ",
    viewModeFr: "FR",
    viewModeTooltip: "Режим графика: EQ (±дБ) / FR (Squiglink 30–85 дБ)",
    nodeStemsTooltip: "Показать / скрыть ножки узлов к кривой",
    dbScaleTooltip: "Шкала дБ",
    hzUnit: "Гц",
    khzUnit: "кГц",
    dbUnit: "дБ",

    tabBands: "Полосы",
    tabTarget: "Таргет",
    tabPreview: "Конфиг APO",
    tabCommands: "Команды APO",
    expandDrawer: "Развернуть панель",
    collapseDrawer: "Свернуть панель",
    resizeBands: "Изменить высоту таблицы полос",

    targetCurveLabel: "Целевая кривая",
    useShelvesLabel: "Использовать полки (LSC / HSC)",
    bandCountLabel: "Полос",
    fitRangeLabel: "Диапазон",
    fitRequiresFr: "Загрузите FR наушников",
    toastFitRequiresFr: "Для абсолютного таргета сначала загрузите FR-замер наушников (.txt)",
    fitEqBtn: "Подогнать EQ",
    fitDestination: "Куда поместить результат",
    fitDestinationCurrent: (slot) => `Текущий слот ${slot}`,
    fitDestinationOther: (slot) => `В слот ${slot} без переключения`,
    headphoneFrLabel: "Измерение наушников (FR .txt)",
    loadFrFileBtn: "Загрузить FR (.txt)",
    pasteFrBtn: "Вставить FR",
    clearFrBtn: "Очистить",
    noFrLoadedHint: "Загрузите FR-файл наушников со Squiglink для авто-подгона к таргету",
    frLoadedSummary: (count) => `Загружено точек: ${count}`,
    fitRmseLabel: (rmse) => `Отклонение: ${rmse.toFixed(1)} дБ`,
    frModalTitle: "Измерение наушников (FR .txt)",
    frModalSubtitle: "Вставьте текст АЧХ из Squiglink, AutoEQ или REW (частота и дБ)",
    frModalPlaceholder: "# Freq SPL\n20 78.4\n100 82.1\n1000 80.0\n8000 76.5",
    frApplyConfirm: "Загрузить FR",
    canvasTargetCorrectionSuffix: "коррекция",
    frLegendEqNoFr: "EQ (от 60 дБ)",
    frLegendPastedName: "Измерение FR",
    targets: {
      none: "Нет",
      harman_oe_2018: "Harman OE 2018",
      harman_ie_2019: "Harman IE 2019v2",
      jm1_tilt: "JM-1 (Meta)",
      ief_neutral: "IEF Neutral 2023",
      df_tilt: "Diffuse Field",
      warm_tilt: "Тёплый (-1 dB/oct)",
      bright_tilt: "Светлый (+0.8 dB/oct)",
    },

    activeBandsSummary: (active, total) => `Активно: ${active} из ${total}`,
    flattenAll: "Сбросить усиления",
    colIndex: "#",
    colOn: "Вкл",
    colType: "Тип",
    colChannel: "Канал",
    colFreq: "Частота (Гц)",
    colGain: "Усиление (дБ)",
    colQ: "Q",
    colDel: "",

    previewSubtitle: "Итоговый файл prism_eq.txt для Equalizer APO",
    copyBtn: "Копировать",
    copiedBtn: "Скопировано",
    generatingPreview: "# Формирование конфигурации Equalizer APO…",

    snippetsLabel: "Шаблоны:",
    snippetCrossfeed: "Кроссфид",
    snippetReverseStereo: "Инверсия стерео",
    snippetDelay50: "Задержка 50 мс",
    snippetPreMix: "Stage: pre-mix",
    snippetPostMix: "Stage: post-mix",
    preEqCommandsLabel: "Команды до EQ",
    postEqCommandsLabel: "Команды после EQ",
    preEqPlaceholder: "Stage: pre-mix",
    postEqPlaceholder: "Copy: L=0.8*L+0.2*R R=0.8*R+0.2*L",

    toastMaxBands: "Достигнут лимит в 32 полосы.",
    toastFlattened: "Усиления всех полос сброшены в 0 дБ",
    toastCopiedAtoB: "Скопировано A → B",
    toastCopiedBtoA: "Скопировано B → A",
    toastSaved: (name) => `Сохранено: «${name}»`,
    toastSaveFailed: (err) => `Ошибка сохранения: ${err}`,
    toastSavedAs: (name) => `Сохранено как «${name}»`,
    toastSaveAsFailed: (err) => `Ошибка сохранения: ${err}`,
    toastLoaded: (name) => `Загружено: «${name}»`,
    toastLoadFailed: (err) => `Ошибка загрузки: ${err}`,
    toastDeleted: (name) => `Удалено: «${name}»`,
    toastDeleteFailed: (err) => `Ошибка удаления: ${err}`,
    toastImported: (name, count) => `Импортировано «${name}» (полос: ${count})`,
    toastImportFailed: (err) => `Ошибка импорта: ${err}`,
    toastParseFailed: (err) => `Ошибка разбора: ${err}`,
    toastExported: "Экспортировано в Equalizer APO (.txt)",
    toastExportFailed: (err) => `Ошибка экспорта: ${err}`,
    toastApoSwitchedPrism: "Equalizer APO переключён на PrismEQ",
    toastApoSwitchedPeace: "Equalizer APO возвращён на Peace",
    toastApoDisabled: "PrismEQ отключён в config.txt",
    toastApoSwitchFailed: (err) => `Ошибка переключения APO: ${err}`,
    toastApplyFailed: (err) => `Не удалось применить EQ: ${err}`,
    toastFitRangeInvalid: "Выбранный диапазон не пересекается с доступным диапазоном частот",
    confirmDeletePreset: (name) => `Удалить пресет «${name}»?`,
    loadingSession: "Загрузка сессии…",
    pendingApply: "Изменения ещё не применены к Equalizer APO",
    retryApply: "Применить",
    apoOtherProcessing: "Equalizer APO также выполняет другие правила из config.txt",
    extraDspHint: "График и автопреамп учитывают полосы EQ. Дополнительные команды APO влияют на звук отдельно.",
    toastFitted: (count, rmse) => `Подогнано ${count} полос (откл. ${rmse.toFixed(1)} дБ)`,
    toastTargetSelectFirst: "Выберите целевую кривую или загрузите FR",
    toastFrLoaded: (count) => `Загружено измерение FR (точек: ${count})`,
    toastFrInvalid: "Не удалось распознать FR (нужно минимум 2 строки «частота дБ»)",
    toastFrCleared: "Измерение наушников очищено",
    toastFrRowError: (line, reason) => `Строка ${line}. ${reason}`,
    frDiagnosticReasons: {
      ambiguousComma: "Неоднозначные запятые. Отделите колонки табуляцией, точкой с запятой или используйте кавычки в CSV.",
      malformedRow: "Ожидаются числовые колонки частоты и уровня.",
      invalidFrequency: "Частота должна быть больше 0 Гц.",
    },
    frPreview: "Предпросмотр FR",
    frPreviewBack: "К тексту",
    frPreviewRange: (min, max) => `${min.toLocaleString("ru-RU")}–${max.toLocaleString("ru-RU")} Гц`,
    frPreviewLevels: (min, max) => `${min.toFixed(1)}–${max.toFixed(1)} дБ после нормализации`,
    toastFittedInOtherSlot: (slot) => `Подгонка сохранена в слот ${slot}. Активный слот продолжает играть.`,
    toastFrReadFailed: (err) => `Не удалось прочитать файл FR: ${err}`,

    filters: {
      PK: { label: "Пик (PK)", short: "Пик" },
      LSC: { label: "НЧ-полка Q (LSC)", short: "НЧ-полка Q" },
      HSC: { label: "ВЧ-полка Q (HSC)", short: "ВЧ-полка Q" },
      LS: { label: "НЧ-полка (LS)", short: "НЧ-полка" },
      HS: { label: "ВЧ-полка (HS)", short: "ВЧ-полка" },
      LPQ: { label: "ФНЧ Q (LPQ)", short: "ФНЧ Q" },
      HPQ: { label: "ФВЧ Q (HPQ)", short: "ФВЧ Q" },
      LP: { label: "ФНЧ (LP)", short: "ФНЧ" },
      HP: { label: "ФВЧ (HP)", short: "ФВЧ" },
      BP: { label: "Полосовой (BP)", short: "Полосовой" },
      NO: { label: "Режектор (NO)", short: "Режектор" },
      AP: { label: "Фазовый (AP)", short: "Фазовый" },
    },
    channels: {
      all: { label: "Все", short: "Все" },
      L: { label: "L", short: "L" },
      R: { label: "R", short: "R" },
      C: { label: "C", short: "C" },
      SUB: { label: "SUB", short: "SUB" },
      RL: { label: "RL", short: "RL" },
      RR: { label: "RR", short: "RR" },
      SL: { label: "SL", short: "SL" },
      SR: { label: "SR", short: "SR" },
    },
  },

  en: {
    toggleSidebarTooltip: "Toggle presets sidebar",
    searchPresetsPlaceholder: "Search…",
    noMatchingPresets: "No presets found",
    deletePresetTooltip: "Delete preset",
    save: "Save",
    saveTooltip: "Save current preset",
    saveAsTooltip: "Save As…",
    importBtn: "Import",
    importTooltip: "Import .peace or .txt file",
    pasteBtn: "Paste",
    pasteTooltip: "Paste AutoEQ / Squiglink / APO text",
    exportTooltip: "Export Equalizer APO (.txt)",
    unsavedChanges: "Unsaved changes",

    powerOn: "On",
    powerOff: "Off",
    powerTooltip: "Toggle EQ Power / Bypass (Space)",
    deviceLabel: "Device",
    allDevices: "All Devices",
    preampLabel: "Preamp",
    autoClip: "Auto",
    autoClipTooltip: "Auto-adjust preamp to prevent clipping",
    copyAtoB: "Copy A → B",
    copyBtoA: "Copy B → A",
    abToggleTooltip: "Toggle A ↔ B (Right-click to copy)",
    undoTooltip: "Undo (Ctrl+Z)",
    redoTooltip: "Redo (Ctrl+Y)",
    apoNotFound: "APO missing",
    apoStatusUnknown: "APO status unavailable",
    apoRouteLabel: "Configuration selected in config.txt",
    apoRouteConflict: "Conflict",
    apoRouteOff: "Off",
    connectPrism: "Connect Prism",
    apoEndpointStatus: {
      registered: "APO is registered on the selected output",
      disabled: "Windows audio enhancements are disabled on the selected output",
      unregistered: "APO is not registered on any selected output",
      unmatched: "The device pattern matched no active Windows output",
      unknown: "Windows output registration could not be checked",
    },
    apoPrismShort: "APO",
    apoPrismTooltip: "PrismEQ is active in Equalizer APO. Click to switch back to Peace",
    apoPrismOffTooltip: "PrismEQ is active in Equalizer APO. Click to disconnect from config.txt",
    apoPeaceShort: "Peace",
    apoPeaceTooltip: "Peace is active. Click to switch to PrismEQ",
    apoInactiveShort: "Link APO",
    apoInactiveTooltip: "PrismEQ is not active in config.txt. Click to enable",
    switchThemeToLight: "Light theme",
    switchThemeToDark: "Dark theme",
    switchLangTooltip: "Переключить на русский",

    updater: {
      title: "Prism EQ updates",
      currentVersion: (version) => `Current version ${version}`,
      available: (version) => `Version ${version} is available`,
      checking: "Checking for updates…",
      checkAgain: "Check for updates",
      idle: "Check whether a new version is available.",
      current: "You’re running the latest version.",
      unconfigured: "Updates are unavailable in this build.",
      portable: "Install new releases manually for the portable version.",
      releaseNotes: "Release notes",
      noNotes: "This release has no notes.",
      install: "Install…",
      confirm: (version) => `Download and install version ${version}? Prism EQ will save the editor session and restart after installation.`,
      confirmInstall: "Download and install",
      preparing: "Saving equalizer changes…",
      downloading: "Downloading update…",
      installing: "Starting installer…",
      handedOff: "The installer started. Prism EQ may restart.",
      checkFailed: "Couldn’t check for updates",
      prepareFailed: "Couldn’t prepare the editor to restart",
      installFailed: "Couldn’t install the update",
      eqBusy: "Wait for Equalizer APO to finish switching modes, then try again.",
      sessionSaveFailed: "The editor session couldn’t be saved. Check available storage and try again.",
      retry: "Retry installation…",
      back: "Back",
      close: "Close",
      errors: {
        feedUnavailable: "The update feed is unavailable. Try checking again later.",
        updateCheckFailed: "Check your internet connection and try again.",
        updateDownloadFailed: "The package couldn’t be downloaded or verified. Try again.",
        updateInstallFailed: "The installer couldn’t start. Check for updates and try again.",
        updateTokenExpired: "The release information expired. Check for updates again.",
        updateBusy: "Another update operation is still running.",
        updateUnavailable: "Updating is unavailable in this build.",
        updateInstallLocationChanged: "The installation location changed. Restart Prism EQ and check for updates.",
        insecureUpdateUrl: "The server returned a package URL without a secure connection.",
      },
    },

    saveAsTitle: "Save Preset As",
    saveAsPlaceholder: "Preset name…",
    cancel: "Cancel",
    savePresetConfirm: "Save",

    pasteModalTitle: "Paste AutoEQ / Squiglink / APO Text",
    presetNameLabel: "Preset Name",
    presetNamePlaceholder: "e.g. Sennheiser HD650 Harman",
    defaultPasteName: "AutoEQ Import",
    apoFilterLinesLabel: "Equalizer APO Filter Lines",
    importEqConfirm: "Import",

    bypassedBadge: "Off",
    bandTitle: (index) => `Band ${index}`,
    filterTypeLabel: "Filter Type",
    channelLabel: "Channel",
    disableBand: "Disable Band",
    enableBand: "Enable Band",
    onShort: "ON",
    offShort: "OFF",
    resetGain: "Reset Gain to 0 dB",
    deleteBand: "Delete Band",

    noBandSelected: "No band",
    bypassBandTooltip: "Bypass band",
    enableBandTooltip: "Enable band",
    targetChannelTooltip: "Channel",
    otherFilterTypeLabel: "More",
    freqShort: "Hz",
    gainShort: "dB",
    qLabel: "Q",
    addBandTooltip: "Add band",
    addBand: "Band",
    deleteBandTooltip: "Delete selected band (Delete)",
    viewModeEq: "EQ",
    viewModeFr: "FR",
    viewModeTooltip: "Graph mode: EQ (±dB) / FR (Squiglink 30–85 dB)",
    nodeStemsTooltip: "Show / hide node-to-curve stems",
    dbScaleTooltip: "dB Scale",
    hzUnit: "Hz",
    khzUnit: "kHz",
    dbUnit: "dB",

    tabBands: "Bands",
    tabTarget: "Target",
    tabPreview: "APO Config",
    tabCommands: "APO Commands",
    expandDrawer: "Expand drawer",
    collapseDrawer: "Collapse drawer",
    resizeBands: "Resize the bands table",

    targetCurveLabel: "Target Curve",
    useShelvesLabel: "Use shelves (LSC / HSC)",
    bandCountLabel: "Bands",
    fitRangeLabel: "Range",
    fitRequiresFr: "Load headphone FR first",
    toastFitRequiresFr: "Load a headphone FR measurement (.txt) before fitting to an absolute target",
    fitEqBtn: "Fit EQ",
    fitDestination: "Fit destination",
    fitDestinationCurrent: (slot) => `Current slot ${slot}`,
    fitDestinationOther: (slot) => `Slot ${slot} without switching`,
    headphoneFrLabel: "Headphone Measurement (FR .txt)",
    loadFrFileBtn: "Load FR (.txt)",
    pasteFrBtn: "Paste FR",
    clearFrBtn: "Clear",
    noFrLoadedHint: "Load a Squiglink headphone FR (.txt) to AutoEQ to this target",
    frLoadedSummary: (count) => `${count} FR points loaded`,
    fitRmseLabel: (rmse) => `RMSE: ${rmse.toFixed(1)} dB`,
    frModalTitle: "Headphone Measurement (FR .txt)",
    frModalSubtitle: "Paste Squiglink, AutoEQ, or REW frequency response (freq dB)",
    frModalPlaceholder: "# Freq SPL\n20 78.4\n100 82.1\n1000 80.0\n8000 76.5",
    frApplyConfirm: "Load FR",
    canvasTargetCorrectionSuffix: "correction",
    frLegendEqNoFr: "EQ (from 60 dB)",
    frLegendPastedName: "Measured FR",
    targets: {
      none: "None",
      harman_oe_2018: "Harman OE 2018",
      harman_ie_2019: "Harman IE 2019v2",
      jm1_tilt: "JM-1 (Meta)",
      ief_neutral: "IEF Neutral 2023",
      df_tilt: "Diffuse Field",
      warm_tilt: "Warm (-1 dB/oct)",
      bright_tilt: "Bright (+0.8 dB/oct)",
    },

    activeBandsSummary: (active, total) => `${active} / ${total} active`,
    flattenAll: "Flatten All",
    colIndex: "#",
    colOn: "On",
    colType: "Type",
    colChannel: "Ch",
    colFreq: "Freq (Hz)",
    colGain: "Gain (dB)",
    colQ: "Q",
    colDel: "",

    previewSubtitle: "Live prism_eq.txt written to Equalizer APO",
    copyBtn: "Copy",
    copiedBtn: "Copied",
    generatingPreview: "# Generating Equalizer APO preview…",

    snippetsLabel: "Snippets:",
    snippetCrossfeed: "Crossfeed",
    snippetReverseStereo: "Reverse Stereo",
    snippetDelay50: "Delay 50ms",
    snippetPreMix: "Stage: pre-mix",
    snippetPostMix: "Stage: post-mix",
    preEqCommandsLabel: "Pre-EQ Commands",
    postEqCommandsLabel: "Post-EQ Commands",
    preEqPlaceholder: "Stage: pre-mix",
    postEqPlaceholder: "Copy: L=0.8*L+0.2*R R=0.8*R+0.2*L",

    toastMaxBands: "Maximum of 32 bands reached.",
    toastFlattened: "Flattened all band gains to 0 dB",
    toastCopiedAtoB: "Copied A → B",
    toastCopiedBtoA: "Copied B → A",
    toastSaved: (name) => `Saved "${name}"`,
    toastSaveFailed: (err) => `Save failed: ${err}`,
    toastSavedAs: (name) => `Saved as "${name}"`,
    toastSaveAsFailed: (err) => `Save As failed: ${err}`,
    toastLoaded: (name) => `Loaded "${name}"`,
    toastLoadFailed: (err) => `Failed to load preset: ${err}`,
    toastDeleted: (name) => `Deleted "${name}"`,
    toastDeleteFailed: (err) => `Delete failed: ${err}`,
    toastImported: (name, count) => `Imported "${name}" (${count} bands)`,
    toastImportFailed: (err) => `Import failed: ${err}`,
    toastParseFailed: (err) => `Parse failed: ${err}`,
    toastExported: "Exported Equalizer APO (.txt)",
    toastExportFailed: (err) => `Export failed: ${err}`,
    toastApoSwitchedPrism: "Equalizer APO switched to PrismEQ",
    toastApoSwitchedPeace: "Equalizer APO restored to Peace",
    toastApoDisabled: "PrismEQ disconnected from config.txt",
    toastApoSwitchFailed: (err) => `Failed to switch APO mode: ${err}`,
    toastApplyFailed: (err) => `Could not apply EQ: ${err}`,
    toastFitRangeInvalid: "The selected range does not overlap the available frequencies",
    confirmDeletePreset: (name) => `Delete preset “${name}”?`,
    loadingSession: "Loading session…",
    pendingApply: "Equalizer APO has not applied these changes yet",
    retryApply: "Apply",
    apoOtherProcessing: "Equalizer APO is also processing other rules from config.txt",
    extraDspHint: "The graph and Auto-Preamp account for EQ bands. Extra APO commands also affect playback.",
    toastFitted: (count, rmse) => `Fitted ${count} bands (RMSE ${rmse.toFixed(1)} dB)`,
    toastTargetSelectFirst: "Select a target curve or load an FR measurement first",
    toastFrLoaded: (count) => `Loaded headphone FR (${count} points)`,
    toastFrInvalid: "Could not parse FR points (need at least 2 'freq dB' lines)",
    toastFrCleared: "Headphone measurement cleared",
    toastFrRowError: (line, reason) => `Line ${line}. ${reason}`,
    frDiagnosticReasons: {
      ambiguousComma: "Ambiguous commas. Separate columns with a tab or semicolon, or quote the CSV fields.",
      malformedRow: "Expected numeric frequency and level columns.",
      invalidFrequency: "Frequency must be greater than 0 Hz.",
    },
    frPreview: "Preview FR",
    frPreviewBack: "Back to text",
    frPreviewRange: (min, max) => `${min.toLocaleString("en-US")}–${max.toLocaleString("en-US")} Hz`,
    frPreviewLevels: (min, max) => `${min.toFixed(1)}–${max.toFixed(1)} dB after normalization`,
    toastFittedInOtherSlot: (slot) => `Fit saved to slot ${slot}. The active slot remains in use.`,
    toastFrReadFailed: (err) => `Failed to read FR file: ${err}`,

    filters: {
      PK: { label: "Peak (PK)", short: "Peak" },
      LSC: { label: "Low Shelf Q (LSC)", short: "Low Shelf Q" },
      HSC: { label: "High Shelf Q (HSC)", short: "High Shelf Q" },
      LS: { label: "Low Shelf (LS)", short: "Low Shelf" },
      HS: { label: "High Shelf (HS)", short: "High Shelf" },
      LPQ: { label: "Low Pass Q (LPQ)", short: "Low Pass Q" },
      HPQ: { label: "High Pass Q (HPQ)", short: "High Pass Q" },
      LP: { label: "Low Pass (LP)", short: "Low Pass" },
      HP: { label: "High Pass (HP)", short: "High Pass" },
      BP: { label: "Band Pass (BP)", short: "Band Pass" },
      NO: { label: "Notch (NO)", short: "Notch" },
      AP: { label: "All Pass (AP)", short: "All Pass" },
    },
    channels: {
      all: { label: "All", short: "All" },
      L: { label: "L", short: "L" },
      R: { label: "R", short: "R" },
      C: { label: "C", short: "C" },
      SUB: { label: "SUB", short: "SUB" },
      RL: { label: "RL", short: "RL" },
      RR: { label: "RR", short: "RR" },
      SL: { label: "SL", short: "SL" },
      SR: { label: "SR", short: "SR" },
    },
  },
};
