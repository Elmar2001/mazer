import { OverlayFlag, type Grid } from "@/core/grid";
import type { CellPatch, StepResult } from "@/core/patches";
import type { SolverPlugin } from "@/core/plugins/SolverPlugin";
import type { AlgorithmStepMeta, SolverRunOptions } from "@/core/plugins/types";
import { getOpenNeighbors } from "@/core/plugins/solvers/helpers";
import type { RandomSource } from "@/core/rng";

/**
 * Trémaux's algorithm: a walker marks every passage it traverses.
 *
 * - Prefer an unmarked passage (mark it once).
 * - If that passage leads to a cell that was already visited, turn straight
 *   back (the passage is now marked twice), so loops never extend the route.
 * - At a dead end (no unmarked passage) walk back along the once-marked
 *   passage, marking it twice.
 * - Twice-marked passages are never entered again, so the walk terminates:
 *   it either reaches the goal, or returns to the entrance with nothing left
 *   to explore (no path).
 *
 * The passages marked exactly once always form a simple route from the
 * entrance to the walker; it is kept as a stack and becomes the final path.
 *
 * Pseudocode lines: 1 start, 2 take unmarked passage, 3 turn back at a
 * visited cell, 4 backtrack from dead end, 5 goal reached, 6 no path.
 */

interface TremauxContext {
  grid: Grid;
  rng: RandomSource;
  startIndex: number;
  goalIndex: number;
  started: boolean;
  done: boolean;
  solved: boolean;
  current: number;
  /** Cell to walk back to after stepping onto an already-visited cell. */
  returnTo: number;
  route: number[];
  visited: Uint8Array;
  visitedCount: number;
  edgeMarks: Map<number, number>;
}

const LINE_START = 1;
const LINE_ADVANCE = 2;
const LINE_TURN_BACK = 3;
const LINE_BACKTRACK = 4;
const LINE_GOAL = 5;
const LINE_NO_PATH = 6;

export const tremauxSolver: SolverPlugin<SolverRunOptions, AlgorithmStepMeta> = {
  id: "tremaux",
  label: "Tremaux (DFS Path-Marking)",
  tier: "alias",
  implementationKind: "alias",
  aliasOf: "dfs",
  create({ grid, rng, options }) {
    const context: TremauxContext = {
      grid,
      rng,
      startIndex: options.startIndex,
      goalIndex: options.goalIndex,
      started: false,
      done: false,
      solved: false,
      current: options.startIndex,
      returnTo: -1,
      route: [],
      visited: new Uint8Array(grid.cellCount),
      visitedCount: 0,
      edgeMarks: new Map(),
    };

    return {
      step: () => stepTremaux(context),
    };
  },
};

function stepTremaux(context: TremauxContext): StepResult<AlgorithmStepMeta> {
  const patches: CellPatch[] = [];

  if (!context.started) {
    context.started = true;
    context.route.push(context.startIndex);
    context.visited[context.startIndex] = 1;
    context.visitedCount = 1;
    patches.push({
      index: context.startIndex,
      overlaySet: OverlayFlag.Visited | OverlayFlag.Frontier | OverlayFlag.Current,
    });

    if (context.startIndex === context.goalIndex) {
      return reachGoal(context, patches);
    }

    return progress(context, patches, LINE_START);
  }

  if (context.done) {
    return finish(context, patches, context.solved ? LINE_GOAL : LINE_NO_PATH);
  }

  patches.push({ index: context.current, overlayClear: OverlayFlag.Current });

  if (context.returnTo !== -1) {
    const back = context.returnTo;
    context.returnTo = -1;
    incrementMark(context, context.current, back);
    moveTo(context, back, patches);
    return progress(context, patches, LINE_TURN_BACK);
  }

  const unmarked = getOpenNeighbors(context.grid, context.current).filter(
    (neighbor) => edgeMark(context, context.current, neighbor) === 0,
  );

  if (unmarked.length > 0) {
    const next = unmarked[context.rng.nextInt(unmarked.length)] as number;
    incrementMark(context, context.current, next);

    if (context.visited[next] === 1) {
      // Entering an old cell through a new passage would close a loop:
      // step in, then turn straight back on the next step.
      context.returnTo = context.current;
      moveTo(context, next, patches);
      return progress(context, patches, LINE_ADVANCE);
    }

    context.visited[next] = 1;
    context.visitedCount += 1;
    context.route.push(next);
    patches.push({ index: next, overlaySet: OverlayFlag.Visited | OverlayFlag.Frontier });
    moveTo(context, next, patches);

    if (next === context.goalIndex) {
      return reachGoal(context, patches);
    }

    return progress(context, patches, LINE_ADVANCE);
  }

  if (context.route.length <= 1) {
    // Back at the entrance and every passage is marked twice.
    context.done = true;
    context.solved = false;
    patches.push({ index: context.current, overlayClear: OverlayFlag.Frontier });
    return finish(context, patches, LINE_NO_PATH);
  }

  const deadEnd = context.route.pop() as number;
  const back = context.route[context.route.length - 1] as number;
  incrementMark(context, deadEnd, back);
  patches.push({ index: deadEnd, overlayClear: OverlayFlag.Frontier });
  moveTo(context, back, patches);

  return progress(context, patches, LINE_BACKTRACK);
}

function moveTo(context: TremauxContext, index: number, patches: CellPatch[]): void {
  context.current = index;
  patches.push({ index, overlaySet: OverlayFlag.Current });
}

function reachGoal(
  context: TremauxContext,
  patches: CellPatch[],
): StepResult<AlgorithmStepMeta> {
  for (const index of context.route) {
    patches.push({
      index,
      overlaySet: OverlayFlag.Path,
      overlayClear: OverlayFlag.Frontier,
    });
  }

  patches.push({ index: context.current, overlayClear: OverlayFlag.Current });
  context.done = true;
  context.solved = true;
  return finish(context, patches, LINE_GOAL);
}

function progress(
  context: TremauxContext,
  patches: CellPatch[],
  line: number,
): StepResult<AlgorithmStepMeta> {
  return {
    done: false,
    patches,
    meta: {
      line,
      visitedCount: context.visitedCount,
      frontierSize: context.route.length,
    },
  };
}

function finish(
  context: TremauxContext,
  patches: CellPatch[],
  line: number,
): StepResult<AlgorithmStepMeta> {
  return {
    done: true,
    patches,
    meta: {
      line,
      visitedCount: context.visitedCount,
      frontierSize: 0,
      solved: context.solved,
      pathLength: context.solved ? context.route.length : 0,
    },
  };
}

function incrementMark(context: TremauxContext, from: number, to: number): void {
  const key = edgeKey(from, to, context.grid.cellCount);
  const current = context.edgeMarks.get(key) ?? 0;
  context.edgeMarks.set(key, Math.min(2, current + 1));
}

function edgeMark(context: TremauxContext, from: number, to: number): number {
  return context.edgeMarks.get(edgeKey(from, to, context.grid.cellCount)) ?? 0;
}

function edgeKey(a: number, b: number, cellCount: number): number {
  return Math.min(a, b) * cellCount + Math.max(a, b);
}
