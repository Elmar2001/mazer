import {
  ENGINE_FRAME_COMPUTE_BUDGET_MS,
  ENGINE_MAX_STEPS_PER_FRAME,
  clampGridSizeByCells,
  clampSpeed,
  computeStepBudget,
} from "@/config/limits";
import {
  ALL_SOLVER_OVERLAY_MASK,
  applyCellPatch,
  createGrid,
  OverlayFlag,
  type Grid,
} from "@/core/grid";
import { analyzeMazeGraph } from "@/core/analysis/graphMetrics";
import type { CellPatch, StepMeta } from "@/core/patches";
import type {
  GeneratorPlugin,
  GeneratorStepper,
} from "@/core/plugins/GeneratorPlugin";
import { generatorPlugins } from "@/core/plugins/generators";
import type {
  SolverPlugin,
  SolverStepper,
} from "@/core/plugins/SolverPlugin";
import { solverPlugins } from "@/core/plugins/solvers";
import type {
  AlgorithmStepMeta,
  GeneratorRunOptions,
  SolverRunOptions,
} from "@/core/plugins/types";
import { createSeededRandom } from "@/core/rng";
import type {
  MazeEngineCallbacks,
  MazeEngineOptions,
  MazeEnginePublicApi,
  MazeMetrics,
  MazePhase,
  SolverRunMetrics,
} from "@/engine/types";

const DEFAULT_METRICS: MazeMetrics = {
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

const GENERATOR_INDEX = new Map(
  generatorPlugins.map((plugin) => [plugin.id, plugin]),
);
const SOLVER_INDEX = new Map(solverPlugins.map((plugin) => [plugin.id, plugin]));

const MAX_FRAME_DELTA_MS = 250;

/** Clears every overlay bit (overlays are stored in a Uint16Array). */
const ALL_OVERLAY_BITS = 0xffff;

const CURRENT_OVERLAY_BITS = OverlayFlag.Current | OverlayFlag.CurrentB;

type SolverRole = "A" | "B";

interface StepOutcome {
  done: boolean;
  dirtyCells: number[];
  patches: CellPatch[];
  meta?: StepMeta;
}

interface SolverRuntime {
  id: MazeEngineOptions["solverId"];
  label: string;
  role: SolverRole;
  stepper: SolverStepper<AlgorithmStepMeta>;
  metrics: SolverRunMetrics;
  done: boolean;
}

export class MazeEngine implements MazeEnginePublicApi {
  private grid: Grid;

  private phase: MazePhase = "Idle";

  private metrics: MazeMetrics = { ...DEFAULT_METRICS };

  private options: MazeEngineOptions;

  private callbacks: MazeEngineCallbacks;

  private generatorStepper: GeneratorStepper<AlgorithmStepMeta> | null = null;

  private solverPrimary: SolverRuntime | null = null;

  private solverSecondary: SolverRuntime | null = null;

  private paused = true;

  private rafHandle: number | null = null;

  private lastFrameTs = 0;

  private accumulatorMs = 0;

  private phaseStepCount = 0;

  private phaseStepBudget = 0;

  private activeLabel = "";

  /**
   * Cleanup patches produced when a phase completes (e.g. clearing stale
   * "current" rings). They are applied to the engine grid immediately and
   * flushed to listeners together with the step that completed the phase.
   */
  private pendingPhasePatches: CellPatch[] = [];

  private activeDirtySet = new Set<number>();

  private framePatches: CellPatch[] = [];

  private stepPatches: CellPatch[] = [];

  private stepDirtyCells: number[] = [];

  constructor(options: MazeEngineOptions, callbacks: MazeEngineCallbacks = {}) {
    const safeSize = clampGridSizeByCells(options.width, options.height);
    this.options = {
      ...options,
      width: safeSize.width,
      height: safeSize.height,
      speed: clampSpeed(options.speed),
    };
    this.grid = createGrid(this.options.width, this.options.height);
    this.callbacks = callbacks;
  }

  getGrid(): Grid {
    return this.grid;
  }

  getPhase(): MazePhase {
    return this.phase;
  }

  getMetrics(): MazeMetrics {
    const battle = this.metrics.battle;
    const graph = this.metrics.graph;

    return {
      ...this.metrics,
      graph: graph ? { ...graph } : null,
      battle: battle
        ? {
          enabled: battle.enabled,
          solverA: { ...battle.solverA },
          solverB: { ...battle.solverB },
        }
        : null,
    };
  }

  getOptions(): MazeEngineOptions {
    return { ...this.options };
  }

  startGeneration(): void {
    const plugin = this.getGeneratorPlugin(this.options.generatorId);

    this.grid = createGrid(this.options.width, this.options.height);
    this.callbacks.onGridRebuilt?.(this.grid);
    this.metrics = { ...DEFAULT_METRICS };

    const rng = createSeededRandom(this.options.seed);
    this.generatorStepper = plugin.create({
      grid: this.grid,
      rng,
      options: this.options.generatorParams ?? {},
    });

    this.solverPrimary = null;
    this.solverSecondary = null;
    this.activeLabel = plugin.label;
    this.pendingPhasePatches = [];

    this.phase = "Generating";
    this.emitPhase();

    this.resetPhaseBudget();
    this.paused = false;
    this.lastFrameTs = 0;
    this.accumulatorMs = 0;
    this.ensureLoop();

    this.emitAllDirty();
  }

  startSolving(): void {
    if (this.phase !== "Generated" && this.phase !== "Solved") {
      return;
    }

    // Only cells still carrying overlays from a previous solve need clearing
    // (generation completion already cleared everything). Emitting them as
    // patches keeps listeners' grid copies in sync without a full-grid
    // snapshot or an "everything is dirty" repaint, which blocked the UI
    // thread for ~0.5s on 200x200 grids.
    const cleared = this.clearSolverOverlays();
    const graphSnapshot = this.metrics.graph ? { ...this.metrics.graph } : null;
    this.metrics = { ...DEFAULT_METRICS, graph: graphSnapshot };
    this.resetPhaseBudget();

    const solverAPlugin = this.getSolverPlugin(this.options.solverId);

    this.solverPrimary = this.createSolverRuntime(
      solverAPlugin,
      this.options.solverId,
      "A",
      `${this.options.seed}-solve-a`,
    );

    this.solverSecondary = null;

    if (this.options.battleMode) {
      const solverBPlugin = this.getSolverPlugin(this.options.solverBId);
      this.solverSecondary = this.createSolverRuntime(
        solverBPlugin,
        this.options.solverBId,
        "B",
        `${this.options.seed}-solve-b`,
      );

      this.syncBattleMetricsSnapshot();
    }

    this.generatorStepper = null;
    this.activeLabel = this.solverSecondary
      ? `${this.solverPrimary.label} vs ${this.solverSecondary.label}`
      : this.solverPrimary.label;
    this.pendingPhasePatches = [];

    this.phase = "Solving";
    this.emitPhase();

    this.paused = false;
    this.lastFrameTs = 0;
    this.accumulatorMs = 0;
    this.ensureLoop();

    if (cleared.cells.length > 0) {
      this.emitPatches(cleared.cells, cleared.patches, undefined);
    }
  }

  pause(): void {
    if (this.paused) {
      return;
    }

    this.paused = true;
    this.lastFrameTs = 0;

    if (this.rafHandle !== null) {
      this.cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
  }

  resume(): void {
    if (!this.hasActiveWork()) {
      return;
    }

    if (!this.paused) {
      return;
    }

    this.paused = false;
    this.lastFrameTs = 0;
    this.ensureLoop();
  }

  stepOnce(): void {
    const result = this.processStep();
    if (!result) {
      return;
    }

    this.activeDirtySet.clear();
    for (const cell of result.dirtyCells) this.activeDirtySet.add(cell);
    this.metrics.dirtyCellCount += this.activeDirtySet.size;
    this.recomputeDerivedMetrics();
    this.syncBattleMetricsSnapshot();
    this.emitPatches(Array.from(this.activeDirtySet), result.patches, result.meta);
  }

  reset(): void {
    if (this.rafHandle !== null) {
      this.cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
    this.generatorStepper = null;
    this.solverPrimary = null;
    this.solverSecondary = null;
    this.pendingPhasePatches = [];
    this.phase = "Idle";
    this.paused = true;
    this.metrics = { ...DEFAULT_METRICS };
    this.accumulatorMs = 0;
    this.lastFrameTs = 0;

    this.grid = createGrid(this.options.width, this.options.height);
    this.callbacks.onGridRebuilt?.(this.grid);
    this.emitPhase();
    this.emitAllDirty();
  }

  setSpeed(stepsPerSecond: number): void {
    this.options.speed = clampSpeed(stepsPerSecond);
    this.accumulatorMs = 0;
  }

  setOptions(options: Partial<MazeEngineOptions>): void {
    const merged = { ...this.options, ...options };
    const safeSize = clampGridSizeByCells(merged.width, merged.height);

    this.options = {
      ...merged,
      width: safeSize.width,
      height: safeSize.height,
      speed: clampSpeed(merged.speed),
      seed: merged.seed,
    };
  }

  rebuildGrid(width: number, height: number): void {
    if (this.rafHandle !== null) {
      this.cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
    const safeSize = clampGridSizeByCells(width, height);
    const safeWidth = safeSize.width;
    const safeHeight = safeSize.height;

    this.options.width = safeWidth;
    this.options.height = safeHeight;

    this.grid = createGrid(safeWidth, safeHeight);
    this.generatorStepper = null;
    this.solverPrimary = null;
    this.solverSecondary = null;
    this.pendingPhasePatches = [];
    this.phase = "Idle";
    this.paused = true;
    this.metrics = { ...DEFAULT_METRICS };
    this.accumulatorMs = 0;
    this.lastFrameTs = 0;

    this.callbacks.onGridRebuilt?.(this.grid);
    this.emitPhase();
    this.emitAllDirty();
  }

  setCallbacks(callbacks: MazeEngineCallbacks): void {
    this.callbacks = callbacks;
  }

  destroy(): void {
    if (this.rafHandle !== null) {
      this.cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
  }

  private ensureLoop(): void {
    if (this.rafHandle !== null) {
      return;
    }

    this.rafHandle = this.requestAnimationFrame((ts) => this.onFrame(ts));
  }

  private onFrame(ts: number): void {
    this.rafHandle = null;

    if (!this.hasActiveWork()) {
      return;
    }

    if (this.lastFrameTs === 0) {
      this.lastFrameTs = ts;
    }

    const delta = Math.min(ts - this.lastFrameTs, MAX_FRAME_DELTA_MS);
    this.lastFrameTs = ts;

    if (!this.paused) {
      this.metrics.elapsedMs += delta;

      const stepInterval = 1000 / this.options.speed;
      this.accumulatorMs += delta;

      this.activeDirtySet.clear();
      this.framePatches.length = 0;
      let latestMeta: StepMeta | undefined;
      let stepped = false;
      let iteration = 0;
      const frameComputeStart = nowMs();

      while (
        this.accumulatorMs >= stepInterval &&
        iteration < ENGINE_MAX_STEPS_PER_FRAME &&
        this.hasActiveWork()
      ) {
        const result = this.processStep();
        if (!result) {
          break;
        }

        stepped = true;
        latestMeta = result.meta;
        for (const patch of result.patches) this.framePatches.push(patch);
        for (const cell of result.dirtyCells) {
          this.activeDirtySet.add(cell);
        }

        this.accumulatorMs -= stepInterval;
        iteration += 1;

        if (result.done) {
          break;
        }

        if (nowMs() - frameComputeStart >= ENGINE_FRAME_COMPUTE_BUDGET_MS) {
          break;
        }
      }

      // Never let an unserviceable backlog build up (slow plugins or a
      // throttled tab): at most one frame's worth of steps may carry over.
      const maxBacklogMs = stepInterval * ENGINE_MAX_STEPS_PER_FRAME;
      if (this.accumulatorMs > maxBacklogMs) {
        this.accumulatorMs = maxBacklogMs;
      }

      if (stepped) {
        this.metrics.dirtyCellCount += this.activeDirtySet.size;
        this.recomputeDerivedMetrics();
        this.syncBattleMetricsSnapshot();
        const dirtyArray = Array.from(this.activeDirtySet);
        this.emitPatches(dirtyArray, this.framePatches, latestMeta);
      }
    }

    if (this.hasActiveWork() && !this.paused) {
      this.ensureLoop();
    }
  }

  private processStep(): StepOutcome | null {
    let result: StepOutcome | null = null;

    try {
      if (this.phase === "Generating") {
        result = this.processGenerationStep();
      } else if (this.phase === "Solving") {
        result = this.processSolvingStep();
      }
    } catch (error) {
      this.handleStepError(error);
      return null;
    }

    if (!result) {
      return null;
    }

    if (!result.done && this.checkStepBudget()) {
      result = { ...result, done: true };
    }

    return this.withPendingPhasePatches(result);
  }

  /**
   * Appends phase-completion cleanup patches to the step that completed the
   * phase. A fresh array is built so plugin-owned arrays are never mutated.
   */
  private withPendingPhasePatches(result: StepOutcome): StepOutcome {
    if (this.pendingPhasePatches.length === 0) {
      return result;
    }

    const cleanup = this.pendingPhasePatches;
    this.pendingPhasePatches = [];

    const patches = result.patches.slice();
    const dirtyCells = result.dirtyCells.slice();
    for (const patch of cleanup) {
      patches.push(patch);
      dirtyCells.push(patch.index);
    }

    return { ...result, patches, dirtyCells };
  }

  private checkStepBudget(): boolean {
    this.phaseStepCount += 1;
    if (this.phaseStepCount <= this.phaseStepBudget) {
      return false;
    }

    const budget = this.phaseStepBudget;
    const label = this.activeLabel || "Algorithm";
    const phaseVerb = this.phase === "Solving" ? "solve" : "generation";
    this.stopLoop();

    if (this.phase === "Solving") {
      for (const runtime of [this.solverPrimary, this.solverSecondary]) {
        if (runtime && !runtime.done) {
          runtime.done = true;
          runtime.metrics.done = true;
          recomputeSolverDerived(runtime.metrics);
        }
      }
    }

    this.completePhase();
    this.generatorStepper = null;
    this.solverPrimary = null;
    this.solverSecondary = null;
    this.paused = true;
    this.callbacks.onError?.(
      `${label} exceeded step budget (${budget.toLocaleString("en-US")} steps) — ${phaseVerb} stopped early.`,
    );

    return true;
  }

  private handleStepError(error: unknown): void {
    const failedPhase = this.phase;
    this.stopLoop();
    this.generatorStepper = null;
    this.solverPrimary = null;
    this.solverSecondary = null;
    this.pendingPhasePatches = [];
    this.phase = "Idle";
    this.paused = true;
    this.emitPhase();

    const detail = error instanceof Error ? error.message : String(error);
    const prefix =
      failedPhase === "Solving" ? "Solve failed" : "Generation failed";
    this.callbacks.onError?.(`${prefix}: ${detail}`);
  }

  private stopLoop(): void {
    if (this.rafHandle !== null) {
      this.cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
  }

  private processGenerationStep(): StepOutcome | null {
    const stepper = this.generatorStepper;
    if (!stepper) {
      return null;
    }

    const computeStart = nowMs();
    const result = stepper.step();
    const dirtyCells: number[] = [];

    for (const patch of result.patches) {
      this.applyPatch(patch);
      dirtyCells.push(patch.index);
    }

    const computeDelta = nowMs() - computeStart;

    this.metrics.stepCount += 1;
    this.metrics.computeMs += computeDelta;
    this.metrics.patchCount += result.patches.length;

    this.applyMetaOverrides(result.meta);

    if (result.done) {
      this.completePhase();
    }

    return {
      done: result.done,
      dirtyCells,
      patches: result.patches,
      meta: result.meta,
    };
  }

  private processSolvingStep(): StepOutcome | null {
    const dirtyCells = this.stepDirtyCells;
    const patches = this.stepPatches;
    dirtyCells.length = 0;
    patches.length = 0;
    let latestMeta: StepMeta | undefined;
    let anyWork = false;

    if (this.solverPrimary && !this.solverPrimary.done) {
      const result = this.processSolverRuntime(this.solverPrimary);
      anyWork = true;
      latestMeta = result.meta;
      for (const patch of result.patches) patches.push(patch);
      for (const cell of result.dirtyCells) {
        dirtyCells.push(cell);
      }
    }

    if (this.solverSecondary && !this.solverSecondary.done) {
      const result = this.processSolverRuntime(this.solverSecondary);
      anyWork = true;
      latestMeta = result.meta;
      for (const patch of result.patches) patches.push(patch);
      for (const cell of result.dirtyCells) {
        dirtyCells.push(cell);
      }
    }

    if (!anyWork) {
      this.completePhase();
      return {
        done: true,
        dirtyCells: [],
        patches: [],
        meta: latestMeta,
      };
    }

    if (this.solverSecondary) {
      this.syncBattleGlobalFromSolvers();
    }

    const done = this.isSolvingComplete();
    if (done) {
      this.completePhase();
    }

    return {
      done,
      dirtyCells,
      patches,
      meta: latestMeta,
    };
  }

  private processSolverRuntime(runtime: SolverRuntime): {
    dirtyCells: number[];
    patches: CellPatch[];
    meta?: AlgorithmStepMeta;
  } {
    const computeStart = nowMs();
    const raw = runtime.stepper.step();
    const patches =
      runtime.role === "A"
        ? raw.patches
        : raw.patches.map((patch) => remapPatchForSecondary(patch));

    const dirtySet = new Set<number>();
    for (const patch of patches) {
      this.applyPatch(patch);
      dirtySet.add(patch.index);
    }

    const computeDelta = nowMs() - computeStart;

    runtime.metrics.stepCount += 1;
    runtime.metrics.elapsedMs += 1000 / this.options.speed;
    runtime.metrics.computeMs += computeDelta;
    runtime.metrics.patchCount += patches.length;
    runtime.metrics.dirtyCellCount += dirtySet.size;

    if (typeof raw.meta?.visitedCount === "number") {
      runtime.metrics.visitedCount = raw.meta.visitedCount;
    }

    if (typeof raw.meta?.frontierSize === "number") {
      runtime.metrics.frontierSize = raw.meta.frontierSize;
    }

    if (typeof raw.meta?.pathLength === "number") {
      runtime.metrics.pathLength = raw.meta.pathLength;
    }

    if (typeof raw.meta?.solved === "boolean") {
      runtime.metrics.solved = raw.meta.solved;
    }

    if (typeof raw.meta?.line === "number" && Number.isFinite(raw.meta.line)) {
      runtime.metrics.activeLine = Math.max(1, Math.floor(raw.meta.line));
    }

    if (raw.done) {
      runtime.done = true;
      runtime.metrics.done = true;
      if (!runtime.metrics.solved && runtime.metrics.pathLength > 0) {
        runtime.metrics.solved = true;
      }
    }

    recomputeSolverDerived(runtime.metrics);

    this.metrics.stepCount += 1;
    this.metrics.computeMs += computeDelta;
    this.metrics.patchCount += patches.length;

    if (!this.solverSecondary) {
      this.applyMetaOverrides(raw.meta);
    }

    return {
      dirtyCells: Array.from(dirtySet),
      patches,
      meta: {
        ...raw.meta,
        solverRole: runtime.role,
      },
    };
  }

  private createSolverRuntime(
    plugin: SolverPlugin<SolverRunOptions, AlgorithmStepMeta>,
    solverId: MazeEngineOptions["solverId"],
    role: SolverRole,
    seedText: string,
  ): SolverRuntime {
    const rng = createSeededRandom(seedText);
    const stepper = plugin.create({
      grid: this.grid,
      rng,
      options: {
        ...(this.options.solverParams ?? {}),
        startIndex: 0,
        goalIndex: this.grid.cellCount - 1,
        stepBudget: this.phaseStepBudget,
      },
    });

    return {
      id: solverId,
      label: plugin.label,
      role,
      stepper,
      metrics: createEmptySolverMetrics(solverId, plugin.label),
      done: false,
    };
  }

  private syncBattleGlobalFromSolvers(): void {
    if (!this.solverPrimary || !this.solverSecondary) {
      return;
    }

    const a = this.solverPrimary.metrics;
    const b = this.solverSecondary.metrics;

    // Exploration effort is combined; path lengths are per solver (see the
    // battle cards), so the global value tracks the primary solver.
    this.metrics.visitedCount = a.visitedCount + b.visitedCount;
    this.metrics.frontierSize = a.frontierSize + b.frontierSize;
    this.metrics.pathLength = a.pathLength;
  }

  private applyMetaOverrides(meta?: AlgorithmStepMeta): void {
    if (!meta) {
      return;
    }

    if (typeof meta.visitedCount === "number") {
      this.metrics.visitedCount = meta.visitedCount;
    }

    if (typeof meta.frontierSize === "number") {
      this.metrics.frontierSize = meta.frontierSize;
    }

    if (typeof meta.pathLength === "number") {
      this.metrics.pathLength = meta.pathLength;
    }
  }

  private recomputeDerivedMetrics(): void {
    if (this.metrics.elapsedMs > 0) {
      this.metrics.actualStepsPerSec =
        this.metrics.stepCount / (this.metrics.elapsedMs / 1000);
      this.metrics.engineUtilizationPct =
        (this.metrics.computeMs / this.metrics.elapsedMs) * 100;
    } else {
      this.metrics.actualStepsPerSec = 0;
      this.metrics.engineUtilizationPct = 0;
    }

    if (this.metrics.stepCount > 0) {
      this.metrics.avgPatchesPerStep =
        this.metrics.patchCount / this.metrics.stepCount;
      this.metrics.avgDirtyCellsPerStep =
        this.metrics.dirtyCellCount / this.metrics.stepCount;
    } else {
      this.metrics.avgPatchesPerStep = 0;
      this.metrics.avgDirtyCellsPerStep = 0;
    }
  }

  private syncBattleMetricsSnapshot(): void {
    if (!this.solverPrimary || !this.solverSecondary) {
      if (
        this.phase === "Solved" &&
        this.metrics.battle &&
        this.metrics.battle.enabled
      ) {
        return;
      }

      this.metrics.battle = null;
      return;
    }

    this.metrics.battle = {
      enabled: true,
      solverA: { ...this.solverPrimary.metrics },
      solverB: { ...this.solverSecondary.metrics },
    };
  }

  private resetPhaseBudget(): void {
    this.phaseStepCount = 0;
    this.phaseStepBudget = computeStepBudget(this.grid.width, this.grid.height);
  }

  private completePhase(): void {
    if (this.phase === "Generating") {
      this.generatorStepper = null;
      this.paused = true;
      // Generator overlays only visualize the construction process; a
      // finished maze starts clean (no stale "current" rings or tints).
      this.queueOverlayCleanup(ALL_OVERLAY_BITS);
      this.metrics.graph = analyzeMazeGraph(
        this.grid,
        0,
        this.grid.cellCount - 1,
      );
      this.phase = "Generated";
      this.emitPhase();
      return;
    }

    if (this.phase === "Solving") {
      // Capture the final per-solver numbers before the runtimes are dropped,
      // otherwise battle cards freeze on the previous frame's snapshot.
      this.syncBattleMetricsSnapshot();
      this.queueOverlayCleanup(CURRENT_OVERLAY_BITS);
      this.solverPrimary = null;
      this.solverSecondary = null;
      this.paused = true;
      this.phase = "Solved";
      this.emitPhase();
    }
  }

  /** Clears solver overlays in place and returns the matching patches. */
  private clearSolverOverlays(): { cells: number[]; patches: CellPatch[] } {
    const cells: number[] = [];
    const patches: CellPatch[] = [];
    const overlays = this.grid.overlays;

    for (let index = 0; index < this.grid.cellCount; index += 1) {
      if (((overlays[index] as number) & ALL_SOLVER_OVERLAY_MASK) === 0) {
        continue;
      }

      const patch: CellPatch = { index, overlayClear: ALL_SOLVER_OVERLAY_MASK };
      applyCellPatch(this.grid, patch);
      cells.push(index);
      patches.push(patch);
    }

    return { cells, patches };
  }

  /**
   * Clears the given overlay bits on every cell that still carries them and
   * queues matching patches so listeners holding a grid copy stay in sync.
   */
  private queueOverlayCleanup(mask: number): void {
    const overlays = this.grid.overlays;
    for (let index = 0; index < this.grid.cellCount; index += 1) {
      if (((overlays[index] as number) & mask) === 0) {
        continue;
      }

      const patch: CellPatch = { index, overlayClear: mask };
      applyCellPatch(this.grid, patch);
      this.pendingPhasePatches.push(patch);
    }
  }

  private applyPatch(patch: CellPatch): void {
    applyCellPatch(this.grid, patch);
  }

  private emitAllDirty(): void {
    const all = Array.from({ length: this.grid.cellCount }, (_, index) => index);
    this.emitPatches(all, [], undefined);
  }

  private emitPatches(
    cells: number[],
    patches: CellPatch[],
    meta: StepMeta | undefined,
  ): void {
    this.callbacks.onPatchesApplied?.(cells, patches, meta, this.getMetrics());
  }

  private emitPhase(): void {
    this.callbacks.onPhaseChange?.(this.phase);
  }

  private hasActiveWork(): boolean {
    if (this.phase === "Generating") {
      return this.generatorStepper !== null;
    }

    if (this.phase === "Solving") {
      return (
        (this.solverPrimary !== null && !this.solverPrimary.done) ||
        (this.solverSecondary !== null && !this.solverSecondary.done)
      );
    }

    return false;
  }

  private isSolvingComplete(): boolean {
    if (this.phase !== "Solving") {
      return false;
    }

    const aDone = this.solverPrimary ? this.solverPrimary.done : true;
    const bDone = this.solverSecondary ? this.solverSecondary.done : true;

    return aDone && bDone;
  }

  private getGeneratorPlugin(
    id: MazeEngineOptions["generatorId"],
  ): GeneratorPlugin<GeneratorRunOptions, AlgorithmStepMeta> {
    const plugin = GENERATOR_INDEX.get(id);
    if (!plugin) {
      throw new Error(`Unknown generator plugin: ${id}`);
    }

    return plugin as GeneratorPlugin<GeneratorRunOptions, AlgorithmStepMeta>;
  }

  private getSolverPlugin(
    id: MazeEngineOptions["solverId"],
  ): SolverPlugin<SolverRunOptions, AlgorithmStepMeta> {
    const plugin = SOLVER_INDEX.get(id);
    if (!plugin) {
      throw new Error(`Unknown solver plugin: ${id}`);
    }

    return plugin as SolverPlugin<SolverRunOptions, AlgorithmStepMeta>;
  }

  private requestAnimationFrame(callback: (ts: number) => void): number {
    if (typeof globalThis.requestAnimationFrame === "function") {
      return globalThis.requestAnimationFrame(callback);
    }

    return setTimeout(() => callback(nowMs()), 16) as unknown as number;
  }

  private cancelAnimationFrame(handle: number): void {
    if (typeof globalThis.cancelAnimationFrame === "function") {
      globalThis.cancelAnimationFrame(handle);
      return;
    }

    clearTimeout(handle);
  }
}

export function remapPatchForSecondary(patch: CellPatch): CellPatch {
  return {
    ...patch,
    overlaySet:
      typeof patch.overlaySet === "number"
        ? mapPrimaryToSecondaryOverlay(patch.overlaySet)
        : undefined,
    overlayClear:
      typeof patch.overlayClear === "number"
        ? mapPrimaryToSecondaryOverlay(patch.overlayClear)
        : undefined,
  };
}

function mapPrimaryToSecondaryOverlay(mask: number): number {
  let mapped = 0;

  if ((mask & OverlayFlag.Visited) !== 0) {
    mapped |= OverlayFlag.VisitedB;
  }

  if ((mask & OverlayFlag.Frontier) !== 0) {
    mapped |= OverlayFlag.FrontierB;
  }

  if ((mask & OverlayFlag.Path) !== 0) {
    mapped |= OverlayFlag.PathB;
  }

  if ((mask & OverlayFlag.Current) !== 0) {
    mapped |= OverlayFlag.CurrentB;
  }

  return mapped;
}

function createEmptySolverMetrics(
  id: MazeEngineOptions["solverId"],
  label: string,
): SolverRunMetrics {
  return {
    id,
    label,
    activeLine: null,
    stepCount: 0,
    visitedCount: 0,
    frontierSize: 0,
    pathLength: 0,
    elapsedMs: 0,
    computeMs: 0,
    actualStepsPerSec: 0,
    patchCount: 0,
    dirtyCellCount: 0,
    avgPatchesPerStep: 0,
    avgDirtyCellsPerStep: 0,
    solved: false,
    done: false,
  };
}

function recomputeSolverDerived(metrics: SolverRunMetrics): void {
  if (metrics.elapsedMs > 0) {
    metrics.actualStepsPerSec = metrics.stepCount / (metrics.elapsedMs / 1000);
  } else {
    metrics.actualStepsPerSec = 0;
  }

  if (metrics.stepCount > 0) {
    metrics.avgPatchesPerStep = metrics.patchCount / metrics.stepCount;
    metrics.avgDirtyCellsPerStep = metrics.dirtyCellCount / metrics.stepCount;
  } else {
    metrics.avgPatchesPerStep = 0;
    metrics.avgDirtyCellsPerStep = 0;
  }
}

function nowMs(): number {
  if (typeof globalThis.performance !== "undefined") {
    return globalThis.performance.now();
  }

  return Date.now();
}


