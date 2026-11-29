import type { SolverPlugin } from "@/core/plugins/SolverPlugin";
import type { AlgorithmStepMeta, SolverRunOptions } from "@/core/plugins/types";
import { createBestFirstSearch } from "@/core/plugins/solvers/bestFirstSearch";

/** Dijkstra: uniform-cost search ordered purely by distance from start. */
export const dijkstraSolver: SolverPlugin<SolverRunOptions, AlgorithmStepMeta> = {
  id: "dijkstra",
  label: "Dijkstra",
  create({ grid, options }) {
    return createBestFirstSearch(grid, options, {
      heuristic: "manhattan",
      heuristicWeight: 0,
      usePathCost: true,
    });
  },
};
