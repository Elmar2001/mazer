import type { SolverPlugin } from "@/core/plugins/SolverPlugin";
import type { AlgorithmStepMeta, SolverRunOptions } from "@/core/plugins/types";
import { createBestFirstSearch } from "@/core/plugins/solvers/bestFirstSearch";

/**
 * Inflating the heuristic trades optimality for speed: paths are at most
 * HEURISTIC_WEIGHT times longer than optimal, usually with far fewer
 * expansions.
 */
const HEURISTIC_WEIGHT = 1.15;

export const weightedAStarSolver: SolverPlugin<
  SolverRunOptions,
  AlgorithmStepMeta
> = {
  id: "weighted-astar",
  label: "Weighted A* (Greedy-Biased)",
  tier: "alias",
  implementationKind: "alias",
  aliasOf: "astar",
  create({ grid, options }) {
    return createBestFirstSearch(grid, options, {
      heuristic: "manhattan",
      heuristicWeight: HEURISTIC_WEIGHT,
      usePathCost: true,
    });
  },
};
