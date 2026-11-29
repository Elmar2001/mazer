import { OverlayFlag, type Grid } from "@/core/grid";
import type { CellPatch, StepResult } from "@/core/patches";
import type { SolverPlugin } from "@/core/plugins/SolverPlugin";
import type { AlgorithmStepMeta, SolverRunOptions } from "@/core/plugins/types";
import {
  createDistanceHeuristic,
  getOpenNeighbors,
} from "@/core/plugins/solvers/helpers";

/**
 * IDA*: repeated depth-first searches bounded by f = g + h, raising the bound
 * to the smallest f that exceeded it until the goal is reached.
 *
 * Implementation notes:
 * - Explicit stack (no recursion), so mazes with very long corridors cannot
 *   overflow the call stack.
 * - Per-iteration transposition table: a cell reached again in the same
 *   iteration with an equal or larger g is pruned. Plain IDA* re-explores
 *   every simple path on loopy mazes (exponential); with the table each
 *   iteration is polynomial while optimality is preserved (a cheaper
 *   solution always exists through the earlier visit).
 * - Overlays are updated incrementally: Frontier marks the current DFS path,
 *   Visited marks cells expanded in the current iteration (cleared when the
 *   bound is raised), Current marks the top of the stack.
 * - Each step performs a bounded batch of actions that scales with the grid
 *   so large mazes finish in a reasonable number of steps.
 *
 * Pseudocode lines: 1 init threshold, 2 DFS expand, 3 prune f > threshold,
 * 4 goal reached, 5 raise threshold, 6 no larger threshold -> no path.
 */

interface IdaFrame {
  index: number;
  g: number;
  neighbors: number[];
  cursor: number;
  entered: boolean;
}

interface IdaContext {
  grid: Grid;
  startIndex: number;
  goalIndex: number;
  heuristic: (index: number) => number;
  actionsPerStep: number;
  threshold: number;
  nextThreshold: number;
  iteration: number;
  started: boolean;
  done: boolean;
  solved: boolean;
  pathLength: number;
  stack: IdaFrame[];
  inPath: Uint8Array;
  bestG: Float64Array;
  bestGStamp: Uint32Array;
  everExpanded: Uint8Array;
  visitedCount: number;
  iterationVisited: number[];
  iterationVisitedFlags: Uint8Array;
  currentIndex: number;
}

const LINE_INIT = 1;
const LINE_EXPAND = 2;
const LINE_PRUNE = 3;
const LINE_GOAL = 4;
const LINE_RAISE = 5;
const LINE_NO_PATH = 6;

export const idaStarSolver: SolverPlugin<SolverRunOptions, AlgorithmStepMeta> = {
  id: "ida-star",
  label: "IDA* (Iterative Deepening A*)",
  create({ grid, options }) {
    const heuristic = createDistanceHeuristic(grid, options.goalIndex);

    const context: IdaContext = {
      grid,
      startIndex: options.startIndex,
      goalIndex: options.goalIndex,
      heuristic,
      actionsPerStep: Math.min(2_000, Math.max(24, Math.round(grid.cellCount / 40))),
      threshold: heuristic(options.startIndex),
      nextThreshold: Number.POSITIVE_INFINITY,
      iteration: 1,
      started: false,
      done: false,
      solved: false,
      pathLength: 0,
      stack: [],
      inPath: new Uint8Array(grid.cellCount),
      bestG: new Float64Array(grid.cellCount),
      bestGStamp: new Uint32Array(grid.cellCount),
      everExpanded: new Uint8Array(grid.cellCount),
      visitedCount: 0,
      iterationVisited: [],
      iterationVisitedFlags: new Uint8Array(grid.cellCount),
      currentIndex: -1,
    };

    return {
      step: () => stepIdaStar(context),
    };
  },
};

function stepIdaStar(context: IdaContext): StepResult<AlgorithmStepMeta> {
  const patches: CellPatch[] = [];

  if (context.currentIndex !== -1) {
    patches.push({ index: context.currentIndex, overlayClear: OverlayFlag.Current });
    context.currentIndex = -1;
  }

  if (context.done) {
    return finish(context, patches, context.solved ? LINE_GOAL : LINE_NO_PATH);
  }

  if (!context.started) {
    context.started = true;
    pushFrame(context, context.startIndex, 0, patches);
    markCurrent(context, patches);
    return {
      done: false,
      patches,
      meta: {
        line: LINE_INIT,
        visitedCount: context.visitedCount,
        frontierSize: context.stack.length,
        threshold: context.threshold,
      },
    };
  }

  let line = LINE_EXPAND;
  let actions = 0;

  while (actions < context.actionsPerStep && !context.done) {
    actions += 1;

    if (context.stack.length === 0) {
      if (!Number.isFinite(context.nextThreshold)) {
        context.done = true;
        context.solved = false;
        return finish(context, patches, LINE_NO_PATH);
      }

      raiseThreshold(context, patches);
      line = LINE_RAISE;
      // End the step so the new bound (and the cleared wave) is visible.
      break;
    }

    const frame = context.stack[context.stack.length - 1] as IdaFrame;

    if (!frame.entered) {
      const index = frame.index;
      if (
        context.bestGStamp[index] === context.iteration &&
        (context.bestG[index] as number) <= frame.g
      ) {
        popFrame(context, patches);
        continue;
      }

      const f = frame.g + context.heuristic(index);
      if (f > context.threshold) {
        if (f < context.nextThreshold) {
          context.nextThreshold = f;
        }
        popFrame(context, patches);
        line = LINE_PRUNE;
        continue;
      }

      context.bestGStamp[index] = context.iteration;
      context.bestG[index] = frame.g;
      frame.entered = true;
      line = LINE_EXPAND;

      if (context.everExpanded[index] === 0) {
        context.everExpanded[index] = 1;
        context.visitedCount += 1;
      }

      if (context.iterationVisitedFlags[index] === 0) {
        context.iterationVisitedFlags[index] = 1;
        context.iterationVisited.push(index);
        patches.push({ index, overlaySet: OverlayFlag.Visited });
      }

      if (index === context.goalIndex) {
        const path = context.stack.map((entry) => entry.index);
        for (const cell of path) {
          patches.push({
            index: cell,
            overlaySet: OverlayFlag.Path,
            overlayClear: OverlayFlag.Frontier,
          });
        }
        context.stack = [];
        context.done = true;
        context.solved = true;
        context.pathLength = path.length;
        return finish(context, patches, LINE_GOAL);
      }

      continue;
    }

    let pushed = false;
    while (frame.cursor < frame.neighbors.length) {
      const next = frame.neighbors[frame.cursor] as number;
      frame.cursor += 1;

      if (context.inPath[next] === 1) {
        continue;
      }

      pushFrame(context, next, frame.g + 1, patches);
      pushed = true;
      break;
    }

    if (!pushed) {
      popFrame(context, patches);
    }
  }

  markCurrent(context, patches);

  return {
    done: false,
    patches,
    meta: {
      line,
      visitedCount: context.visitedCount,
      frontierSize: context.stack.length,
      threshold: context.threshold,
    },
  };
}

function finish(
  context: IdaContext,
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
      pathLength: context.pathLength,
      threshold: context.threshold,
    },
  };
}

function pushFrame(
  context: IdaContext,
  index: number,
  g: number,
  patches: CellPatch[],
): void {
  const neighbors = getOpenNeighbors(context.grid, index);
  // Move ordering: try the neighbor that looks closest to the goal first.
  neighbors.sort((a, b) => context.heuristic(a) - context.heuristic(b));

  context.inPath[index] = 1;
  context.stack.push({ index, g, neighbors, cursor: 0, entered: false });
  patches.push({ index, overlaySet: OverlayFlag.Frontier });
}

function popFrame(context: IdaContext, patches: CellPatch[]): void {
  const frame = context.stack.pop();
  if (!frame) {
    return;
  }

  context.inPath[frame.index] = 0;
  patches.push({ index: frame.index, overlayClear: OverlayFlag.Frontier });
}

function markCurrent(context: IdaContext, patches: CellPatch[]): void {
  const top = context.stack[context.stack.length - 1];
  if (!top) {
    return;
  }

  context.currentIndex = top.index;
  patches.push({ index: top.index, overlaySet: OverlayFlag.Current });
}

function raiseThreshold(context: IdaContext, patches: CellPatch[]): void {
  for (const index of context.iterationVisited) {
    context.iterationVisitedFlags[index] = 0;
    patches.push({ index, overlayClear: OverlayFlag.Visited });
  }

  context.iterationVisited = [];
  context.threshold = context.nextThreshold;
  context.nextThreshold = Number.POSITIVE_INFINITY;
  context.iteration += 1;
  pushFrame(context, context.startIndex, 0, patches);
}
