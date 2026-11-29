import type { SolverPlugin } from "@/core/plugins/SolverPlugin";
import type { AlgorithmStepMeta, SolverRunOptions } from "@/core/plugins/types";
import { createBestFirstSearch } from "@/core/plugins/solvers/bestFirstSearch";

/**
 * Greedy best-first: always expands the cell that looks closest to the goal,
 * ignoring the distance already travelled. Fast, but paths are not optimal.
 */
export const greedyBestFirstSolver: SolverPlugin<
  SolverRunOptions,
  AlgorithmStepMeta
> = {
  id: "greedy-best-first",
  label: "Greedy Best-First",
  create({ grid, options }) {
    return createBestFirstSearch(grid, options, {
      heuristic: "manhattan",
      heuristicWeight: 1,
      usePathCost: false,
    });
  },
};
