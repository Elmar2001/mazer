import { OverlayFlag, type Grid } from "@/core/grid";
import type { CellPatch, StepResult } from "@/core/patches";
import type { SolverPlugin } from "@/core/plugins/SolverPlugin";
import type { AlgorithmStepMeta, SolverRunOptions } from "@/core/plugins/types";
import { buildPath, getOpenNeighbors } from "@/core/plugins/solvers/helpers";

/**
 * Frontier-based exploration (robot-mapping style): the agent only knows the
 * cells it has seen, walks to the nearest "frontier" (a known cell bordering
 * unknown territory), and switches to known-map navigation once the goal has
 * been seen.
 *
 * The frontier is maintained incrementally with a per-cell count of unknown
 * neighbours, so each move costs O(degree) instead of rescanning the whole
 * grid, and only frontier changes are emitted as patches.
 *
 * Pseudocode lines: 1 reveal start, 2 frontier update, 3 BFS to nearest
 * frontier, 4 move + reveal, 5 navigate to known goal, 6 trace final path.
 */

interface FrontierContext {
  grid: Grid;
  startIndex: number;
  goalIndex: number;
  started: boolean;
  currentIndex: number;
  known: Uint8Array;
  knownCount: number;
  unknownNeighbors: Uint8Array;
  frontierFlags: Uint8Array;
  frontierCount: number;
  phase: "explore" | "navigate" | "done";
  plannedPath: number[];
  plannedCursor: number;
  solved: boolean;
  pathLength: number;
}

const LINE_REVEAL_START = 1;
const LINE_PLAN_EXPLORE = 3;
const LINE_MOVE = 4;
const LINE_NAVIGATE = 5;
const LINE_TRACE = 6;

export const frontierExplorerSolver: SolverPlugin<
  SolverRunOptions,
  AlgorithmStepMeta
> = {
  id: "frontier-explorer",
  label: "Frontier-Based Exploration",
  create({ grid, options }) {
    const context: FrontierContext = {
      grid,
      startIndex: options.startIndex,
      goalIndex: options.goalIndex,
      started: false,
      currentIndex: options.startIndex,
      known: new Uint8Array(grid.cellCount),
      knownCount: 0,
      unknownNeighbors: new Uint8Array(grid.cellCount),
      frontierFlags: new Uint8Array(grid.cellCount),
      frontierCount: 0,
      phase: "explore",
      plannedPath: [],
      plannedCursor: 0,
      solved: false,
      pathLength: 0,
    };

    return {
      step: () => stepFrontierExplorer(context),
    };
  },
};

function stepFrontierExplorer(context: FrontierContext): StepResult<AlgorithmStepMeta> {
  const patches: CellPatch[] = [];

  if (!context.started) {
    context.started = true;
    revealAround(context, context.startIndex, patches);
    if (context.known[context.goalIndex] === 1) {
      context.phase = "navigate";
    }
    patches.push({ index: context.currentIndex, overlaySet: OverlayFlag.Current });
    return result(context, patches, LINE_REVEAL_START);
  }

  patches.push({ index: context.currentIndex, overlayClear: OverlayFlag.Current });

  if (context.phase === "done") {
    return result(context, patches, LINE_TRACE);
  }

  let line = LINE_MOVE;

  if (context.phase === "explore") {
    if (context.plannedCursor >= context.plannedPath.length) {
      const target = nearestFrontier(context);
      if (target === -1) {
        // Nothing left to explore and the goal was never seen: no path.
        context.phase = "done";
        context.solved = false;
        return result(context, patches, LINE_TRACE);
      }

      context.plannedPath = knownPath(context, context.currentIndex, target);
      context.plannedCursor = 1;
      line = LINE_PLAN_EXPLORE;
    }

    moveAlongPlan(context);
    revealAround(context, context.currentIndex, patches);

    if (context.known[context.goalIndex] === 1) {
      context.phase = "navigate";
      context.plannedPath = [];
      context.plannedCursor = 0;
    }
  } else if (context.phase === "navigate" && context.currentIndex !== context.goalIndex) {
    if (context.plannedCursor >= context.plannedPath.length) {
      context.plannedPath = knownPath(context, context.currentIndex, context.goalIndex);
      context.plannedCursor = 1;
    }

    moveAlongPlan(context);
    revealAround(context, context.currentIndex, patches);
    line = LINE_NAVIGATE;
  }

  if (context.currentIndex === context.goalIndex) {
    const finalPath = knownPath(context, context.startIndex, context.goalIndex);
    for (const index of finalPath) {
      patches.push({ index, overlaySet: OverlayFlag.Path });
    }

    context.pathLength = finalPath.length;
    context.solved = finalPath.length > 0;
    context.phase = "done";
    return result(context, patches, LINE_TRACE);
  }

  patches.push({
    index: context.currentIndex,
    overlaySet: OverlayFlag.Current | OverlayFlag.Visited,
  });

  return result(context, patches, line);
}

function result(
  context: FrontierContext,
  patches: CellPatch[],
  line: number,
): StepResult<AlgorithmStepMeta> {
  const done = context.phase === "done";
  return {
    done,
    patches,
    meta: {
      line,
      visitedCount: context.knownCount,
      frontierSize: done ? 0 : context.frontierCount,
      solved: context.solved,
      pathLength: context.pathLength,
    },
  };
}

function moveAlongPlan(context: FrontierContext): void {
  if (context.plannedCursor >= context.plannedPath.length) {
    return;
  }

  context.currentIndex = context.plannedPath[context.plannedCursor] as number;
  context.plannedCursor += 1;
}

/** Marks `index` and its traversable neighbours as known. */
function revealAround(
  context: FrontierContext,
  index: number,
  patches: CellPatch[],
): void {
  revealCell(context, index, patches);
  for (const neighbor of getOpenNeighbors(context.grid, index)) {
    revealCell(context, neighbor, patches);
  }
}

function revealCell(
  context: FrontierContext,
  index: number,
  patches: CellPatch[],
): void {
  if (context.known[index] === 1) {
    return;
  }

  context.known[index] = 1;
  context.knownCount += 1;
  patches.push({ index, overlaySet: OverlayFlag.Visited });

  let unknown = 0;
  for (const neighbor of getOpenNeighbors(context.grid, index)) {
    if (context.known[neighbor] === 1) {
      // `index` was one of this neighbour's unknown cells.
      const remaining = (context.unknownNeighbors[neighbor] as number) - 1;
      context.unknownNeighbors[neighbor] = Math.max(0, remaining);
      if (remaining <= 0) {
        setFrontier(context, neighbor, false, patches);
      }
    } else {
      unknown += 1;
    }
  }

  context.unknownNeighbors[index] = unknown;
  setFrontier(context, index, unknown > 0, patches);
}

function setFrontier(
  context: FrontierContext,
  index: number,
  isFrontier: boolean,
  patches: CellPatch[],
): void {
  const flag = isFrontier ? 1 : 0;
  if (context.frontierFlags[index] === flag) {
    return;
  }

  context.frontierFlags[index] = flag;
  context.frontierCount += isFrontier ? 1 : -1;
  patches.push(
    isFrontier
      ? { index, overlaySet: OverlayFlag.Frontier }
      : { index, overlayClear: OverlayFlag.Frontier },
  );
}

/** BFS through known cells to the closest frontier cell (-1 if none). */
function nearestFrontier(context: FrontierContext): number {
  if (context.frontierCount === 0) {
    return -1;
  }

  const visited = new Uint8Array(context.grid.cellCount);
  const queue = [context.currentIndex];
  visited[context.currentIndex] = 1;

  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head] as number;
    if (context.frontierFlags[cell] === 1) {
      return cell;
    }

    for (const neighbor of getOpenNeighbors(context.grid, cell)) {
      if (context.known[neighbor] === 0 || visited[neighbor] === 1) {
        continue;
      }

      visited[neighbor] = 1;
      queue.push(neighbor);
    }
  }

  return -1;
}

/** Shortest path between two cells using only known cells. */
function knownPath(context: FrontierContext, start: number, goal: number): number[] {
  const parents = new Int32Array(context.grid.cellCount).fill(-1);
  parents[start] = start;
  const queue = [start];

  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head] as number;
    if (cell === goal) {
      return buildPath(start, goal, parents);
    }

    for (const neighbor of getOpenNeighbors(context.grid, cell)) {
      if (context.known[neighbor] === 0 || parents[neighbor] !== -1) {
        continue;
      }

      parents[neighbor] = cell;
      queue.push(neighbor);
    }
  }

  return [];
}
