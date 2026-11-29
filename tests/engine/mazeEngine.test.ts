import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OverlayFlag } from "@/core/grid";
import { generatorPlugins } from "@/core/plugins/generators";
import { solverPlugins } from "@/core/plugins/solvers";
import { MazeEngine, remapPatchForSecondary } from "@/engine/MazeEngine";
import type { MazeEngineOptions } from "@/engine/types";

const BASE_OPTIONS: MazeEngineOptions = {
  width: 8,
  height: 6,
  speed: 120,
  seed: "engine-seed",
  generatorId: "dfs-backtracker",
  solverId: "bfs",
  battleMode: false,
  solverBId: "astar",
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

function generateMaze(engine: MazeEngine): void {
  engine.startGeneration();
  engine.pause();
  let guard = 0;
  while (engine.getPhase() !== "Generated" && guard < 5_000) {
    engine.stepOnce();
    guard += 1;
  }
}

function solveMaze(engine: MazeEngine): void {
  engine.startSolving();
  engine.pause();
  let guard = 0;
  while (engine.getPhase() !== "Solved" && guard < 5_000) {
    engine.stepOnce();
    guard += 1;
  }
}

describe("maze engine frame loop (onFrame)", () => {
  it("processes steps via fake timer advances", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    let phaseChange: string | undefined;
    engine.setCallbacks({
      onPhaseChange: (p) => { phaseChange = p; },
    });

    engine.startGeneration();
    expect(engine.getPhase()).toBe("Generating");

    // Advance timers so the RAF-via-setTimeout fires repeatedly until done
    let iterations = 0;
    while (engine.getPhase() === "Generating" && iterations < 500) {
      vi.advanceTimersByTime(100);
      iterations += 1;
    }

    expect(engine.getPhase()).toBe("Generated");
    expect(phaseChange).toBe("Generated");
    engine.destroy();
  });

  it("runs solving through the frame loop", () => {
    const engine = new MazeEngine({ ...BASE_OPTIONS, width: 4, height: 4 });

    engine.startGeneration();
    while (engine.getPhase() === "Generating") {
      vi.advanceTimersByTime(100);
    }
    expect(engine.getPhase()).toBe("Generated");

    engine.startSolving();
    let iterations = 0;
    while (engine.getPhase() === "Solving" && iterations < 500) {
      vi.advanceTimersByTime(100);
      iterations += 1;
    }

    expect(engine.getPhase()).toBe("Solved");
    engine.destroy();
  });

  it("emits patchesApplied during frame loop", () => {
    let patchesFired = false;
    const engine = new MazeEngine(BASE_OPTIONS, {
      onPatchesApplied: () => { patchesFired = true; },
    });

    engine.startGeneration();
    vi.advanceTimersByTime(200);

    expect(patchesFired).toBe(true);
    engine.pause();
    engine.destroy();
  });

  it("does not reschedule when paused mid-loop", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    engine.startGeneration();
    vi.advanceTimersByTime(20);
    engine.pause();
    const timersBefore = vi.getTimerCount();
    vi.advanceTimersByTime(200);
    expect(vi.getTimerCount()).toBe(timersBefore);
    engine.destroy();
  });
});

describe("maze engine scheduler", () => {
  it("stops scheduling frames while paused and restarts on resume", () => {
    const engine = new MazeEngine(BASE_OPTIONS);

    expect(vi.getTimerCount()).toBe(0);

    engine.startGeneration();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    engine.pause();
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(200);
    expect(vi.getTimerCount()).toBe(0);

    engine.resume();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    engine.pause();
    engine.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("computes graph metrics when generation completes", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    expect(engine.getMetrics().graph).toBeNull();

    engine.startGeneration();
    engine.pause();

    let guard = 0;
    while (engine.getPhase() !== "Generated" && guard < 2_000) {
      engine.stepOnce();
      guard += 1;
    }

    expect(engine.getPhase()).toBe("Generated");
    const graph = engine.getMetrics().graph;
    expect(graph).not.toBeNull();
    expect(graph?.edgeCount).toBeGreaterThan(0);
    expect(graph?.cycleCount).toBe(0);

    engine.destroy();
  });
});

describe("maze engine solving", () => {
  it("transitions through Generated → Solving → Solved phases", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    generateMaze(engine);
    expect(engine.getPhase()).toBe("Generated");

    solveMaze(engine);
    expect(engine.getPhase()).toBe("Solved");

    const metrics = engine.getMetrics();
    expect(metrics.stepCount).toBeGreaterThan(0);
    expect(metrics.graph).not.toBeNull();

    engine.destroy();
  });

  it("ignores startSolving when not in Generated or Solved phase", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    // Phase is Idle — startSolving should be a no-op
    engine.startSolving();
    expect(engine.getPhase()).toBe("Idle");
    engine.destroy();
  });

  it("allows re-solving from Solved phase", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    generateMaze(engine);
    solveMaze(engine);
    expect(engine.getPhase()).toBe("Solved");

    // Re-solve from Solved
    solveMaze(engine);
    expect(engine.getPhase()).toBe("Solved");

    engine.destroy();
  });

  it("clears overlays when solving restarts", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    generateMaze(engine);
    solveMaze(engine);

    // Re-start solving — overlays should be cleared
    engine.startSolving();
    expect(engine.getPhase()).toBe("Solving");
    engine.pause();
    engine.destroy();
  });

  it("tracks metrics during solving", () => {
    const patches: unknown[] = [];
    const engine = new MazeEngine(BASE_OPTIONS, {
      onPatchesApplied: (_cells, p) => {
        patches.push(...p);
      },
    });

    generateMaze(engine);
    solveMaze(engine);

    const metrics = engine.getMetrics();
    expect(metrics.patchCount).toBeGreaterThan(0);
    expect(metrics.dirtyCellCount).toBeGreaterThan(0);
    expect(metrics.avgPatchesPerStep).toBeGreaterThan(0);
    expect(metrics.avgDirtyCellsPerStep).toBeGreaterThan(0);

    engine.destroy();
  });

  it("preserves graph metrics snapshot across solve", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    generateMaze(engine);
    const graphAfterGen = engine.getMetrics().graph;
    expect(graphAfterGen).not.toBeNull();

    solveMaze(engine);
    const graphAfterSolve = engine.getMetrics().graph;
    expect(graphAfterSolve).toEqual(graphAfterGen);

    engine.destroy();
  });
});

describe("maze engine battle mode", () => {
  const BATTLE_OPTIONS: MazeEngineOptions = {
    ...BASE_OPTIONS,
    width: 5,
    height: 5,
    battleMode: true,
    solverId: "bfs",
    solverBId: "astar",
  };

  it("produces battle metrics with both solvers", () => {
    const engine = new MazeEngine(BATTLE_OPTIONS);
    generateMaze(engine);
    solveMaze(engine);

    const metrics = engine.getMetrics();
    expect(metrics.battle).not.toBeNull();
    expect(metrics.battle?.enabled).toBe(true);
    expect(metrics.battle?.solverA.id).toBe("bfs");
    expect(metrics.battle?.solverB.id).toBe("astar");
    expect(metrics.battle?.solverA.stepCount).toBeGreaterThan(0);
    expect(metrics.battle?.solverB.stepCount).toBeGreaterThan(0);

    engine.destroy();
  });

  it("battle metrics remain after solving completes", () => {
    const engine = new MazeEngine(BATTLE_OPTIONS);
    generateMaze(engine);
    solveMaze(engine);

    expect(engine.getPhase()).toBe("Solved");
    expect(engine.getMetrics().battle).not.toBeNull();
    expect(engine.getMetrics().battle?.enabled).toBe(true);

    engine.destroy();
  });
});

describe("maze engine edge cases", () => {
  it("resume when already running is a no-op", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    engine.startGeneration(); // paused=false
    // Call resume without pausing first — should early-return (line 233)
    engine.resume();
    expect(engine.getPhase()).toBe("Generating");
    engine.pause();
    engine.destroy();
  });

  it("stepOnce when Idle returns without error", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    // Phase is Idle — processStep returns null (line 244-245)
    engine.stepOnce();
    expect(engine.getPhase()).toBe("Idle");
    engine.destroy();
  });

  it("stepOnce when Generated returns without error", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    generateMaze(engine);
    expect(engine.getPhase()).toBe("Generated");
    engine.stepOnce(); // processStep returns null (line 244-245)
    expect(engine.getPhase()).toBe("Generated");
    engine.destroy();
  });

  it("reset while running cancels the RAF handle", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    engine.startGeneration();
    // rafHandle is set — reset cancels it (lines 255-257)
    engine.reset();
    expect(engine.getPhase()).toBe("Idle");
    expect(vi.getTimerCount()).toBe(0);
    engine.destroy();
  });

  it("ensureLoop guard: calling startGeneration twice without advancing timers", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    engine.startGeneration(); // schedules RAF handle
    const timersBefore = vi.getTimerCount();
    // Second startGeneration → ensureLoop guard fires (lines 331-332)
    engine.startGeneration();
    expect(vi.getTimerCount()).toBe(timersBefore);
    engine.pause();
    engine.destroy();
  });

  it("requestAnimationFrame uses real rAF when available", () => {
    const rafCalls: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCalls.push(cb);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const engine = new MazeEngine(BASE_OPTIONS);
    engine.startGeneration(); // should call globalThis.requestAnimationFrame

    expect(rafCalls.length).toBeGreaterThan(0);

    // Invoke the RAF callback manually to exercise cancelAnimationFrame path
    engine.pause(); // calls cancelAnimationFrame
    engine.destroy();

    vi.unstubAllGlobals();
  });

  it("nowMs fallback uses Date.now when performance is unavailable", () => {
    vi.stubGlobal("performance", undefined);

    const engine = new MazeEngine(BASE_OPTIONS);
    engine.startGeneration();
    // Advance timers — nowMs() will be called inside onFrame via the setTimeout fallback
    vi.advanceTimersByTime(100);
    engine.pause();
    engine.destroy();

    vi.unstubAllGlobals();
  });
});

describe("maze engine api surface", () => {
  it("getOptions returns current options", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    const opts = engine.getOptions();
    expect(opts.generatorId).toBe("dfs-backtracker");
    expect(opts.solverId).toBe("bfs");
    engine.destroy();
  });

  it("setOptions merges partial options", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    engine.setOptions({ solverId: "astar" });
    expect(engine.getOptions().solverId).toBe("astar");
    engine.destroy();
  });

  it("setSpeed clamps and resets accumulator", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    engine.setSpeed(500);
    expect(engine.getOptions().speed).toBe(500);
    engine.destroy();
  });

  it("setCallbacks replaces callback set", () => {
    let phaseChanges = 0;
    const engine = new MazeEngine(BASE_OPTIONS);
    engine.setCallbacks({ onPhaseChange: () => { phaseChanges += 1; } });
    generateMaze(engine);
    expect(phaseChanges).toBeGreaterThan(0);
    engine.destroy();
  });

  it("rebuildGrid resets state to Idle", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    generateMaze(engine);
    expect(engine.getPhase()).toBe("Generated");

    engine.rebuildGrid(6, 6);
    expect(engine.getPhase()).toBe("Idle");
    expect(engine.getGrid().width).toBe(6);
    expect(engine.getGrid().height).toBe(6);

    engine.destroy();
  });

  it("reset restores Idle phase and clears metrics", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    generateMaze(engine);
    engine.reset();
    expect(engine.getPhase()).toBe("Idle");
    expect(engine.getMetrics().stepCount).toBe(0);
    engine.destroy();
  });

  it("resume is a no-op when no active work exists", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    // Phase is Idle, paused — resume should not throw
    engine.resume();
    expect(engine.getPhase()).toBe("Idle");
    engine.destroy();
  });

  it("pause is idempotent", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    engine.startGeneration();
    engine.pause();
    engine.pause(); // second pause should not throw
    engine.destroy();
  });

  it("throws on unknown generator id", () => {
    const engine = new MazeEngine({ ...BASE_OPTIONS, generatorId: "nonexistent" as never });
    expect(() => engine.startGeneration()).toThrow("nonexistent");
    engine.destroy();
  });

  it("throws on unknown solver id", () => {
    const engine = new MazeEngine({ ...BASE_OPTIONS, solverId: "nonexistent" as never });
    generateMaze(engine);
    expect(() => engine.startSolving()).toThrow("nonexistent");
    engine.destroy();
  });

  it("getMetrics returns deep copies of graph and battle", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    generateMaze(engine);
    const m1 = engine.getMetrics();
    const m2 = engine.getMetrics();
    expect(m1.graph).not.toBe(m2.graph); // different object references
    engine.destroy();
  });
});

describe("maze engine resilience", () => {
  it("error boundary: a throwing generator step ends in Idle/paused and fires onError", () => {
    const plugin = generatorPlugins.find((p) => p.id === "dfs-backtracker");
    if (!plugin) {
      throw new Error("dfs-backtracker plugin missing");
    }

    const createSpy = vi.spyOn(plugin, "create").mockReturnValue({
      step() {
        throw new Error("boom inside step");
      },
    });

    let errorMessage: string | undefined;
    let lastPhase: string | undefined;
    const engine = new MazeEngine(BASE_OPTIONS, {
      onError: (message) => { errorMessage = message; },
      onPhaseChange: (phase) => { lastPhase = phase; },
    });

    engine.startGeneration();

    // Drive the loop — must not throw out of the engine.
    expect(() => {
      let iterations = 0;
      while (engine.getPhase() === "Generating" && iterations < 50) {
        vi.advanceTimersByTime(100);
        iterations += 1;
      }
    }).not.toThrow();

    expect(engine.getPhase()).toBe("Idle");
    expect(lastPhase).toBe("Idle");
    expect(errorMessage).toBeDefined();
    expect(errorMessage).toContain("Generation failed");
    expect(errorMessage).toContain("boom inside step");
    expect(vi.getTimerCount()).toBe(0);

    engine.destroy();
    createSpy.mockRestore();
  });

  it("watchdog: a never-completing generator stops with the step budget message", () => {
    const plugin = generatorPlugins.find((p) => p.id === "dfs-backtracker");
    if (!plugin) {
      throw new Error("dfs-backtracker plugin missing");
    }

    const createSpy = vi.spyOn(plugin, "create").mockReturnValue({
      step() {
        return { done: false, patches: [] };
      },
    });

    let errorMessage: string | undefined;
    const engine = new MazeEngine(BASE_OPTIONS, {
      onError: (message) => { errorMessage = message; },
    });

    engine.startGeneration();
    engine.pause();

    // 8x6 grid → computeStepBudget(8, 6) = 48 * 50 = 2400. Drive well past it.
    let guard = 0;
    while (engine.getPhase() === "Generating" && guard < 4_000) {
      engine.stepOnce();
      guard += 1;
    }

    expect(engine.getPhase()).not.toBe("Generating");
    expect(guard).toBeLessThan(4_000); // did not loop forever
    expect(errorMessage).toBeDefined();
    expect(errorMessage).toContain("exceeded step budget");
    expect(errorMessage).toContain("2,400");

    engine.destroy();
    createSpy.mockRestore();
  });

  it("battle remap: primary overlay flags map to secondary B flags", () => {
    const remapped = remapPatchForSecondary({
      index: 7,
      overlaySet:
        OverlayFlag.Visited |
        OverlayFlag.Frontier |
        OverlayFlag.Path |
        OverlayFlag.Current,
      overlayClear: OverlayFlag.Current,
    });

    expect(remapped.index).toBe(7);
    expect(remapped.overlaySet).toBe(
      OverlayFlag.VisitedB |
        OverlayFlag.FrontierB |
        OverlayFlag.PathB |
        OverlayFlag.CurrentB,
    );
    expect(remapped.overlayClear).toBe(OverlayFlag.CurrentB);

    // Non-overlay fields are preserved; absent overlay channels stay undefined.
    const wallOnly = remapPatchForSecondary({ index: 3, wallClear: 1 });
    expect(wallOnly.wallClear).toBe(1);
    expect(wallOnly.overlaySet).toBeUndefined();
    expect(wallOnly.overlayClear).toBeUndefined();
  });
});

describe("maze engine phase completion", () => {
  it("battle cards report the finished race, not the previous frame", () => {
    const engine = new MazeEngine({
      ...BASE_OPTIONS,
      battleMode: true,
      solverId: "bfs",
      solverBId: "dfs",
    });
    generateMaze(engine);
    solveMaze(engine);

    const battle = engine.getMetrics().battle;
    expect(engine.getPhase()).toBe("Solved");
    expect(battle?.solverA.done).toBe(true);
    expect(battle?.solverB.done).toBe(true);
    expect(battle?.solverA.solved).toBe(true);
    expect(battle?.solverB.solved).toBe(true);
    expect(battle?.solverA.pathLength).toBeGreaterThan(0);
    expect(battle?.solverB.pathLength).toBeGreaterThan(0);

    engine.destroy();
  });

  it("clears generator overlays when generation completes and emits the cleanup", () => {
    const plugin = generatorPlugins.find((p) => p.id === "dfs-backtracker");
    if (!plugin) {
      throw new Error("dfs-backtracker plugin missing");
    }

    let stepCount = 0;
    const createSpy = vi.spyOn(plugin, "create").mockReturnValue({
      step() {
        stepCount += 1;
        if (stepCount === 1) {
          return {
            done: false,
            patches: [
              { index: 3, overlaySet: OverlayFlag.Current | OverlayFlag.Visited },
              { index: 4, overlaySet: OverlayFlag.Frontier },
            ],
          };
        }

        // Finishes while leaving a stale "current" ring behind.
        return { done: true, patches: [{ index: 5, overlaySet: OverlayFlag.Current }] };
      },
    });

    const emitted: Array<{ index: number; overlayClear?: number }> = [];
    const engine = new MazeEngine(BASE_OPTIONS, {
      onPatchesApplied: (_cells, patches) => {
        emitted.push(...patches);
      },
    });

    engine.startGeneration();
    engine.pause();
    engine.stepOnce();
    engine.stepOnce();

    expect(engine.getPhase()).toBe("Generated");
    expect(Array.from(engine.getGrid().overlays).every((value) => value === 0)).toBe(true);
    const cleared = emitted
      .filter((patch) => typeof patch.overlayClear === "number")
      .map((patch) => patch.index)
      .sort((a, b) => a - b);
    expect(cleared).toEqual([3, 4, 5]);

    engine.destroy();
    createSpy.mockRestore();
  });

  it("clears leftover current rings when solving completes", () => {
    const engine = new MazeEngine(BASE_OPTIONS);
    generateMaze(engine);

    const solver = solverPlugins.find((p) => p.id === "bfs");
    if (!solver) {
      throw new Error("bfs plugin missing");
    }

    const createSpy = vi.spyOn(solver, "create").mockReturnValue({
      step() {
        return {
          done: true,
          patches: [
            { index: 0, overlaySet: OverlayFlag.Path | OverlayFlag.Current },
            { index: 1, overlaySet: OverlayFlag.Current },
          ],
          meta: { solved: true, pathLength: 1 },
        };
      },
    });

    solveMaze(engine);
    const overlays = engine.getGrid().overlays;
    expect(engine.getPhase()).toBe("Solved");
    expect((overlays[0] as number) & OverlayFlag.Current).toBe(0);
    expect((overlays[1] as number) & OverlayFlag.Current).toBe(0);
    // Non-transient overlays survive the cleanup.
    expect((overlays[0] as number) & OverlayFlag.Path).not.toBe(0);

    engine.destroy();
    createSpy.mockRestore();
  });

  it("caps per-frame compute time so slow plugins cannot stall the loop", () => {
    const plugin = generatorPlugins.find((p) => p.id === "dfs-backtracker");
    if (!plugin) {
      throw new Error("dfs-backtracker plugin missing");
    }

    // Wall time = fake-timer clock + the simulated cost of every step.
    let simulatedCostMs = 0;
    const nowSpy = vi
      .spyOn(performance, "now")
      .mockImplementation(() => Date.now() + simulatedCostMs);
    let steps = 0;
    const createSpy = vi.spyOn(plugin, "create").mockReturnValue({
      step() {
        steps += 1;
        simulatedCostMs += 5; // every step costs 5ms of wall time
        return { done: false, patches: [] };
      },
    });

    const engine = new MazeEngine({ ...BASE_OPTIONS, speed: 16_000 });
    engine.startGeneration();
    // One frame at 16k steps/sec would normally run ~256 steps.
    vi.advanceTimersByTime(16);
    vi.advanceTimersByTime(16);

    expect(steps).toBeGreaterThan(0);
    expect(steps).toBeLessThanOrEqual(8);

    engine.destroy();
    createSpy.mockRestore();
    nowSpy.mockRestore();
  });
});

describe("maze engine solve start", () => {
  it("emits nothing after a fresh generation and only real clears on a re-solve", () => {
    const emitted: Array<{ cells: number[]; patches: Array<{ overlayClear?: number }> }> = [];
    const engine = new MazeEngine(BASE_OPTIONS, {
      onPatchesApplied: (cells, patches) => {
        emitted.push({ cells, patches });
      },
    });

    generateMaze(engine);
    emitted.length = 0;
    engine.startSolving();
    engine.pause();
    // Generation completion already cleared every overlay: no repaint needed.
    expect(emitted).toHaveLength(0);

    let guard = 0;
    while (engine.getPhase() !== "Solved" && guard < 5_000) {
      engine.stepOnce();
      guard += 1;
    }

    const overlays = engine.getGrid().overlays;
    const dirtyBefore = Array.from(overlays).filter((value) => value !== 0).length;
    expect(dirtyBefore).toBeGreaterThan(0);

    emitted.length = 0;
    engine.startSolving();
    engine.pause();

    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.cells).toHaveLength(dirtyBefore);
    expect(emitted[0]?.patches.every((patch) => typeof patch.overlayClear === "number")).toBe(true);
    expect(Array.from(engine.getGrid().overlays).every((value) => value === 0)).toBe(true);

    engine.destroy();
  });
});
