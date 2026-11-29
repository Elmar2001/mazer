import { create } from "zustand";
import {
  createJSONStorage,
  persist,
  type StateStorage,
} from "zustand/middleware";

import {
  generatorPlugins,
  type GeneratorPluginId,
} from "@/core/plugins/generators";
import { solverPlugins, type SolverPluginId } from "@/core/plugins/solvers";
import type { MazeTopology } from "@/core/plugins/pluginMetadata";
import type { MazeMetrics, MazePhase } from "@/engine/types";
import {
  clampCellSize,
  clampGridHeight,
  clampGridSizeByCells,
  clampGridWidth,
  clampSpeed,
} from "@/config/limits";
import { DEFAULT_COLOR_THEME, type ColorTheme } from "@/render/colorPresets";

export interface MazeSettings {
  generatorId: GeneratorPluginId;
  topologyFilter: "all" | MazeTopology;
  solverId: SolverPluginId;
  solverBId: SolverPluginId;
  generatorParams: Record<string, number | string | boolean>;
  solverParams: Record<string, number | string | boolean>;
  battleMode: boolean;
  speed: number;
  gridWidth: number;
  gridHeight: number;
  cellSize: number;
  seed: string;
  showVisited: boolean;
  showFrontier: boolean;
  showPath: boolean;
  colorTheme: ColorTheme;
  wallThickness: number;
  showWallShadow: boolean;
  showCellInset: boolean;
}

export interface MazeUI {
  sidebarCollapsed: boolean;
  showMetricsHud: boolean;
  showTraceHud: boolean;
  metricsExpanded: boolean;
  /** Scale the maze down so it fits the stage (no scrolling). */
  fitToView: boolean;
}

export interface MazeRuntime {
  phase: MazePhase;
  paused: boolean;
  metrics: MazeMetrics;
  generatorActiveLine: number | null;
  solverActiveLine: number | null;
  solverBActiveLine: number | null;
  error: string | null;
}

interface MazeStore {
  settings: MazeSettings;
  runtime: MazeRuntime;
  ui: MazeUI;
  setGeneratorId: (id: GeneratorPluginId) => void;
  setTopologyFilter: (topology: "all" | MazeTopology) => void;
  setSolverId: (id: SolverPluginId) => void;
  setSolverBId: (id: SolverPluginId) => void;
  setGeneratorParams: (
    params: Record<string, number | string | boolean>,
  ) => void;
  setSolverParams: (
    params: Record<string, number | string | boolean>,
  ) => void;
  setBattleMode: (value: boolean) => void;
  setSpeed: (value: number) => void;
  setGridWidth: (value: number) => void;
  setGridHeight: (value: number) => void;
  setCellSize: (value: number) => void;
  setSeed: (seed: string) => void;
  randomizeSeed: () => string;
  setShowVisited: (value: boolean) => void;
  setShowFrontier: (value: boolean) => void;
  setShowPath: (value: boolean) => void;
  setColorTheme: (theme: ColorTheme) => void;
  setColorProperty: (key: keyof ColorTheme, value: string) => void;
  setWallThickness: (value: number) => void;
  setShowWallShadow: (value: boolean) => void;
  setShowCellInset: (value: boolean) => void;
  setRuntimeSnapshot: (snapshot: Partial<MazeRuntime>) => void;
  setError: (message: string) => void;
  clearError: () => void;
  resetRuntime: () => void;
  resetSettings: () => void;
  setSidebarCollapsed: (value: boolean) => void;
  toggleSidebar: () => void;
  toggleMetricsHud: () => void;
  toggleTraceHud: () => void;
  toggleMetricsExpanded: () => void;
  toggleFitToView: () => void;
}

export const DEFAULT_METRICS: MazeMetrics = {
  stepCount: 0,
  visitedCount: 0,
  frontierSize: 0,
  pathLength: 0,
  elapsedMs: 0,
  computeMs: 0,
  engineUtilizationPct: 0,
  actualStepsPerSec: 0,
  patchCount: 0,
  dirtyCellCount: 0,
  avgPatchesPerStep: 0,
  avgDirtyCellsPerStep: 0,
  graph: null,
  battle: null,
};

export const DEFAULT_SETTINGS: MazeSettings = {
  generatorId: "dfs-backtracker",
  topologyFilter: "all",
  solverId: "bfs",
  solverBId: "astar",
  generatorParams: {},
  solverParams: {},
  battleMode: false,
  speed: 60,
  gridWidth: 40,
  gridHeight: 25,
  cellSize: 16,
  seed: "mazer",
  showVisited: false,
  showFrontier: false,
  showPath: true,
  colorTheme: { ...DEFAULT_COLOR_THEME },
  wallThickness: 0.1,
  showWallShadow: true,
  showCellInset: true,
};

const DEFAULT_RUNTIME: MazeRuntime = {
  phase: "Idle",
  paused: true,
  metrics: { ...DEFAULT_METRICS },
  generatorActiveLine: null,
  solverActiveLine: null,
  solverBActiveLine: null,
  error: null,
};

const DEFAULT_UI: MazeUI = {
  sidebarCollapsed: false,
  showMetricsHud: true,
  showTraceHud: true,
  metricsExpanded: false,
  fitToView: true,
};

export const SETTINGS_STORAGE_KEY = "mazer:settings";
const SETTINGS_STORAGE_VERSION = 1;
const MAX_SEED_LENGTH = 64;

const SEED_WORDS = [
  "amber",
  "basalt",
  "cobalt",
  "ember",
  "frost",
  "garnet",
  "lunar",
  "onyx",
  "quartz",
  "solar",
  "tidal",
  "velvet",
  "willow",
  "zephyr",
] as const;

/** A short, readable seed such as "cobalt-417". */
export function createRandomSeed(random: () => number = Math.random): string {
  const word = SEED_WORDS[Math.floor(random() * SEED_WORDS.length)] ?? "maze";
  const number = Math.floor(random() * 900) + 100;
  return `${word}-${number}`;
}

const GENERATOR_IDS = new Set<string>(generatorPlugins.map((plugin) => plugin.id));
const SOLVER_IDS = new Set<string>(solverPlugins.map((plugin) => plugin.id));
const TOPOLOGY_FILTERS = new Set<string>(["all", "perfect-planar", "loopy-planar", "weave"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function pickFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function sanitizeParams(value: unknown): Record<string, number | string | boolean> {
  if (!isRecord(value)) {
    return {};
  }

  const result: Record<string, number | string | boolean> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (
      typeof entry === "boolean" ||
      typeof entry === "string" ||
      (typeof entry === "number" && Number.isFinite(entry))
    ) {
      result[key] = entry;
    }
  }
  return result;
}

function sanitizeColorTheme(value: unknown): ColorTheme {
  const theme: ColorTheme = { ...DEFAULT_COLOR_THEME };
  if (!isRecord(value)) {
    return theme;
  }

  for (const key of Object.keys(theme) as Array<keyof ColorTheme>) {
    const entry = value[key];
    if (typeof entry === "string" && entry.length > 0 && entry.length <= 64) {
      theme[key] = entry;
    }
  }
  return theme;
}

/**
 * Validates settings restored from storage (or any untrusted source): unknown
 * plugin ids fall back to the defaults and every number is clamped exactly
 * like the setters do, so a stale or edited entry can never reach the engine.
 */
export function sanitizeSettings(value: unknown): MazeSettings {
  const raw = isRecord(value) ? value : {};
  const defaults = DEFAULT_SETTINGS;

  const generatorId = (
    typeof raw.generatorId === "string" && GENERATOR_IDS.has(raw.generatorId)
      ? raw.generatorId
      : defaults.generatorId
  ) as GeneratorPluginId;
  const solverId = (
    typeof raw.solverId === "string" && SOLVER_IDS.has(raw.solverId)
      ? raw.solverId
      : defaults.solverId
  ) as SolverPluginId;
  const solverBId = (
    typeof raw.solverBId === "string" && SOLVER_IDS.has(raw.solverBId)
      ? raw.solverBId
      : defaults.solverBId
  ) as SolverPluginId;
  const topologyFilter = (
    typeof raw.topologyFilter === "string" && TOPOLOGY_FILTERS.has(raw.topologyFilter)
      ? raw.topologyFilter
      : defaults.topologyFilter
  ) as MazeSettings["topologyFilter"];

  const size = clampGridSizeByCells(
    pickFiniteNumber(raw.gridWidth, defaults.gridWidth),
    pickFiniteNumber(raw.gridHeight, defaults.gridHeight),
  );
  const cellSize = clampCellSize(
    pickFiniteNumber(raw.cellSize, defaults.cellSize),
    size.width,
    size.height,
  );
  const gridWidth = clampGridWidth(size.width, size.height, cellSize);
  const gridHeight = clampGridHeight(size.height, gridWidth, cellSize);
  const seed =
    typeof raw.seed === "string" ? raw.seed.slice(0, MAX_SEED_LENGTH) : defaults.seed;

  return {
    generatorId,
    topologyFilter,
    solverId,
    solverBId,
    generatorParams: sanitizeParams(raw.generatorParams),
    solverParams: sanitizeParams(raw.solverParams),
    battleMode: pickBoolean(raw.battleMode, defaults.battleMode),
    speed: clampSpeed(pickFiniteNumber(raw.speed, defaults.speed)),
    gridWidth,
    gridHeight,
    cellSize,
    seed,
    showVisited: pickBoolean(raw.showVisited, defaults.showVisited),
    showFrontier: pickBoolean(raw.showFrontier, defaults.showFrontier),
    showPath: pickBoolean(raw.showPath, defaults.showPath),
    colorTheme: sanitizeColorTheme(raw.colorTheme),
    wallThickness: clampWallThickness(
      pickFiniteNumber(raw.wallThickness, defaults.wallThickness),
    ),
    showWallShadow: pickBoolean(raw.showWallShadow, defaults.showWallShadow),
    showCellInset: pickBoolean(raw.showCellInset, defaults.showCellInset),
  };
}

export function sanitizeUi(value: unknown): MazeUI {
  const raw = isRecord(value) ? value : {};
  return {
    sidebarCollapsed: pickBoolean(raw.sidebarCollapsed, DEFAULT_UI.sidebarCollapsed),
    showMetricsHud: pickBoolean(raw.showMetricsHud, DEFAULT_UI.showMetricsHud),
    showTraceHud: pickBoolean(raw.showTraceHud, DEFAULT_UI.showTraceHud),
    metricsExpanded: pickBoolean(raw.metricsExpanded, DEFAULT_UI.metricsExpanded),
    fitToView: pickBoolean(raw.fitToView, DEFAULT_UI.fitToView),
  };
}

function clampWallThickness(value: number): number {
  return Math.max(0.02, Math.min(0.3, value));
}

/**
 * localStorage adapter that is inert on the server / in tests and refuses to
 * write until persisted settings have been restored. zustand's persist
 * middleware writes on every update; without the gate, effects that run
 * before hydration (e.g. parameter normalization) would overwrite the saved
 * settings with defaults.
 */
let persistenceEnabled = false;

const settingsStorage: StateStorage = {
  getItem: (name) => {
    if (typeof window === "undefined") {
      return null;
    }
    try {
      return window.localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    if (!persistenceEnabled || typeof window === "undefined") {
      return;
    }
    try {
      window.localStorage.setItem(name, value);
    } catch {
      // Storage full or blocked (private mode): keep working in memory.
    }
  },
  removeItem: (name) => {
    if (typeof window === "undefined") {
      return;
    }
    try {
      window.localStorage.removeItem(name);
    } catch {
      // Ignore blocked storage.
    }
  },
};

export const useMazeStore = create<MazeStore>()(
  persist(
    (set, get) => ({
      settings: { ...DEFAULT_SETTINGS },
      runtime: { ...DEFAULT_RUNTIME },
      ui: { ...DEFAULT_UI },
      setGeneratorId: (id) =>
        set((state) => ({
          settings: {
            ...state.settings,
            generatorId: id,
          },
        })),
      setTopologyFilter: (topology) =>
        set((state) => ({
          settings: {
            ...state.settings,
            topologyFilter: topology,
          },
        })),
      setSolverId: (id) =>
        set((state) => ({
          settings: {
            ...state.settings,
            solverId: id,
          },
        })),
      setSolverBId: (id) =>
        set((state) => ({
          settings: {
            ...state.settings,
            solverBId: id,
          },
        })),
      setGeneratorParams: (params) =>
        set((state) => ({
          settings: {
            ...state.settings,
            generatorParams: { ...params },
          },
        })),
      setSolverParams: (params) =>
        set((state) => ({
          settings: {
            ...state.settings,
            solverParams: { ...params },
          },
        })),
      setBattleMode: (value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            battleMode: value,
          },
        })),
      setSpeed: (value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            speed: clampSpeed(value),
          },
        })),
      setGridWidth: (value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            gridWidth: clampGridWidth(
              value,
              state.settings.gridHeight,
              state.settings.cellSize,
            ),
          },
        })),
      setGridHeight: (value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            gridHeight: clampGridHeight(
              value,
              state.settings.gridWidth,
              state.settings.cellSize,
            ),
          },
        })),
      setCellSize: (value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            cellSize: clampCellSize(
              value,
              state.settings.gridWidth,
              state.settings.gridHeight,
            ),
          },
        })),
      setSeed: (seed) =>
        set((state) => ({
          settings: {
            ...state.settings,
            seed: seed.slice(0, MAX_SEED_LENGTH),
          },
        })),
      randomizeSeed: () => {
        let seed = createRandomSeed();
        // Never hand back the seed that is already active.
        while (seed === get().settings.seed) {
          seed = createRandomSeed();
        }
        set((state) => ({ settings: { ...state.settings, seed } }));
        return seed;
      },
      setShowVisited: (value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            showVisited: value,
          },
        })),
      setShowFrontier: (value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            showFrontier: value,
          },
        })),
      setShowPath: (value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            showPath: value,
          },
        })),
      setColorTheme: (theme) =>
        set((state) => ({
          settings: {
            ...state.settings,
            colorTheme: theme,
          },
        })),
      setColorProperty: (key, value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            colorTheme: {
              ...state.settings.colorTheme,
              [key]: value,
            },
          },
        })),
      setWallThickness: (value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            wallThickness: clampWallThickness(value),
          },
        })),
      setShowWallShadow: (value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            showWallShadow: value,
          },
        })),
      setShowCellInset: (value) =>
        set((state) => ({
          settings: {
            ...state.settings,
            showCellInset: value,
          },
        })),
      setRuntimeSnapshot: (snapshot) =>
        set((state) => ({
          runtime: {
            ...state.runtime,
            ...snapshot,
          },
        })),
      setError: (message) =>
        set((state) => ({
          runtime: {
            ...state.runtime,
            error: message,
          },
        })),
      clearError: () =>
        set((state) => ({
          runtime: {
            ...state.runtime,
            error: null,
          },
        })),
      resetRuntime: () =>
        set(() => ({
          runtime: {
            phase: "Idle",
            paused: true,
            metrics: { ...DEFAULT_METRICS },
            generatorActiveLine: null,
            solverActiveLine: null,
            solverBActiveLine: null,
            error: null,
          },
        })),
      resetSettings: () =>
        set(() => ({
          settings: { ...DEFAULT_SETTINGS, colorTheme: { ...DEFAULT_COLOR_THEME } },
        })),
      setSidebarCollapsed: (value) =>
        set((state) => ({
          ui: { ...state.ui, sidebarCollapsed: value },
        })),
      toggleSidebar: () =>
        set((state) => ({
          ui: { ...state.ui, sidebarCollapsed: !state.ui.sidebarCollapsed },
        })),
      toggleMetricsHud: () =>
        set((state) => ({
          ui: { ...state.ui, showMetricsHud: !state.ui.showMetricsHud },
        })),
      toggleTraceHud: () =>
        set((state) => ({
          ui: { ...state.ui, showTraceHud: !state.ui.showTraceHud },
        })),
      toggleMetricsExpanded: () =>
        set((state) => ({
          ui: { ...state.ui, metricsExpanded: !state.ui.metricsExpanded },
        })),
      toggleFitToView: () =>
        set((state) => ({
          ui: { ...state.ui, fitToView: !state.ui.fitToView },
        })),
    }),
    {
      name: SETTINGS_STORAGE_KEY,
      version: SETTINGS_STORAGE_VERSION,
      storage: createJSONStorage(() => settingsStorage),
      // Only user choices persist; runtime state always starts fresh.
      partialize: (state) => ({ settings: state.settings, ui: state.ui }),
      merge: (persisted, current) => {
        const stored = isRecord(persisted) ? persisted : {};
        return {
          ...current,
          settings: sanitizeSettings(stored.settings),
          ui: sanitizeUi(stored.ui),
        };
      },
      // Rehydrated explicitly after mount (see hydrateSettingsFromStorage)
      // so the statically exported HTML and the first client render match.
      skipHydration: true,
    },
  ),
);

/**
 * Restores saved settings (synchronously, localStorage is synchronous) and
 * enables persistence from then on. Returns whether anything was stored.
 */
export function hydrateSettingsFromStorage(): { restored: boolean } {
  const restored = settingsStorage.getItem(SETTINGS_STORAGE_KEY) !== null;
  void useMazeStore.persist.rehydrate();
  persistenceEnabled = true;
  return { restored };
}
