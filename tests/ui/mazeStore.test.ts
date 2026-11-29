import { beforeEach, describe, expect, it } from "vitest";

import {
  CELL_MIN,
  GRID_MIN,
  SPEED_MAX,
  SPEED_MIN,
  getCellSizeMax,
  getGridHeightMax,
  getGridWidthMax,
} from "@/config/limits";
import {
  createRandomSeed,
  DEFAULT_SETTINGS,
  sanitizeSettings,
  sanitizeUi,
  useMazeStore,
} from "@/ui/store/mazeStore";

const INITIAL_STATE = useMazeStore.getState();
const INITIAL_SETTINGS = { ...INITIAL_STATE.settings };
const INITIAL_RUNTIME = { ...INITIAL_STATE.runtime };

beforeEach(() => {
  useMazeStore.setState({
    settings: { ...INITIAL_SETTINGS },
    runtime: { ...INITIAL_RUNTIME },
  });
});

describe("mazeStore defaults", () => {
  it("matches the documented default settings", () => {
    const { settings } = useMazeStore.getState();
    expect(settings.generatorId).toBe("dfs-backtracker");
    expect(settings.solverId).toBe("bfs");
    expect(settings.speed).toBe(60);
    expect(settings.gridWidth).toBe(40);
    expect(settings.gridHeight).toBe(25);
    expect(settings.cellSize).toBe(16);
    expect(settings.seed).toBe("mazer");
  });
});

describe("mazeStore clamp logic", () => {
  it("clamps speed above SPEED_MAX to SPEED_MAX", () => {
    useMazeStore.getState().setSpeed(SPEED_MAX + 5_000);
    expect(useMazeStore.getState().settings.speed).toBe(SPEED_MAX);
  });

  it("clamps speed below SPEED_MIN to SPEED_MIN", () => {
    useMazeStore.getState().setSpeed(-10);
    expect(useMazeStore.getState().settings.speed).toBe(SPEED_MIN);
  });

  it("clamps grid width above the allowed maximum", () => {
    const { gridHeight, cellSize } = useMazeStore.getState().settings;
    const max = getGridWidthMax(gridHeight, cellSize);
    useMazeStore.getState().setGridWidth(99_999);
    expect(useMazeStore.getState().settings.gridWidth).toBe(max);
  });

  it("clamps grid width below GRID_MIN", () => {
    useMazeStore.getState().setGridWidth(0);
    expect(useMazeStore.getState().settings.gridWidth).toBe(GRID_MIN);
  });

  it("clamps grid height above the allowed maximum", () => {
    const { gridWidth, cellSize } = useMazeStore.getState().settings;
    const max = getGridHeightMax(gridWidth, cellSize);
    useMazeStore.getState().setGridHeight(99_999);
    expect(useMazeStore.getState().settings.gridHeight).toBe(max);
  });

  it("clamps cell size below CELL_MIN to CELL_MIN", () => {
    useMazeStore.getState().setCellSize(0);
    expect(useMazeStore.getState().settings.cellSize).toBe(CELL_MIN);
  });

  it("clamps cell size above the allowed maximum", () => {
    const { gridWidth, gridHeight } = useMazeStore.getState().settings;
    const max = getCellSizeMax(gridWidth, gridHeight);
    useMazeStore.getState().setCellSize(9_999);
    expect(useMazeStore.getState().settings.cellSize).toBe(max);
  });
});

describe("mazeStore error actions", () => {
  it("setError stores the message on runtime.error", () => {
    useMazeStore.getState().setError("plugin crashed");
    expect(useMazeStore.getState().runtime.error).toBe("plugin crashed");
  });

  it("clearError resets runtime.error to null", () => {
    useMazeStore.getState().setError("boom");
    useMazeStore.getState().clearError();
    expect(useMazeStore.getState().runtime.error).toBeNull();
  });

  it("resetRuntime clears runtime.error", () => {
    useMazeStore.getState().setError("boom");
    useMazeStore.getState().resetRuntime();
    expect(useMazeStore.getState().runtime.error).toBeNull();
  });
});

describe("mazeStore settings persistence helpers", () => {
  it("sanitizeSettings falls back to defaults for unknown plugin ids", () => {
    const settings = sanitizeSettings({
      generatorId: "no-such-generator",
      solverId: 42,
      solverBId: "dfs",
      topologyFilter: "hexagonal",
    });

    expect(settings.generatorId).toBe(DEFAULT_SETTINGS.generatorId);
    expect(settings.solverId).toBe(DEFAULT_SETTINGS.solverId);
    expect(settings.solverBId).toBe("dfs");
    expect(settings.topologyFilter).toBe("all");
  });

  it("sanitizeSettings clamps sizes and speed exactly like the setters", () => {
    const settings = sanitizeSettings({
      gridWidth: 10_000,
      gridHeight: -5,
      cellSize: Number.NaN,
      speed: 1e9,
      wallThickness: 5,
      seed: "x".repeat(500),
    });

    expect(settings.gridWidth).toBeLessThanOrEqual(getGridWidthMax(settings.gridHeight, settings.cellSize));
    expect(settings.gridHeight).toBe(GRID_MIN);
    expect(settings.cellSize).toBe(DEFAULT_SETTINGS.cellSize);
    expect(settings.speed).toBe(SPEED_MAX);
    expect(settings.wallThickness).toBe(0.3);
    expect(settings.seed.length).toBe(64);
  });

  it("sanitizeSettings keeps only primitive parameters and valid colors", () => {
    const settings = sanitizeSettings({
      generatorParams: { loopDensity: 40, bad: { nested: true }, label: "x", flag: false },
      colorTheme: { wall: "#ffffff", background: 12, pathA: "" },
    });

    expect(settings.generatorParams).toEqual({ loopDensity: 40, label: "x", flag: false });
    expect(settings.colorTheme.wall).toBe("#ffffff");
    expect(settings.colorTheme.background).toBe(DEFAULT_SETTINGS.colorTheme.background);
    expect(settings.colorTheme.pathA).toBe(DEFAULT_SETTINGS.colorTheme.pathA);
  });

  it("sanitizeUi accepts booleans only", () => {
    expect(sanitizeUi({ fitToView: false, sidebarCollapsed: "yes" })).toMatchObject({
      fitToView: false,
      sidebarCollapsed: false,
    });
  });

  it("randomizeSeed produces a new readable seed", () => {
    const before = useMazeStore.getState().settings.seed;
    const seed = useMazeStore.getState().randomizeSeed();

    expect(seed).toMatch(/^[a-z]+-\d{3}$/);
    expect(seed).not.toBe(before);
    expect(useMazeStore.getState().settings.seed).toBe(seed);
  });

  it("createRandomSeed is driven by the supplied random source", () => {
    expect(createRandomSeed(() => 0)).toBe("amber-100");
  });

  it("resetSettings restores every default", () => {
    const store = useMazeStore.getState();
    store.setSpeed(999);
    store.setBattleMode(true);
    store.setColorProperty("wall", "#123456");
    useMazeStore.getState().resetSettings();

    const { settings } = useMazeStore.getState();
    expect(settings.speed).toBe(DEFAULT_SETTINGS.speed);
    expect(settings.battleMode).toBe(false);
    expect(settings.colorTheme.wall).toBe(DEFAULT_SETTINGS.colorTheme.wall);
  });

  it("toggles fit-to-view and sets the sidebar state explicitly", () => {
    const initialFit = useMazeStore.getState().ui.fitToView;
    useMazeStore.getState().toggleFitToView();
    expect(useMazeStore.getState().ui.fitToView).toBe(!initialFit);
    useMazeStore.getState().setSidebarCollapsed(true);
    expect(useMazeStore.getState().ui.sidebarCollapsed).toBe(true);
    useMazeStore.getState().setSidebarCollapsed(false);
    expect(useMazeStore.getState().ui.sidebarCollapsed).toBe(false);
  });
});
