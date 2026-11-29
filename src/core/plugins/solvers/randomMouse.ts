import { OverlayFlag, type Grid } from "@/core/grid";
import type { CellPatch } from "@/core/patches";
import type { SolverPlugin } from "@/core/plugins/SolverPlugin";
import type { AlgorithmStepMeta, SolverRunOptions } from "@/core/plugins/types";
import { buildPath, getOpenNeighbors } from "@/core/plugins/solvers/helpers";
import type { RandomSource } from "@/core/rng";

/**
 * Classic "random mouse": follow the current passage and only choose
 * randomly at junctions, never reversing unless the passage dead-ends.
 * A memoryless random walk (which may reverse at every step) needs
 * O(n^2) moves on long corridors and practically never finishes large
 * mazes; the classic rule crosses corridors in a single sweep.
 *
 * The mouse has no memory, so its time to reach the goal is heavy-tailed.
 * It keeps going for almost the whole step budget the engine grants
 * (`options.stepBudget`) and then gives up, reported as unsolved, instead of
 * being cut off by the engine watchdog. Without a budget it falls back to
 * FALLBACK_MOVES_PER_CELL moves per cell.
 */
const FALLBACK_MOVES_PER_CELL = 60;
/** Steps kept in reserve below the engine budget (start step + final step). */
const BUDGET_RESERVE_STEPS = 4;

interface RandomMouseContext {
  grid: Grid;
  rng: RandomSource;
  startIndex: number;
  goalIndex: number;
  started: boolean;
  current: number;
  previous: number;
  moves: number;
  maxMoves: number;
  parents: Int32Array;
  discovered: Uint8Array;
  visited: Uint8Array;
  visitedCount: number;
}

export const randomMouseSolver: SolverPlugin<SolverRunOptions, AlgorithmStepMeta> = {
  id: "random-mouse",
  label: "Random Mouse",
  create({ grid, rng, options }) {
    const parents = new Int32Array(grid.cellCount);
    parents.fill(-1);

    const context: RandomMouseContext = {
      grid,
      rng,
      startIndex: options.startIndex,
      goalIndex: options.goalIndex,
      started: false,
      current: options.startIndex,
      previous: -1,
      moves: 0,
      maxMoves: resolveMoveLimit(options.stepBudget, grid.cellCount),
      parents,
      discovered: new Uint8Array(grid.cellCount),
      visited: new Uint8Array(grid.cellCount),
      visitedCount: 0,
    };

    return {
      step: () => stepRandomMouse(context),
    };
  },
};

function stepRandomMouse(context: RandomMouseContext) {
  const patches: CellPatch[] = [];

  if (!context.started) {
    context.started = true;
    context.discovered[context.startIndex] = 1;
    context.visited[context.startIndex] = 1;
    context.visitedCount = 1;
    context.parents[context.startIndex] = context.startIndex;

    patches.push({
      index: context.startIndex,
      overlaySet: OverlayFlag.Visited | OverlayFlag.Frontier | OverlayFlag.Current,
    });

    if (context.startIndex === context.goalIndex) {
      patches.push({
        index: context.startIndex,
        overlaySet: OverlayFlag.Path,
        overlayClear: OverlayFlag.Current | OverlayFlag.Frontier,
      });

      return {
        done: true,
        patches,
        meta: {
          line: 1,
          solved: true,
          pathLength: 1,
          visitedCount: context.visitedCount,
          frontierSize: 0,
        },
      };
    }

    return {
      done: false,
      patches,
      meta: {
        line: 1,
        visitedCount: context.visitedCount,
        frontierSize: 1,
      },
    };
  }

  patches.push({
    index: context.current,
    overlayClear: OverlayFlag.Current | OverlayFlag.Frontier,
  });

  if (context.current === context.goalIndex) {
    const path = buildPath(context.startIndex, context.goalIndex, context.parents);
    for (const cell of path) {
      patches.push({ index: cell, overlaySet: OverlayFlag.Path });
    }

    return {
      done: true,
      patches,
      meta: {
        line: 5,
        solved: true,
        pathLength: path.length,
        visitedCount: context.visitedCount,
        frontierSize: 0,
      },
    };
  }

  const options = getOpenNeighbors(context.grid, context.current);
  if (options.length === 0 || context.moves >= context.maxMoves) {
    return {
      done: true,
      patches,
      meta: {
        line: 6,
        solved: false,
        visitedCount: context.visitedCount,
        frontierSize: 0,
      },
    };
  }

  const forward =
    options.length > 1
      ? options.filter((neighbor) => neighbor !== context.previous)
      : options;
  const previous = context.current;
  const next = forward[context.rng.nextInt(forward.length)] as number;
  context.previous = previous;
  context.current = next;
  context.moves += 1;

  if (context.discovered[next] === 0) {
    context.discovered[next] = 1;
    context.parents[next] = previous;
  }

  if (context.visited[next] === 0) {
    context.visited[next] = 1;
    context.visitedCount += 1;
  }

  patches.push({
    index: next,
    overlaySet: OverlayFlag.Visited | OverlayFlag.Frontier | OverlayFlag.Current,
  });

  if (next === context.goalIndex) {
    const path = buildPath(context.startIndex, context.goalIndex, context.parents);
    if (path.length > 0) {
      for (const cell of path) {
        patches.push({ index: cell, overlaySet: OverlayFlag.Path });
      }
    }

    patches.push({
      index: next,
      overlayClear: OverlayFlag.Current | OverlayFlag.Frontier,
    });

    return {
      done: true,
      patches,
      meta: {
        line: 5,
        solved: path.length > 0,
        pathLength: path.length,
        visitedCount: context.visitedCount,
        frontierSize: 0,
      },
    };
  }

  return {
    done: false,
    patches,
    meta: {
      line: 3,
      visitedCount: context.visitedCount,
      frontierSize: 1,
    },
  };
}

function resolveMoveLimit(stepBudget: number | undefined, cellCount: number): number {
  if (typeof stepBudget === "number" && Number.isFinite(stepBudget) && stepBudget > 0) {
    return Math.max(1, Math.floor(stepBudget) - BUDGET_RESERVE_STEPS);
  }

  return Math.max(1_000, cellCount * FALLBACK_MOVES_PER_CELL);
}
