import { describe, expect, it } from "vitest";

import { computeStepBudget } from "@/config/limits";
import { applyCellPatch, createGrid, type Grid } from "@/core/grid";
import type { StepResult } from "@/core/patches";
import { generatorPlugins } from "@/core/plugins/generators";
import { solverPlugins } from "@/core/plugins/solvers";
import { createSeededRandom } from "@/core/rng";
import { ALGORITHM_DOCS } from "@/ui/docs/algorithmDocs";
import { GENERATOR_PSEUDOCODE } from "@/ui/docs/generatorPseudocode";
import { SOLVER_PSEUDOCODE } from "@/ui/docs/solverPseudocode";

describe("algorithm catalog coverage", () => {
  it("documents every registered generator and solver plugin", () => {
    const docsById = new Set(ALGORITHM_DOCS.map((doc) => doc.id));

    for (const plugin of generatorPlugins) {
      expect(docsById.has(plugin.id)).toBe(true);
    }

    for (const plugin of solverPlugins) {
      expect(docsById.has(plugin.id)).toBe(true);
    }
  });

  it("does not contain stale algorithm docs ids", () => {
    const pluginIds = new Set([
      ...generatorPlugins.map((plugin) => plugin.id),
      ...solverPlugins.map((plugin) => plugin.id),
    ]);

    for (const doc of ALGORITHM_DOCS) {
      expect(pluginIds.has(doc.id)).toBe(true);
    }
  });

  it("has pseudocode entries for every plugin", () => {
    const generatorPseudoIds = new Set(Object.keys(GENERATOR_PSEUDOCODE));
    const solverPseudoIds = new Set(Object.keys(SOLVER_PSEUDOCODE));

    for (const plugin of generatorPlugins) {
      expect(generatorPseudoIds.has(plugin.id)).toBe(true);
    }

    for (const plugin of solverPlugins) {
      expect(solverPseudoIds.has(plugin.id)).toBe(true);
    }
  });

  it("has valid alias metadata for generators and solvers", () => {
    const generatorIds = new Set(generatorPlugins.map((plugin) => plugin.id));
    const solverIds = new Set(solverPlugins.map((plugin) => plugin.id));

    for (const plugin of generatorPlugins) {
      if (plugin.implementationKind !== "alias") {
        continue;
      }

      expect(typeof plugin.aliasOf).toBe("string");
      expect(plugin.aliasOf).not.toBe(plugin.id);
      expect(generatorIds.has(plugin.aliasOf as string)).toBe(true);
    }

    for (const plugin of solverPlugins) {
      if (plugin.implementationKind !== "alias") {
        continue;
      }

      expect(typeof plugin.aliasOf).toBe("string");
      expect(plugin.aliasOf).not.toBe(plugin.id);
      expect(solverIds.has(plugin.aliasOf as string)).toBe(true);
    }
  });

  it("has topology metadata for generators and compatibility metadata for solvers", () => {
    for (const plugin of generatorPlugins) {
      expect(plugin.tier).toBeDefined();
      expect(plugin.topologyOut).toBeDefined();
    }

    for (const plugin of solverPlugins) {
      expect(plugin.tier).toBeDefined();
      expect(plugin.solverCompatibility).toBeDefined();
      expect(plugin.solverCompatibility?.topologies.length).toBeGreaterThan(0);
      expect(plugin.solverCompatibility?.guarantee).toBeDefined();
    }
  });
});

describe("trace line contract", () => {
  function collectLines(
    stepper: { step: () => StepResult },
    grid: Grid,
    maxSteps: number,
  ): { lines: Set<unknown>; done: boolean } {
    const lines = new Set<unknown>();
    for (let i = 0; i < maxSteps; i += 1) {
      const result = stepper.step();
      for (const patch of result.patches) {
        applyCellPatch(grid, patch);
      }
      lines.add(result.meta?.line);
      if (result.done) {
        return { lines, done: true };
      }
    }
    return { lines, done: false };
  }

  it("every pseudocode entry has lines to highlight", () => {
    for (const doc of [...Object.values(GENERATOR_PSEUDOCODE), ...Object.values(SOLVER_PSEUDOCODE)]) {
      expect(doc.lines.length).toBeGreaterThan(0);
    }
  });

  it.each(generatorPlugins.map((plugin) => plugin.id))(
    "%s only reports pseudocode lines that exist",
    (generatorId) => {
      const plugin = generatorPlugins.find((entry) => entry.id === generatorId)!;
      const grid = createGrid(12, 9);
      const stepper = plugin.create({ grid, rng: createSeededRandom("lines"), options: {} });
      const { lines, done } = collectLines(stepper, grid, computeStepBudget(12, 9));
      const lineCount = GENERATOR_PSEUDOCODE[plugin.id].lines.length;

      expect(done).toBe(true);
      for (const line of lines) {
        expect(typeof line).toBe("number");
        expect(line as number).toBeGreaterThanOrEqual(1);
        expect(line as number).toBeLessThanOrEqual(lineCount);
      }
    },
  );

  it.each(solverPlugins.map((plugin) => plugin.id))(
    "%s only reports pseudocode lines that exist",
    (solverId) => {
      const generator = generatorPlugins.find((entry) => entry.id === "dfs-backtracker")!;
      const grid = createGrid(12, 9);
      const genStepper = generator.create({ grid, rng: createSeededRandom("maze"), options: {} });
      collectLines(genStepper, grid, computeStepBudget(12, 9));
      grid.overlays.fill(0);

      const plugin = solverPlugins.find((entry) => entry.id === solverId)!;
      const budget = computeStepBudget(12, 9);
      const stepper = plugin.create({
        grid,
        rng: createSeededRandom("lines"),
        options: { startIndex: 0, goalIndex: grid.cellCount - 1, stepBudget: budget },
      });
      const { lines, done } = collectLines(stepper, grid, budget);
      const lineCount = SOLVER_PSEUDOCODE[plugin.id].lines.length;

      expect(done).toBe(true);
      for (const line of lines) {
        expect(typeof line).toBe("number");
        expect(line as number).toBeGreaterThanOrEqual(1);
        expect(line as number).toBeLessThanOrEqual(lineCount);
      }
    },
  );
});
