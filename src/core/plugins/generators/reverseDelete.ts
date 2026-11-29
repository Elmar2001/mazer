import {
  carvePatch,
  OverlayFlag,
  WallFlag,
  type Grid,
} from "@/core/grid";
import type { CellPatch } from "@/core/patches";
import type { GeneratorPlugin } from "@/core/plugins/GeneratorPlugin";
import type {
  AlgorithmStepMeta,
  GeneratorRunOptions,
} from "@/core/plugins/types";
import type { RandomSource } from "@/core/rng";

interface Edge {
  a: number;
  b: number;
  wallA: WallFlag;
  wallB: WallFlag;
}

/** Reusable buffers for the connectivity check (no per-step allocation). */
interface SearchScratch {
  stamp: Uint32Array;
  side: Uint8Array;
  generation: number;
  queueA: number[];
  queueB: number[];
}

interface ReverseDeleteContext {
  grid: Grid;
  scratch: SearchScratch;
  edges: Edge[];
  cursor: number;
  opened: boolean;
  touched: Uint8Array;
  visitedCount: number;
  current: number;
}

export const reverseDeleteGenerator: GeneratorPlugin<
  GeneratorRunOptions,
  AlgorithmStepMeta
> = {
  id: "reverse-delete",
  label: "Reverse-Delete",
  create({ grid, rng }) {
    const edges = createEdges(grid);
    shuffleEdges(edges, rng);

    const context: ReverseDeleteContext = {
      grid,
      scratch: {
        stamp: new Uint32Array(grid.cellCount),
        side: new Uint8Array(grid.cellCount),
        generation: 0,
        queueA: [],
        queueB: [],
      },
      edges,
      cursor: 0,
      opened: false,
      touched: new Uint8Array(grid.cellCount),
      visitedCount: 0,
      current: -1,
    };

    return {
      step: () => stepReverseDelete(context),
    };
  },
};

function stepReverseDelete(context: ReverseDeleteContext) {
  const patches: CellPatch[] = [];

  if (context.current !== -1) {
    patches.push({
      index: context.current,
      overlayClear: OverlayFlag.Current,
    });
    context.current = -1;
  }

  if (!context.opened) {
    context.opened = true;
    for (const p of buildOpenInternalPatches(context.grid)) {
      patches.push(p);
    }

    return {
      done: context.edges.length === 0,
      patches,
      meta: {
        line: 1,
        visitedCount: context.visitedCount,
        frontierSize: context.edges.length,
      },
    };
  }

  if (context.cursor >= context.edges.length) {
    return {
      done: true,
      patches,
      meta: {
        line: 2,
        visitedCount: context.visitedCount,
        frontierSize: 0,
      },
    };
  }

  const edge = context.edges[context.cursor] as Edge;
  context.cursor += 1;

  markTouched(context, edge.a, patches);
  markTouched(context, edge.b, patches);

  context.current = edge.b;
  patches.push({
    index: edge.b,
    overlaySet: OverlayFlag.Current,
  });

  const removable = hasAlternatePath(context.grid, edge, context.scratch);

  if (removable) {
    patches.push({ index: edge.a, wallSet: edge.wallA });
    patches.push({ index: edge.b, wallSet: edge.wallB });
  }

  return {
    done: context.cursor >= context.edges.length,
    patches,
    meta: {
      line: removable ? 4 : 5,
      visitedCount: context.visitedCount,
      frontierSize: context.edges.length - context.cursor,
    },
  };
}

function markTouched(
  context: ReverseDeleteContext,
  index: number,
  patches: CellPatch[],
): void {
  if (context.touched[index] === 1) {
    return;
  }

  context.touched[index] = 1;
  context.visitedCount += 1;
  patches.push({
    index,
    overlaySet: OverlayFlag.Visited,
  });
}

/**
 * Is there still a path between the edge's endpoints without the edge?
 *
 * Bidirectional BFS that always expands the side with the smaller remaining
 * queue: the two searches meet quickly when the edge lies on a cycle, and
 * when it is a bridge the smaller side (often a short dead-end branch) is
 * exhausted almost immediately. The old single-source BFS explored up to the
 * whole maze for every edge, which took minutes on a 200x200 grid.
 */
function hasAlternatePath(grid: Grid, blocked: Edge, scratch: SearchScratch): boolean {
  scratch.generation += 1;
  const generation = scratch.generation;
  const { stamp, side, queueA, queueB } = scratch;
  const width = grid.width;
  queueA.length = 0;
  queueB.length = 0;
  queueA.push(blocked.a);
  queueB.push(blocked.b);
  stamp[blocked.a] = generation;
  side[blocked.a] = 1;
  stamp[blocked.b] = generation;
  side[blocked.b] = 2;
  let headA = 0;
  let headB = 0;

  while (headA < queueA.length && headB < queueB.length) {
    const expandA = queueA.length - headA <= queueB.length - headB;
    const queue = expandA ? queueA : queueB;
    const mySide = expandA ? 1 : 2;
    const current = expandA ? (queueA[headA++] as number) : (queueB[headB++] as number);
    const walls = grid.walls[current] as number;
    const x = current % width;

    for (let direction = 0; direction < 4; direction += 1) {
      let next = -1;
      if (direction === 0 && (walls & WallFlag.North) === 0 && current >= width) {
        next = current - width;
      } else if (direction === 1 && (walls & WallFlag.East) === 0 && x + 1 < width) {
        next = current + 1;
      } else if (direction === 2 && (walls & WallFlag.South) === 0 && current + width < grid.cellCount) {
        next = current + width;
      } else if (direction === 3 && (walls & WallFlag.West) === 0 && x > 0) {
        next = current - 1;
      }

      if (next === -1) {
        continue;
      }

      if (
        (current === blocked.a && next === blocked.b) ||
        (current === blocked.b && next === blocked.a)
      ) {
        continue;
      }

      if (stamp[next] === generation) {
        if (side[next] !== mySide) {
          return true;
        }
        continue;
      }

      stamp[next] = generation;
      side[next] = mySide;
      queue.push(next);
    }
  }

  return false;
}

function buildOpenInternalPatches(grid: Grid): CellPatch[] {
  const patches: CellPatch[] = [];

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const index = y * grid.width + x;

      if (x + 1 < grid.width) {
        patches.push(
          ...carvePatch(index, index + 1, WallFlag.East, WallFlag.West),
        );
      }

      if (y + 1 < grid.height) {
        patches.push(
          ...carvePatch(index, index + grid.width, WallFlag.South, WallFlag.North),
        );
      }
    }
  }

  return patches;
}

function createEdges(grid: Grid): Edge[] {
  const edges: Edge[] = [];

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const index = y * grid.width + x;

      if (x + 1 < grid.width) {
        edges.push({
          a: index,
          b: index + 1,
          wallA: WallFlag.East,
          wallB: WallFlag.West,
        });
      }

      if (y + 1 < grid.height) {
        edges.push({
          a: index,
          b: index + grid.width,
          wallA: WallFlag.South,
          wallB: WallFlag.North,
        });
      }
    }
  }

  return edges;
}

function shuffleEdges(edges: Edge[], rng: RandomSource): void {
  for (let i = edges.length - 1; i > 0; i -= 1) {
    const j = rng.nextInt(i + 1);
    const tmp = edges[i] as Edge;
    edges[i] = edges[j] as Edge;
    edges[j] = tmp;
  }
}
