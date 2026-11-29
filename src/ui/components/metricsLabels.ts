import type { SolverBattleMetrics, SolverRunMetrics } from "@/engine/types";

function compareRuns(a: SolverRunMetrics, b: SolverRunMetrics): number {
  // Fewer steps wins the race; ties fall back to the shorter path, then to
  // the smaller explored area.
  if (a.stepCount !== b.stepCount) return a.stepCount - b.stepCount;
  if (a.pathLength !== b.pathLength) return a.pathLength - b.pathLength;
  return a.visitedCount - b.visitedCount;
}

export function battleWinnerLabel(battle: SolverBattleMetrics): string {
  const { solverA, solverB } = battle;

  if (!solverA.done || !solverB.done) {
    if (solverA.solved && !solverB.solved) return `${solverA.label} reached the goal`;
    if (solverB.solved && !solverA.solved) return `${solverB.label} reached the goal`;
    return "Racing…";
  }

  if (solverA.solved && !solverB.solved) return `${solverA.label} wins`;
  if (solverB.solved && !solverA.solved) return `${solverB.label} wins`;
  if (!solverA.solved && !solverB.solved) return "No winner";

  const order = compareRuns(solverA, solverB);
  if (order === 0) return "Tie";

  const [winner, loser] = order < 0 ? [solverA, solverB] : [solverB, solverA];
  const stepMargin = loser.stepCount - winner.stepCount;
  return stepMargin > 0
    ? `${winner.label} wins by ${stepMargin.toLocaleString("en-US")} step${stepMargin === 1 ? "" : "s"}`
    : `${winner.label} wins (shorter path)`;
}

export function solverStatus(run: SolverRunMetrics): string {
  if (run.solved) return "Solved";
  if (run.done) return "No path";
  return "Running";
}

/** "optimal", "+3", or null when it cannot be judged yet. */
export function pathQualityLabel(pathLength: number, shortestPathLength: number | undefined): string | null {
  if (!shortestPathLength || pathLength <= 0) {
    return null;
  }

  const extra = pathLength - shortestPathLength;
  return extra <= 0 ? "optimal" : `+${extra.toLocaleString("en-US")}`;
}
