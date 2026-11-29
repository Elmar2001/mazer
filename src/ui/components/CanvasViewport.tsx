"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type RefObject,
} from "react";

import type { MazeControls } from "@/ui/hooks/useMazeEngine";
import { useMazeStore } from "@/ui/store/mazeStore";

interface CanvasViewportProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  controls: MazeControls;
}

interface AvailableSize {
  width: number;
  height: number;
}

/** The frame's 1px border on each side. */
const FRAME_BORDER_PX = 2;

/**
 * Wraps a toolbar action. Pointer clicks (detail > 0) release focus afterwards
 * so the next Space press reaches the global pause/resume shortcut instead
 * of re-activating the clicked button (or typing into a field that kept
 * focus). Keyboard activation (detail 0) keeps focus for keyboard users.
 */
function toolbarAction(action: () => void) {
  return (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail > 0) {
      event.currentTarget.blur();
    }
    action();
  };
}

function swatchStyle(color: string): CSSProperties {
  return { background: color, boxShadow: `0 0 8px ${color}` };
}

export function CanvasViewport({ canvasRef, controls }: CanvasViewportProps) {
  const settings = useMazeStore((state) => state.settings);
  const fitToView = useMazeStore((state) => state.ui.fitToView);
  const runtime = useMazeStore((state) => state.runtime);
  const {
    gridWidth,
    gridHeight,
    cellSize,
    battleMode,
    colorTheme,
    showPath,
    showVisited,
    showFrontier,
  } = settings;
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [available, setAvailable] = useState<AvailableSize | null>(null);
  const [hoverCell, setHoverCell] = useState<string | null>(null);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box) {
        return;
      }

      setAvailable((previous) =>
        previous &&
        Math.abs(previous.width - box.width) < 1 &&
        Math.abs(previous.height - box.height) < 1
          ? previous
          : { width: box.width, height: box.height },
      );
    });

    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  const naturalWidth = gridWidth * cellSize;
  const naturalHeight = gridHeight * cellSize;
  const scale =
    fitToView && available && available.width > 0 && available.height > 0
      ? Math.min(
          1,
          (available.width - FRAME_BORDER_PX) / naturalWidth,
          (available.height - FRAME_BORDER_PX) / naturalHeight,
        )
      : 1;
  const displayWidth = Math.max(1, Math.floor(naturalWidth * Math.max(scale, 0.05)));
  const displayHeight = Math.max(1, Math.floor(naturalHeight * Math.max(scale, 0.05)));

  const canSolve = runtime.phase === "Generated" || runtime.phase === "Solved";
  const canPlaybackControl =
    runtime.phase === "Generating" || runtime.phase === "Solving";

  const onFramePointerMove = (event: MouseEvent<HTMLDivElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return;
    }

    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;
    if (localX < 0 || localY < 0 || localX >= rect.width || localY >= rect.height) {
      setHoverCell(null);
      return;
    }

    // Work in fractions of the displayed canvas so fit-to-view scaling is
    // accounted for.
    const x = Math.min(gridWidth - 1, Math.floor((localX / rect.width) * gridWidth));
    const y = Math.min(gridHeight - 1, Math.floor((localY / rect.height) * gridHeight));
    setHoverCell(`${x},${y} #${y * gridWidth + x}`);
  };

  return (
    <section
      className="canvasViewport"
      data-phase={runtime.phase.toLowerCase()}
      data-paused={runtime.paused}
      data-battle={battleMode}
      data-fit={fitToView}
    >
      <div className="canvasScroller" ref={scrollerRef}>
        <div className="canvasAtmosphere" aria-hidden="true" />
        <div className="canvasVignette" aria-hidden="true" />
        <div
          className="canvasFrame"
          style={{ width: `${displayWidth}px`, height: `${displayHeight}px` }}
          onMouseMove={onFramePointerMove}
          onMouseLeave={() => setHoverCell(null)}
        >
          <span className="frameCorner frameCornerTl" aria-hidden="true" />
          <span className="frameCorner frameCornerTr" aria-hidden="true" />
          <span className="frameCorner frameCornerBl" aria-hidden="true" />
          <span className="frameCorner frameCornerBr" aria-hidden="true" />
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={`Maze visualization, ${gridWidth} by ${gridHeight} cells, ${runtime.phase.toLowerCase()}`}
          />
        </div>
      </div>

      <div className="stageDock">
        <div className="canvasLegend" aria-label="Legend">
          <span><i className="canvasSwatch" style={swatchStyle(colorTheme.wall)} /> Walls</span>
          <span><i className="canvasSwatch" style={swatchStyle(colorTheme.start)} /> Start</span>
          <span><i className="canvasSwatch" style={swatchStyle(colorTheme.goal)} /> Goal</span>
          {showPath && (
            <span>
              <i className="canvasSwatch" style={swatchStyle(colorTheme.pathA)} />
              {battleMode ? " Path A" : " Path"}
            </span>
          )}
          {showPath && battleMode && (
            <span><i className="canvasSwatch" style={swatchStyle(colorTheme.pathB)} /> Path B</span>
          )}
          {showVisited && (
            <span><i className="canvasSwatch" style={swatchStyle(colorTheme.visitedA)} /> Visited</span>
          )}
          {showFrontier && (
            <span><i className="canvasSwatch" style={swatchStyle(colorTheme.frontierA)} /> Frontier</span>
          )}
          {hoverCell && <span className="coordBadge">{hoverCell}</span>}
          {scale < 1 && (
            <span className="scaleBadge" title="Scaled to fit; turn off 'Fit maze to view' to see it at full size">
              {Math.round(scale * 100)}%
            </span>
          )}
        </div>

        <div className="playbackBar" data-active={canPlaybackControl && !runtime.paused}>
          <button type="button" className="pbBtn pbGenerate" onClick={toolbarAction(controls.generate)} aria-label="Generate maze" title="Generate (G)">
            <span className="pbIcon" aria-hidden="true">&#x25B6;</span> Generate
          </button>
          <button type="button" className="pbBtn pbSolve" onClick={toolbarAction(controls.solve)} disabled={!canSolve} aria-label="Solve maze" title="Solve (S)">
            <span className="pbIcon" aria-hidden="true">&#x26A1;</span> Solve
          </button>
          <div className="pbDivider" />
          <button type="button" className="pbBtn pbGhost" onClick={toolbarAction(controls.pauseResume)} disabled={!canPlaybackControl} aria-label={runtime.paused ? "Resume playback" : "Pause playback"} title="Pause / resume (Space)">
            {runtime.paused ? "⏵" : "⏸"}
          </button>
          <button type="button" className="pbBtn pbGhost" onClick={toolbarAction(controls.stepOnce)} disabled={!canPlaybackControl} aria-label="Step forward" title="Step (N)">
            &#x23ED;
          </button>
          <div className="pbDivider" />
          <button type="button" className="pbBtn pbDanger" onClick={toolbarAction(controls.reset)} aria-label="Reset maze" title="Reset (R)">
            &#x21BB;
          </button>
          <div className="pbSpacer" />
          <span className="pbStat">{runtime.metrics.stepCount.toLocaleString("en-US")} steps</span>
          <span className="pbStat">{runtime.metrics.actualStepsPerSec.toFixed(0)} sps</span>
        </div>
      </div>
    </section>
  );
}
