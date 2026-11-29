import { describe, expect, it } from "vitest";

import { applyCellPatch, carvePatch, createGrid, WallFlag } from "@/core/grid";
import { generatorPlugins } from "@/core/plugins/generators";
import { createSeededRandom } from "@/core/rng";
import {
  allWallRects,
  cellWallRects,
  computeWallWidth,
  hasHorizontalWall,
  hasPost,
  hasVerticalWall,
  lineSpan,
  type WallRect,
} from "@/render/wallGeometry";

function key(rect: WallRect): string {
  return `${rect.x},${rect.y},${rect.w},${rect.h}`;
}

function covers(rects: WallRect[], x: number, y: number): boolean {
  return rects.some(
    (rect) => x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h,
  );
}

describe("wall geometry", () => {
  it("keeps boundary strips at full thickness inside the canvas", () => {
    const size = 20;
    const width = computeWallWidth(size, 0.3);
    expect(width).toBe(6);

    expect(lineSpan(0, 5, size, width)).toEqual({ start: 0, end: 6 });
    expect(lineSpan(5, 5, size, width)).toEqual({ start: 94, end: 100 });
    // Interior lines are centred on the lattice line.
    expect(lineSpan(2, 5, size, width)).toEqual({ start: 37, end: 43 });
  });

  it("reads wall segments from either side of an edge, including the border", () => {
    const grid = createGrid(3, 2);
    expect(hasHorizontalWall(grid, 0, 0)).toBe(true); // top border
    expect(hasHorizontalWall(grid, 2, 2)).toBe(true); // bottom border
    expect(hasVerticalWall(grid, 3, 1)).toBe(true); // right border
    expect(hasHorizontalWall(grid, 3, 0)).toBe(false); // outside the grid

    for (const patch of carvePatch(0, 1, WallFlag.East, WallFlag.West)) {
      applyCellPatch(grid, patch);
    }
    expect(hasVerticalWall(grid, 1, 0)).toBe(false);
  });

  it("puts a post on the outer corner of an L-shaped turn", () => {
    // Open everything, then keep only an L made of the north and west
    // walls of the centre cell of a 3x3 grid.
    const grid = createGrid(3, 3);
    for (let y = 0; y < 3; y += 1) {
      for (let x = 0; x < 3; x += 1) {
        const index = y * 3 + x;
        if (x + 1 < 3) {
          for (const patch of carvePatch(index, index + 1, WallFlag.East, WallFlag.West)) {
            applyCellPatch(grid, patch);
          }
        }
        if (y + 1 < 3) {
          for (const patch of carvePatch(index, index + 3, WallFlag.South, WallFlag.North)) {
            applyCellPatch(grid, patch);
          }
        }
      }
    }
    applyCellPatch(grid, { index: 4, wallSet: WallFlag.North | WallFlag.West });
    applyCellPatch(grid, { index: 1, wallSet: WallFlag.South });
    applyCellPatch(grid, { index: 3, wallSet: WallFlag.East });

    expect(hasPost(grid, 1, 1)).toBe(true);
    expect(hasPost(grid, 2, 2)).toBe(false);

    const size = 20;
    const wallWidth = 6;
    const rects = allWallRects(grid, size, wallWidth);
    // The outer corner pixel of the L (up-left of lattice point (20,20))
    // used to be left unpainted.
    expect(covers(rects, 18, 18)).toBe(true);
    // Away from any wall stays clear.
    expect(covers(rects, 30, 30)).toBe(false);
  });

  it("emits every strip and post once for a full repaint and per cell for dirty redraws", () => {
    const plugin = generatorPlugins.find((entry) => entry.id === "dfs-backtracker")!;
    const grid = createGrid(9, 7);
    const stepper = plugin.create({ grid, rng: createSeededRandom("walls"), options: {} });
    for (;;) {
      const result = stepper.step();
      for (const patch of result.patches) {
        applyCellPatch(grid, patch);
      }
      if (result.done) {
        break;
      }
    }

    const size = 16;
    const wallWidth = computeWallWidth(size, 0.2);
    const full = allWallRects(grid, size, wallWidth);
    const fullKeys = new Set(full.map(key));
    expect(fullKeys.size).toBe(full.length);

    const perCell = new Set<string>();
    for (let index = 0; index < grid.cellCount; index += 1) {
      for (const rect of cellWallRects(grid, index, size, wallWidth)) {
        perCell.add(key(rect));
      }
    }
    expect(perCell).toEqual(fullKeys);

    for (const rect of full) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.w).toBeLessThanOrEqual(grid.width * size);
      expect(rect.y + rect.h).toBeLessThanOrEqual(grid.height * size);
    }
  });
});
