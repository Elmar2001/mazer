"use client";

import { useMazeStore } from "@/ui/store/mazeStore";
import type { SolverRunMetrics } from "@/engine/types";
import {
  battleWinnerLabel,
  pathQualityLabel,
  solverStatus,
} from "@/ui/components/metricsLabels";

function formatElapsed(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatFloat(value: number, digits = 2): string {
  return value.toFixed(digits);
}

function shortestRouteLabel(shortestPathCount: number): string {
  if (shortestPathCount <= 0) {
    return "No route";
  }

  if (shortestPathCount === 1) {
    return "Single shortest route";
  }

  return "Multiple shortest routes";
}

function BattleSolverCard({
  run,
  tone,
  shortestPathLength,
}: {
  run: SolverRunMetrics;
  tone: "A" | "B";
  shortestPathLength: number | undefined;
}) {
  const quality = run.solved ? pathQualityLabel(run.pathLength, shortestPathLength) : null;

  return (
    <div className={`battleCard battle${tone}`} data-status={solverStatus(run).toLowerCase()}>
      <div className="battleCardHead">
        <strong>
          <span className="battleTone">{tone}</span> {run.label}
        </strong>
        <span className="battleStatus">{solverStatus(run)}</span>
      </div>
      <div className="battleStats">
        <div><span>Steps</span><strong>{run.stepCount.toLocaleString("en-US")}</strong></div>
        <div><span>Visited</span><strong>{run.visitedCount.toLocaleString("en-US")}</strong></div>
        <div>
          <span>Path</span>
          <strong>
            {run.pathLength.toLocaleString("en-US")}
            {quality && (
              <em className={`pathQuality ${quality === "optimal" ? "pathOptimal" : ""}`}>{quality}</em>
            )}
          </strong>
        </div>
        <div><span>Time</span><strong>{formatElapsed(run.elapsedMs)}</strong></div>
      </div>
    </div>
  );
}

export function MetricsPanel() {
  const runtime = useMazeStore((state) => state.runtime);
  const metricsExpanded = useMazeStore((state) => state.ui.metricsExpanded);
  const toggleMetricsExpanded = useMazeStore((state) => state.toggleMetricsExpanded);
  const toggleMetricsHud = useMazeStore((state) => state.toggleMetricsHud);
  const battle = runtime.metrics.battle;
  const graph = runtime.metrics.graph;
  const showGraphStats =
    !!graph &&
    (runtime.phase === "Generated" ||
      runtime.phase === "Solving" ||
      runtime.phase === "Solved");
  const showPathKpi = runtime.phase === "Solved" && !battle;
  const pathQuality = showPathKpi
    ? pathQualityLabel(runtime.metrics.pathLength, graph?.shortestPathLength)
    : null;

  return (
    <section
      className="metricsPanel"
      data-phase={runtime.phase.toLowerCase()}
      data-expanded={metricsExpanded}
      data-battle={!!battle}
    >
      <div className="hudHeader">
        <h3>Metrics</h3>
        <div className="hudActions">
          <button
            type="button"
            className="hudToggleBtn"
            onClick={toggleMetricsExpanded}
            title={metricsExpanded ? "Show fewer metrics" : "Show all metrics"}
            aria-label={metricsExpanded ? "Show fewer metrics" : "Show all metrics"}
            aria-expanded={metricsExpanded}
          >
            {metricsExpanded ? "\u25B4" : "\u25BE"}
          </button>
          <button type="button" className="hudCloseBtn" onClick={toggleMetricsHud} title="Close (M)" aria-label="Close metrics">
            &#x2715;
          </button>
        </div>
      </div>

      <div className="kpiGrid">
        <div className="kpiItem">
          <span className="kpiLabel">Steps</span>
          <span className="kpiValue" key={`steps-${runtime.metrics.stepCount}`}>{runtime.metrics.stepCount}</span>
        </div>
        <div className="kpiItem">
          <span className="kpiLabel">{battle ? "Visited A+B" : "Visited"}</span>
          <span className="kpiValue" key={`visited-${runtime.metrics.visitedCount}`}>{runtime.metrics.visitedCount}</span>
        </div>
        {showPathKpi ? (
          <div className="kpiItem">
            <span className="kpiLabel">Path</span>
            <span className="kpiValue">
              {runtime.metrics.pathLength}
              {pathQuality && (
                <em className={`pathQuality ${pathQuality === "optimal" ? "pathOptimal" : ""}`}>{pathQuality}</em>
              )}
            </span>
          </div>
        ) : (
          <div className="kpiItem">
            <span className="kpiLabel">{battle ? "Frontier A+B" : "Frontier"}</span>
            <span className="kpiValue" key={`frontier-${runtime.metrics.frontierSize}`}>{runtime.metrics.frontierSize}</span>
          </div>
        )}
        <div className="kpiItem">
          <span className="kpiLabel">Elapsed</span>
          <span className="kpiValue" key={`elapsed-${Math.floor(runtime.metrics.elapsedMs / 250)}`}>{formatElapsed(runtime.metrics.elapsedMs)}</span>
        </div>
      </div>

      {metricsExpanded && (
        <>
          <div className="metricsDetail">
            {!battle && (
              <div className="metricRow">
                <span>Path Length</span>
                <span>
                  {runtime.metrics.pathLength}
                  {pathQuality && (
                    <em className={`pathQuality ${pathQuality === "optimal" ? "pathOptimal" : ""}`}>{pathQuality}</em>
                  )}
                </span>
              </div>
            )}
            <div className="metricRow"><span>Steps/s</span><span>{formatFloat(runtime.metrics.actualStepsPerSec, 1)}</span></div>
            <div className="metricRow"><span>Patches</span><span>{runtime.metrics.patchCount}</span></div>
            <div className="metricRow"><span>Dirty Cells</span><span>{runtime.metrics.dirtyCellCount}</span></div>
            <div className="metricRow"><span>Avg Patches/Step</span><span>{formatFloat(runtime.metrics.avgPatchesPerStep, 2)}</span></div>
            <div className="metricRow"><span>Compute</span><span>{formatElapsed(runtime.metrics.computeMs)}</span></div>
            <div className="metricRow"><span>Utilization</span><span>{formatFloat(runtime.metrics.engineUtilizationPct, 1)}%</span></div>
          </div>

          {showGraphStats && graph && (
            <div className="graphSection">
              <div className="graphHeader">
                <span className="graphTitle">Graph</span>
                <span className="graphBadge">
                  {shortestRouteLabel(graph.shortestPathCount)}
                </span>
              </div>
              <div className="metricRow"><span>Shortest Path</span><span>{graph.shortestPathLength > 0 ? `${graph.shortestPathLength} cells` : "unreachable"}</span></div>
              <div className="metricRow"><span>Edges</span><span>{graph.edgeCount}</span></div>
              <div className="metricRow"><span>Cycles</span><span>{graph.cycleCount}</span></div>
              <div className="metricRow"><span>Dead Ends</span><span>{graph.deadEndCount}</span></div>
              <div className="metricRow"><span>Junctions</span><span>{graph.junctionCount}</span></div>
              <div className="metricRow">
                <span>Shortest Routes</span>
                <span>
                  {graph.shortestPathCount}
                  {graph.shortestPathCountCapped ? "+" : ""}
                </span>
              </div>
            </div>
          )}
        </>
      )}

      {battle && (
        <div className="battleSection">
          <div className="battleHeader">
            <span className="battleTitle">Battle</span>
            <span className="battleWinner" aria-live="polite">{battleWinnerLabel(battle)}</span>
          </div>
          <BattleSolverCard run={battle.solverA} tone="A" shortestPathLength={graph?.shortestPathLength} />
          <BattleSolverCard run={battle.solverB} tone="B" shortestPathLength={graph?.shortestPathLength} />
        </div>
      )}
    </section>
  );
}
