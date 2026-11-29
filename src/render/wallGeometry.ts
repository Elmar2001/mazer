import { WallFlag, type Grid } from "@/core/grid";

/**
 * Pure wall-layout helpers for the canvas renderer.
 *
 * Walls are drawn as strips centred on the lattice lines between cells, plus
 * a square "post" on every lattice point where at least one wall segment
 * ends. Without posts, an L-shaped turn leaves a square notch at its outer
 * corner (the two strips stop at the lattice point); posts make every joint
 * solid and give free wall ends square caps.
 *
 * Strips on the outer boundary are shifted inward so they stay fully inside
 * the canvas: centred strips would be clipped in half, making the outer
 * frame thinner than the interior walls.
 */

export interface Span {
  start: number;
  end: number;
}

export function computeWallWidth(cellSize: number, thickness: number): number {
  const safeThickness = Number.isFinite(thickness) ? thickness : 0.1;
  return Math.max(1, Math.round(cellSize * safeThickness));
}

/**
 * Extent, perpendicular to the line, of the strip drawn along lattice line
 * `line` (0..count, counted in cells).
 */
export function lineSpan(
  line: number,
  count: number,
  cellSize: number,
  wallWidth: number,
): Span {
  if (line <= 0) {
    return { start: 0, end: wallWidth };
  }

  if (line >= count) {
    const edge = count * cellSize;
    return { start: edge - wallWidth, end: edge };
  }

  const centre = line * cellSize;
  const half = wallWidth / 2;
  return { start: centre - half, end: centre + half };
}

/**
 * Wall on the horizontal segment from lattice point (col, row) to
 * (col + 1, row), i.e. between cell (col, row - 1) and cell (col, row).
 */
export function hasHorizontalWall(grid: Grid, col: number, row: number): boolean {
  if (col < 0 || col >= grid.width || row < 0 || row > grid.height) {
    return false;
  }

  if (row < grid.height) {
    return ((grid.walls[row * grid.width + col] as number) & WallFlag.North) !== 0;
  }

  return ((grid.walls[(row - 1) * grid.width + col] as number) & WallFlag.South) !== 0;
}

/**
 * Wall on the vertical segment from lattice point (col, row) to
 * (col, row + 1), i.e. between cell (col - 1, row) and cell (col, row).
 */
export function hasVerticalWall(grid: Grid, col: number, row: number): boolean {
  if (row < 0 || row >= grid.height || col < 0 || col > grid.width) {
    return false;
  }

  if (col < grid.width) {
    return ((grid.walls[row * grid.width + col] as number) & WallFlag.West) !== 0;
  }

  return ((grid.walls[row * grid.width + col - 1] as number) & WallFlag.East) !== 0;
}

/** True when any wall segment touches lattice point (col, row). */
export function hasPost(grid: Grid, col: number, row: number): boolean {
  return (
    hasHorizontalWall(grid, col - 1, row) ||
    hasHorizontalWall(grid, col, row) ||
    hasVerticalWall(grid, col, row - 1) ||
    hasVerticalWall(grid, col, row)
  );
}

export interface WallRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Every wall strip and post that overlaps cell `index`: its four edges and
 * its four corner posts. Redrawing exactly these after repainting the cell
 * body restores all wall pixels inside the cell.
 */
export function cellWallRects(
  grid: Grid,
  index: number,
  cellSize: number,
  wallWidth: number,
  out: WallRect[] = [],
): WallRect[] {
  const col = index % grid.width;
  const row = Math.floor(index / grid.width);
  const x0 = col * cellSize;
  const y0 = row * cellSize;

  if (hasHorizontalWall(grid, col, row)) {
    pushHorizontal(out, x0, lineSpan(row, grid.height, cellSize, wallWidth), cellSize);
  }

  if (hasHorizontalWall(grid, col, row + 1)) {
    pushHorizontal(out, x0, lineSpan(row + 1, grid.height, cellSize, wallWidth), cellSize);
  }

  if (hasVerticalWall(grid, col, row)) {
    pushVertical(out, y0, lineSpan(col, grid.width, cellSize, wallWidth), cellSize);
  }

  if (hasVerticalWall(grid, col + 1, row)) {
    pushVertical(out, y0, lineSpan(col + 1, grid.width, cellSize, wallWidth), cellSize);
  }

  for (let dy = 0; dy <= 1; dy += 1) {
    for (let dx = 0; dx <= 1; dx += 1) {
      if (hasPost(grid, col + dx, row + dy)) {
        pushPost(out, grid, col + dx, row + dy, cellSize, wallWidth);
      }
    }
  }

  return out;
}

/** Every wall strip and post in the maze, each exactly once. */
export function allWallRects(
  grid: Grid,
  cellSize: number,
  wallWidth: number,
  out: WallRect[] = [],
): WallRect[] {
  for (let row = 0; row <= grid.height; row += 1) {
    const span = lineSpan(row, grid.height, cellSize, wallWidth);
    for (let col = 0; col < grid.width; col += 1) {
      if (hasHorizontalWall(grid, col, row)) {
        pushHorizontal(out, col * cellSize, span, cellSize);
      }
    }
  }

  for (let col = 0; col <= grid.width; col += 1) {
    const span = lineSpan(col, grid.width, cellSize, wallWidth);
    for (let row = 0; row < grid.height; row += 1) {
      if (hasVerticalWall(grid, col, row)) {
        pushVertical(out, row * cellSize, span, cellSize);
      }
    }
  }

  for (let row = 0; row <= grid.height; row += 1) {
    for (let col = 0; col <= grid.width; col += 1) {
      if (hasPost(grid, col, row)) {
        pushPost(out, grid, col, row, cellSize, wallWidth);
      }
    }
  }

  return out;
}

function pushHorizontal(out: WallRect[], x: number, span: Span, cellSize: number): void {
  out.push({ x, y: span.start, w: cellSize, h: span.end - span.start });
}

function pushVertical(out: WallRect[], y: number, span: Span, cellSize: number): void {
  out.push({ x: span.start, y, w: span.end - span.start, h: cellSize });
}

function pushPost(
  out: WallRect[],
  grid: Grid,
  col: number,
  row: number,
  cellSize: number,
  wallWidth: number,
): void {
  const xs = lineSpan(col, grid.width, cellSize, wallWidth);
  const ys = lineSpan(row, grid.height, cellSize, wallWidth);
  out.push({ x: xs.start, y: ys.start, w: xs.end - xs.start, h: ys.end - ys.start });
}
