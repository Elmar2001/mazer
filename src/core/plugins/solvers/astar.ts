import type { SolverPlugin } from "@/core/plugins/SolverPlugin";
import type { AlgorithmStepMeta, SolverRunOptions } from "@/core/plugins/types";
import { createBestFirstSearch } from "@/core/plugins/solvers/bestFirstSearch";

/** A*: f = g + h with an admissible Manhattan heuristic (optimal paths). */
export const aStarSolver: SolverPlugin<SolverRunOptions, AlgorithmStepMeta> = {
  id: "astar",
  label: "A* Search",
  create({ grid, options }) {
    return createBestFirstSearch(grid, options, {
      heuristic: "manhattan",
      heuristicWeight: 1,
      usePathCost: true,
    });
  },
};
