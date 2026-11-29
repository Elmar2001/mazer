import { OverlayFlag, type Grid } from "@/core/grid";
import type { CellPatch, StepResult } from "@/core/patches";
import type { SolverStepper } from "@/core/plugins/SolverPlugin";
import type { AlgorithmStepMeta, SolverRunOptions } from "@/core/plugins/types";
import {
  buildPath,
  createDistanceHeuristic,
  getOpenNeighbors,
  MinHeap,
  type HeuristicKind,
} from "@/core/plugins/solvers/helpers";

/**
 * Shared engine for the priority-queue family of solvers
 * (Dijkstra, A*, A* Euclidean, Weighted A*, Greedy Best-First).
 *
 * Priority = (usePathCost ? g : 0) + heuristicWeight * h. The open set is a
 * binary heap with lazy deletion, so each step costs O(log n) instead of the
 * O(n) linear scan the individual solvers used before. Ties prefer the
 * deeper node (larger g), which keeps A* from fanning out across equal-f
 * plateaus, and then fall back to FIFO order.
 *
 * Pseudocode lines (shared by all five solvers):
 *   1 seed open set, 2 open set empty -> no path, 3 pick best node,
 *   4 goal reached -> reconstruct, 5 relax neighbors.
 */
export interface BestFirstSearchConfig {
  /** Multiplier applied to the heuristic; 0 disables it (Dijkstra). */
  heuristicWeight: number;
  /** When false the path cost is ignored (greedy best-first search). */
  usePathCost: boolean;
  heuristic: HeuristicKind;
}

const LINE_SEED = 1;
const LINE_EMPTY = 2;
const LINE_GOAL = 4;
const LINE_RELAX = 5;

export function createBestFirstSearch(
  grid: Grid,
  options: SolverRunOptions,
  config: BestFirstSearchConfig,
): SolverStepper<AlgorithmStepMeta> {
  const { startIndex, goalIndex } = options;
  const cellCount = grid.cellCount;
  const heuristic =
    config.heuristicWeight > 0
      ? createDistanceHeuristic(grid, goalIndex, config.heuristic)
      : () => 0;
  const pathCost = new Float64Array(cellCount).fill(Number.POSITIVE_INFINITY);
  const parents = new Int32Array(cellCount).fill(-1);
  const inOpenSet = new Uint8Array(cellCount);
  const closed = new Uint8Array(cellCount);
  const open = new MinHeap();

  let started = false;
  let finished = false;
  let solved = false;
  let pathLength = 0;
  let currentIndex = -1;
  let visitedCount = 0;
  let frontierSize = 0;

  const priorityOf = (index: number, cost: number): number =>
    (config.usePathCost ? cost : 0) + config.heuristicWeight * heuristic(index);

  const meta = (line: number, extra: Partial<AlgorithmStepMeta> = {}): AlgorithmStepMeta => ({
    line,
    visitedCount,
    frontierSize,
    ...extra,
  });

  const step = (): StepResult<AlgorithmStepMeta> => {
    const patches: CellPatch[] = [];

    if (!started) {
      started = true;
      pathCost[startIndex] = 0;
      parents[startIndex] = startIndex;
      open.push(priorityOf(startIndex, 0), 0, startIndex);
      inOpenSet[startIndex] = 1;
      frontierSize = 1;
      patches.push({ index: startIndex, overlaySet: OverlayFlag.Frontier });
      return { done: false, patches, meta: meta(LINE_SEED) };
    }

    if (currentIndex !== -1) {
      patches.push({ index: currentIndex, overlayClear: OverlayFlag.Current });
      currentIndex = -1;
    }

    if (finished) {
      return {
        done: true,
        patches,
        meta: meta(solved ? LINE_GOAL : LINE_EMPTY, { solved, pathLength }),
      };
    }

    // Lazy deletion: stale heap entries belong to already-closed cells.
    let node = -1;
    while (open.size > 0) {
      const candidate = open.pop();
      if (closed[candidate] === 0) {
        node = candidate;
        break;
      }
    }

    if (node === -1) {
      finished = true;
      frontierSize = 0;
      return { done: true, patches, meta: meta(LINE_EMPTY, { solved: false }) };
    }

    closed[node] = 1;
    inOpenSet[node] = 0;
    frontierSize -= 1;
    visitedCount += 1;
    currentIndex = node;
    patches.push({
      index: node,
      overlaySet: OverlayFlag.Visited | OverlayFlag.Current,
      overlayClear: OverlayFlag.Frontier,
    });

    if (node === goalIndex) {
      const path = buildPath(startIndex, goalIndex, parents);
      for (const index of path) {
        patches.push({ index, overlaySet: OverlayFlag.Path });
      }

      patches.push({ index: node, overlayClear: OverlayFlag.Current });
      currentIndex = -1;
      finished = true;
      solved = path.length > 0;
      pathLength = path.length;

      return { done: true, patches, meta: meta(LINE_GOAL, { solved, pathLength }) };
    }

    const nextCost = (pathCost[node] as number) + 1;
    for (const neighbor of getOpenNeighbors(grid, node)) {
      if (closed[neighbor] === 1) {
        continue;
      }

      if (config.usePathCost) {
        if (nextCost >= (pathCost[neighbor] as number)) {
          continue;
        }
      } else if (parents[neighbor] !== -1) {
        // Greedy best-first keeps the first discovery of every cell.
        continue;
      }

      pathCost[neighbor] = nextCost;
      parents[neighbor] = node;
      open.push(priorityOf(neighbor, nextCost), -nextCost, neighbor);

      if (inOpenSet[neighbor] === 0) {
        inOpenSet[neighbor] = 1;
        frontierSize += 1;
        patches.push({ index: neighbor, overlaySet: OverlayFlag.Frontier });
      }
    }

    return { done: false, patches, meta: meta(LINE_RELAX) };
  };

  return { step };
}
