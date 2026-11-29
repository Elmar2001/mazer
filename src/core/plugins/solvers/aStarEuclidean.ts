import type { SolverPlugin } from "@/core/plugins/SolverPlugin";
import type { AlgorithmStepMeta, SolverRunOptions } from "@/core/plugins/types";
import { createBestFirstSearch } from "@/core/plugins/solvers/bestFirstSearch";

/**
 * A* with the straight-line (Euclidean) heuristic. Still admissible on a
 * 4-connected grid, but weaker than Manhattan, so it expands more cells.
 */
export const aStarEuclideanSolver: SolverPlugin<
  SolverRunOptions,
  AlgorithmStepMeta
> = {
  id: "astar-euclidean",
  label: "A* (Euclidean Heuristic)",
  tier: "alias",
  implementationKind: "alias",
  aliasOf: "astar",
  create({ grid, options }) {
    return createBestFirstSearch(grid, options, {
      heuristic: "euclidean",
      heuristicWeight: 1,
      usePathCost: true,
    });
  },
};
