"use client";

import { CanvasViewport } from "@/ui/components/CanvasViewport";
import { ControlPanel } from "@/ui/components/ControlPanel";
import { GeneratorTracePanel } from "@/ui/components/GeneratorTracePanel";
import { MetricsPanel } from "@/ui/components/MetricsPanel";
import { getGeneratorLabel, getSolverLabel } from "@/ui/constants/algorithms";
import { useHydrateSettings } from "@/ui/hooks/useHydrateSettings";
import { useMazeEngine } from "@/ui/hooks/useMazeEngine";
import { useMazeStore } from "@/ui/store/mazeStore";

const PHASE_DESCRIPTIONS: Record<string, string> = {
  Idle: "Ready",
  Generating: "Generating",
  Generated: "Maze ready",
  Solving: "Solving",
  Solved: "Solved",
};

export default function HomePage() {
  // Must run before useMazeEngine so the engine starts with saved settings.
  useHydrateSettings();
  const { canvasRef, controls } = useMazeEngine();
  const sidebarCollapsed = useMazeStore((s) => s.ui.sidebarCollapsed);
  const showMetricsHud = useMazeStore((s) => s.ui.showMetricsHud);
  const showTraceHud = useMazeStore((s) => s.ui.showTraceHud);
  const runtime = useMazeStore((s) => s.runtime);
  const settings = useMazeStore((s) => s.settings);
  const clearError = useMazeStore((s) => s.clearError);
  const toggleSidebar = useMazeStore((s) => s.toggleSidebar);
  const setSidebarCollapsed = useMazeStore((s) => s.setSidebarCollapsed);

  const hasInspector = showMetricsHud || showTraceHud;
  const solverSummary = settings.battleMode
    ? `${getSolverLabel(settings.solverId)} vs ${getSolverLabel(settings.solverBId)}`
    : getSolverLabel(settings.solverId);
  const isLive =
    !runtime.paused && (runtime.phase === "Generating" || runtime.phase === "Solving");
  const phaseLabel =
    !isLive && (runtime.phase === "Generating" || runtime.phase === "Solving")
      ? `${PHASE_DESCRIPTIONS[runtime.phase]} (paused)`
      : PHASE_DESCRIPTIONS[runtime.phase] ?? runtime.phase;

  return (
    <main
      className={`appShell ${sidebarCollapsed ? "sidebarCollapsed" : ""}`}
      data-phase={runtime.phase.toLowerCase()}
      data-paused={runtime.paused}
      data-battle={settings.battleMode}
    >
      <aside className="sidebar" aria-label="Maze controls">
        <ControlPanel controls={controls} />
      </aside>
      {!sidebarCollapsed && (
        <div
          className="sidebarBackdrop"
          aria-hidden="true"
          onClick={() => setSidebarCollapsed(true)}
        />
      )}
      <section className="canvasArea" data-inspector={hasInspector}>
        <div className="stage">
          {sidebarCollapsed && (
            <button
              type="button"
              className="mobileMenuBtn"
              onClick={toggleSidebar}
              aria-label="Open controls"
            >
              <span aria-hidden="true">&#x2630;</span>
            </button>
          )}
          <div className="commandDeck" aria-label="Maze status">
            <div className="commandDeckMain">
              <span className="commandEyebrow">Interactive maze lab</span>
              <strong aria-live="polite">{phaseLabel}</strong>
            </div>
            <div className="commandDeckStats">
              <span title="Grid size">
                {settings.gridWidth}&times;{settings.gridHeight}
              </span>
              <span title={`Generator: ${getGeneratorLabel(settings.generatorId)}`}>
                {getGeneratorLabel(settings.generatorId)}
              </span>
              <span title={`Solver: ${solverSummary}`}>{solverSummary}</span>
            </div>
          </div>
          {runtime.error && (
            <div className="engineErrorBanner" role="alert">
              <span className="engineErrorText">{runtime.error}</span>
              <button
                type="button"
                className="engineErrorDismiss"
                onClick={clearError}
                aria-label="Dismiss error"
              >
                &#x2715;
              </button>
            </div>
          )}
          <CanvasViewport canvasRef={canvasRef} controls={controls} />
        </div>
        {hasInspector && (
          <aside className="inspector" aria-label="Run details">
            {showMetricsHud && <MetricsPanel />}
            {showTraceHud && <GeneratorTracePanel />}
          </aside>
        )}
      </section>
    </main>
  );
}
