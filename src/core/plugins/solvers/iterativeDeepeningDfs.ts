import { OverlayFlag, type Grid } from "@/core/grid";
import type { CellPatch, StepResult } from "@/core/patches";
import type { SolverPlugin } from "@/core/plugins/SolverPlugin";
import type { AlgorithmStepMeta, SolverRunOptions } from "@/core/plugins/types";
import { getOpenNeighbors } from "@/core/plugins/solvers/helpers";

/**
 * Iterative Deepening DFS: depth-limited DFS with a limit that grows by one
 * until the goal is found.
 *
 * Implementation notes:
 * - Explicit stack instead of recursion: a recursive search overflows the JS
 *   call stack on long corridors (unicursal or spiral mazes on large grids).
 * - The search runs in bounded batches of actions per step instead of one
 *   whole iteration per step, so a single step never stalls the frame loop.
 * - Per-iteration best-depth table: a cell reached again at an equal or
 *   greater depth is pruned, which avoids the exponential blowup of plain
 *   tree-search IDDFS on loopy mazes.
 * - If an iteration cuts nothing off at the depth limit, or reaches no cell
 *   the previous iteration did not, the whole reachable region has been
 *   explored and no path exists (the original searched up to `cellCount`
 *   iterations before giving up).
 *
 * Pseudocode lines: 1 init limit, 2 depth-limited DFS, 3 goal found,
 * 4 raise limit, 5 no path.
 */

interface DlsFrame {
  index: number;
  depth: number;
  neighbors: number[];
  cursor: number;
  entered: boolean;
}

interface IddfsContext {
  grid: Grid;
  startIndex: number;
  goalIndex: number;
  actionsPerStep: number;
  depthLimit: number;
  iteration: number;
  cutoff: boolean;
  enteredCount: number;
  previousEnteredCount: number;
  started: boolean;
  done: boolean;
  solved: boolean;
  pathLength: number;
  stack: DlsFrame[];
  inPath: Uint8Array;
  bestDepth: Uint32Array;
  bestDepthStamp: Uint32Array;
  seen: Uint8Array;
  visitedCount: number;
  currentIndex: number;
}

const LINE_INIT = 1;
const LINE_SEARCH = 2;
const LINE_GOAL = 3;
const LINE_DEEPEN = 4;
const LINE_NO_PATH = 5;

export const iterativeDeepeningDfsSolver: SolverPlugin<
  SolverRunOptions,
  AlgorithmStepMeta
> = {
  id: "iterative-deepening-dfs",
  label: "Iterative Deepening DFS (IDDFS)",
  create({ grid, options }) {
    const context: IddfsContext = {
      grid,
      startIndex: options.startIndex,
      goalIndex: options.goalIndex,
      // One iteration re-walks every cell within the limit, so a step covers
      // a sizeable slice of an iteration (about half a grid's worth).
      actionsPerStep: Math.min(4_000, Math.max(64, Math.round(grid.cellCount / 2))),
      depthLimit: 0,
      iteration: 1,
      cutoff: false,
      enteredCount: 0,
      previousEnteredCount: -1,
      started: false,
      done: false,
      solved: false,
      pathLength: 0,
      stack: [],
      inPath: new Uint8Array(grid.cellCount),
      bestDepth: new Uint32Array(grid.cellCount),
      bestDepthStamp: new Uint32Array(grid.cellCount),
      seen: new Uint8Array(grid.cellCount),
      visitedCount: 0,
      currentIndex: -1,
    };

    return {
      step: () => stepIddfs(context),
    };
  },
};

function stepIddfs(context: IddfsContext): StepResult<AlgorithmStepMeta> {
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
        depthLimit: context.depthLimit,
      },
    };
  }

  let line = LINE_SEARCH;
  let actions = 0;

  while (actions < context.actionsPerStep && !context.done) {
    actions += 1;

    if (context.stack.length === 0) {
      if (!context.cutoff || context.enteredCount === context.previousEnteredCount) {
        context.done = true;
        context.solved = false;
        return finish(context, patches, LINE_NO_PATH);
      }

      context.depthLimit += 1;
      context.iteration += 1;
      context.cutoff = false;
      context.previousEnteredCount = context.enteredCount;
      context.enteredCount = 0;
      pushFrame(context, context.startIndex, 0, patches);
      line = LINE_DEEPEN;
      break;
    }

    const frame = context.stack[context.stack.length - 1] as DlsFrame;

    if (!frame.entered) {
      const index = frame.index;
      if (
        context.bestDepthStamp[index] === context.iteration &&
        (context.bestDepth[index] as number) <= frame.depth
      ) {
        popFrame(context, patches);
        continue;
      }

      if (context.bestDepthStamp[index] !== context.iteration) {
        context.enteredCount += 1;
      }
      context.bestDepthStamp[index] = context.iteration;
      context.bestDepth[index] = frame.depth;
      frame.entered = true;

      if (context.seen[index] === 0) {
        context.seen[index] = 1;
        context.visitedCount += 1;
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

      if (frame.depth >= context.depthLimit) {
        if (frame.neighbors.some((neighbor) => context.inPath[neighbor] === 0)) {
          context.cutoff = true;
        }
        popFrame(context, patches);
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

      pushFrame(context, next, frame.depth + 1, patches);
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
      depthLimit: context.depthLimit,
    },
  };
}

function finish(
  context: IddfsContext,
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
      depthLimit: context.depthLimit,
    },
  };
}

function pushFrame(
  context: IddfsContext,
  index: number,
  depth: number,
  patches: CellPatch[],
): void {
  context.inPath[index] = 1;
  context.stack.push({
    index,
    depth,
    neighbors: getOpenNeighbors(context.grid, index),
    cursor: 0,
    entered: false,
  });
  patches.push({ index, overlaySet: OverlayFlag.Frontier });
}

function popFrame(context: IddfsContext, patches: CellPatch[]): void {
  const frame = context.stack.pop();
  if (!frame) {
    return;
  }

  context.inPath[frame.index] = 0;
  patches.push({ index: frame.index, overlayClear: OverlayFlag.Frontier });
}

function markCurrent(context: IddfsContext, patches: CellPatch[]): void {
  const top = context.stack[context.stack.length - 1];
  if (!top) {
    return;
  }

  context.currentIndex = top.index;
  patches.push({ index: top.index, overlaySet: OverlayFlag.Current });
}
