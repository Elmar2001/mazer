import { describe, expect, it } from "vitest";

import type { SolverBattleMetrics, SolverRunMetrics } from "@/engine/types";
import {
  battleWinnerLabel,
  pathQualityLabel,
  solverStatus,
} from "@/ui/components/metricsLabels";

function run(overrides: Partial<SolverRunMetrics>): SolverRunMetrics {
  return {
    id: "bfs",
    label: "BFS",
    activeLine: null,
    stepCount: 100,
    visitedCount: 90,
    frontierSize: 0,
    pathLength: 40,
    elapsedMs: 0,
    computeMs: 0,
    actualStepsPerSec: 0,
    patchCount: 0,
    dirtyCellCount: 0,
    avgPatchesPerStep: 0,
    avgDirtyCellsPerStep: 0,
    solved: true,
    done: true,
    ...overrides,
  };
}

function battle(a: Partial<SolverRunMetrics>, b: Partial<SolverRunMetrics>): SolverBattleMetrics {
  return {
    enabled: true,
    solverA: run({ label: "Alpha", ...a }),
    solverB: run({ id: "astar", label: "Beta", ...b }),
  };
}

describe("battleWinnerLabel", () => {
  it("is still racing while either solver runs", () => {
    expect(battleWinnerLabel(battle({ done: false, solved: false }, { done: false, solved: false }))).toBe("Racing…");
  });

  it("calls out the first solver to reach the goal mid-race", () => {
    expect(battleWinnerLabel(battle({ done: true }, { done: false, solved: false }))).toBe("Alpha reached the goal");
  });

  it("awards the race to the solver that needed fewer steps, with the margin", () => {
    expect(battleWinnerLabel(battle({ stepCount: 120 }, { stepCount: 100 }))).toBe("Beta wins by 20 steps");
    expect(battleWinnerLabel(battle({ stepCount: 99 }, { stepCount: 100 }))).toBe("Alpha wins by 1 step");
  });

  it("breaks step ties on path length, then reports a tie", () => {
    expect(battleWinnerLabel(battle({ pathLength: 50 }, { pathLength: 40 }))).toBe("Beta wins (shorter path)");
    expect(battleWinnerLabel(battle({}, {}))).toBe("Tie");
  });

  it("handles one or both solvers failing", () => {
    expect(battleWinnerLabel(battle({ solved: false }, {}))).toBe("Beta wins");
    expect(battleWinnerLabel(battle({ solved: false }, { solved: false }))).toBe("No winner");
  });
});

describe("pathQualityLabel / solverStatus", () => {
  it("labels optimal and longer-than-optimal paths", () => {
    expect(pathQualityLabel(40, 40)).toBe("optimal");
    expect(pathQualityLabel(47, 40)).toBe("+7");
    expect(pathQualityLabel(0, 40)).toBeNull();
    expect(pathQualityLabel(40, 0)).toBeNull();
  });

  it("reports solver status", () => {
    expect(solverStatus(run({}))).toBe("Solved");
    expect(solverStatus(run({ solved: false }))).toBe("No path");
    expect(solverStatus(run({ solved: false, done: false }))).toBe("Running");
  });
});
