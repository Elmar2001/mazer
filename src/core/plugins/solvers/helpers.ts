import { traversableNeighbors } from "@/core/grid";
import type { Grid } from "@/core/grid";

export function getOpenNeighbors(grid: Grid, index: number): number[] {
  return traversableNeighbors(grid, index);
}

export function buildPath(
  startIndex: number,
  goalIndex: number,
  parents: Int32Array,
): number[] {
  if (startIndex === goalIndex) {
    return [startIndex];
  }

  if (parents[goalIndex] === -1) {
    return [];
  }

  const path: number[] = [];
  let current = goalIndex;
  let guard = 0;

  while (current !== startIndex) {
    path.push(current);
    current = parents[current] as number;
    guard += 1;
    // A malformed parent chain (cycle) must not hang the caller.
    if (current < 0 || guard > parents.length) {
      return [];
    }
  }

  path.push(startIndex);
  path.reverse();

  return path;
}

export function manhattan(
  width: number,
  fromIndex: number,
  toIndex: number,
): number {
  const fx = fromIndex % width;
  const fy = Math.floor(fromIndex / width);
  const tx = toIndex % width;
  const ty = Math.floor(toIndex / width);

  return Math.abs(fx - tx) + Math.abs(fy - ty);
}

export function euclidean(
  width: number,
  fromIndex: number,
  toIndex: number,
): number {
  const dx = (fromIndex % width) - (toIndex % width);
  const dy = Math.floor(fromIndex / width) - Math.floor(toIndex / width);

  return Math.sqrt(dx * dx + dy * dy);
}

export function gridHasTunnels(grid: Grid): boolean {
  const tunnels = grid.tunnels;
  for (let i = 0; i < tunnels.length; i += 1) {
    if ((tunnels[i] as number) >= 0) {
      return true;
    }
  }

  return false;
}

export type HeuristicKind = "manhattan" | "euclidean";

/**
 * Builds a distance-to-goal heuristic that stays admissible and consistent
 * on every maze topology.
 *
 * Path length is measured in moves. On planar mazes every move changes the
 * Manhattan distance by exactly one, so Manhattan (and Euclidean) distance
 * never overestimates. Weave mazes add tunnel moves that jump two cells
 * under a crossing for the cost of one move, so the raw distance could
 * overestimate by one per tunnel and make A* or IDA* return longer paths.
 * Halving the distance (each move covers at most two cells) restores both
 * admissibility and consistency.
 */
export function createDistanceHeuristic(
  grid: Grid,
  goalIndex: number,
  kind: HeuristicKind = "manhattan",
): (index: number) => number {
  const width = grid.width;
  const goalX = goalIndex % width;
  const goalY = Math.floor(goalIndex / width);
  const halve = gridHasTunnels(grid);

  if (kind === "euclidean") {
    const scale = halve ? 0.5 : 1;
    return (index: number) => {
      const dx = (index % width) - goalX;
      const dy = Math.floor(index / width) - goalY;
      return Math.sqrt(dx * dx + dy * dy) * scale;
    };
  }

  return (index: number) => {
    const distance =
      Math.abs((index % width) - goalX) +
      Math.abs(Math.floor(index / width) - goalY);
    return halve ? Math.ceil(distance / 2) : distance;
  };
}

/**
 * Chronological loop erasure: turns a walk that may revisit cells into a
 * simple path with the same endpoints (every revisit cuts the loop that led
 * back to the earlier occurrence).
 */
export function eraseLoops(walk: readonly number[]): number[] {
  const path: number[] = [];
  const position = new Map<number, number>();

  for (const cell of walk) {
    const seenAt = position.get(cell);
    if (seenAt !== undefined) {
      for (let i = path.length - 1; i > seenAt; i -= 1) {
        position.delete(path[i] as number);
      }
      path.length = seenAt + 1;
      continue;
    }

    position.set(cell, path.length);
    path.push(cell);
  }

  return path;
}

/**
 * Binary min-heap keyed by (priority, tieBreak, insertion order). Insertion
 * order makes equal keys pop first-in-first-out, which keeps expansion order
 * deterministic and BFS-like among ties.
 */
export class MinHeap {
  private priorities: number[] = [];

  private tieBreaks: number[] = [];

  private sequence: number[] = [];

  private values: number[] = [];

  private nextSequence = 0;

  get size(): number {
    return this.values.length;
  }

  push(priority: number, tieBreak: number, value: number): void {
    this.priorities.push(priority);
    this.tieBreaks.push(tieBreak);
    this.sequence.push(this.nextSequence);
    this.values.push(value);
    this.nextSequence += 1;
    this.siftUp(this.values.length - 1);
  }

  /** Removes and returns the value with the smallest key (-1 when empty). */
  pop(): number {
    const count = this.values.length;
    if (count === 0) {
      return -1;
    }

    const top = this.values[0] as number;
    const last = count - 1;
    if (last > 0) {
      this.move(last, 0);
    }

    this.priorities.pop();
    this.tieBreaks.pop();
    this.sequence.pop();
    this.values.pop();

    if (this.values.length > 1) {
      this.siftDown(0);
    }

    return top;
  }

  clear(): void {
    this.priorities.length = 0;
    this.tieBreaks.length = 0;
    this.sequence.length = 0;
    this.values.length = 0;
  }

  private less(a: number, b: number): boolean {
    const pa = this.priorities[a] as number;
    const pb = this.priorities[b] as number;
    if (pa !== pb) {
      return pa < pb;
    }

    const ta = this.tieBreaks[a] as number;
    const tb = this.tieBreaks[b] as number;
    if (ta !== tb) {
      return ta < tb;
    }

    return (this.sequence[a] as number) < (this.sequence[b] as number);
  }

  private swap(a: number, b: number): void {
    swapAt(this.priorities, a, b);
    swapAt(this.tieBreaks, a, b);
    swapAt(this.sequence, a, b);
    swapAt(this.values, a, b);
  }

  private move(from: number, to: number): void {
    this.priorities[to] = this.priorities[from] as number;
    this.tieBreaks[to] = this.tieBreaks[from] as number;
    this.sequence[to] = this.sequence[from] as number;
    this.values[to] = this.values[from] as number;
  }

  private siftUp(index: number): void {
    let child = index;
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (!this.less(child, parent)) {
        return;
      }

      this.swap(child, parent);
      child = parent;
    }
  }

  private siftDown(index: number): void {
    const count = this.values.length;
    let parent = index;

    for (;;) {
      const left = parent * 2 + 1;
      const right = left + 1;
      let smallest = parent;

      if (left < count && this.less(left, smallest)) {
        smallest = left;
      }

      if (right < count && this.less(right, smallest)) {
        smallest = right;
      }

      if (smallest === parent) {
        return;
      }

      this.swap(parent, smallest);
      parent = smallest;
    }
  }
}

function swapAt(items: number[], a: number, b: number): void {
  const temp = items[a] as number;
  items[a] = items[b] as number;
  items[b] = temp;
}
