export interface GeneratorRunOptions {
  startIndex?: number;
  [key: string]: number | string | boolean | undefined;
}

export interface SolverRunOptions {
  startIndex: number;
  goalIndex: number;
  /**
   * Maximum number of steps the engine will run before its watchdog stops
   * the phase. Incomplete solvers (e.g. random walks) can use it to give up
   * gracefully instead of being cut off.
   */
  stepBudget?: number;
  [key: string]: number | string | boolean | undefined;
}

export interface AlgorithmStepMeta {
  [key: string]: number | string | boolean | undefined;
  line?: number;
  visitedCount?: number;
  frontierSize?: number;
  pathLength?: number;
  solved?: boolean;
}
