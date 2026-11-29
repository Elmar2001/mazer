"use client";

import { useEffect, useRef } from "react";

import { useMazeStore } from "@/ui/store/mazeStore";
import { GENERATOR_PSEUDOCODE } from "@/ui/docs/generatorPseudocode";
import { SOLVER_PSEUDOCODE, type SolverPseudocodeDoc } from "@/ui/docs/solverPseudocode";
import type { GeneratorPseudocodeDoc } from "@/ui/docs/generatorPseudocode";
import { appendInventorLabel } from "@/ui/constants/llmAttribution";

export function GeneratorTracePanel() {
  const settings = useMazeStore((state) => state.settings);
  const runtime = useMazeStore((state) => state.runtime);
  const toggleTraceHud = useMazeStore((state) => state.toggleTraceHud);

  const showSolverTrace =
    runtime.phase === "Solving" || runtime.phase === "Solved";
  const isBattleSolverTrace = showSolverTrace && settings.battleMode;

  const generatorDoc = GENERATOR_PSEUDOCODE[settings.generatorId] ?? null;
  const solverDocA = SOLVER_PSEUDOCODE[settings.solverId] ?? null;
  const solverDocB = SOLVER_PSEUDOCODE[settings.solverBId] ?? null;

  if (!generatorDoc || !solverDocA || !solverDocB) return null;

  const generatorTitle = appendInventorLabel(generatorDoc.title, settings.generatorId);
  const solverTitleA = appendInventorLabel(solverDocA.title, settings.solverId);
  const solverTitleB = appendInventorLabel(solverDocB.title, settings.solverBId);

  const activeSolverLineA =
    runtime.metrics.battle?.solverA.activeLine ?? runtime.solverActiveLine;
  const activeSolverLineB =
    runtime.metrics.battle?.solverB.activeLine ?? runtime.solverBActiveLine;

  const eyebrow = showSolverTrace ? "Solver Trace" : "Generator Trace";
  const title = showSolverTrace
    ? isBattleSolverTrace
      ? "Battle Mode"
      : solverTitleA
    : generatorTitle;

  return (
    <aside
      className="tracePanel"
      data-phase={runtime.phase.toLowerCase()}
      data-battle={isBattleSolverTrace}
    >
      <div className="hudHeader">
        <div>
          <span className="traceEyebrow">{eyebrow}</span>
          <h3>{title}</h3>
        </div>
        <button type="button" className="hudCloseBtn" onClick={toggleTraceHud} title="Close (T)" aria-label="Close trace">
          &#x2715;
        </button>
      </div>

      {!showSolverTrace && (
        <TraceCodeList
          keyId={settings.generatorId}
          doc={generatorDoc}
          activeLine={runtime.generatorActiveLine}
        />
      )}

      {showSolverTrace && !isBattleSolverTrace && (
        <TraceCodeList
          keyId={settings.solverId}
          doc={solverDocA}
          activeLine={activeSolverLineA}
          displayTitle={solverTitleA}
        />
      )}

      {showSolverTrace && isBattleSolverTrace && (
        <div className="traceBattleGrid">
          <TraceCodeList
            keyId={`${settings.solverId}-A`}
            doc={solverDocA}
            activeLine={activeSolverLineA}
            label="Solver A"
            displayTitle={solverTitleA}
          />
          <TraceCodeList
            keyId={`${settings.solverBId}-B`}
            doc={solverDocB}
            activeLine={activeSolverLineB}
            label="Solver B"
            displayTitle={solverTitleB}
          />
        </div>
      )}
    </aside>
  );
}

function TraceCodeList({
  keyId,
  doc,
  activeLine,
  label,
  displayTitle,
}: {
  keyId: string;
  doc: GeneratorPseudocodeDoc | SolverPseudocodeDoc;
  activeLine: number | null;
  label?: string;
  displayTitle?: string;
}) {
  const activeLineRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    if (!activeLineRef.current) {
      return;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    activeLineRef.current.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "nearest",
    });
  }, [activeLine, keyId]);

  return (
    <section className={label ? "traceCodeSection" : undefined}>
      {label && <h4 className="traceCodeTitle">{label}: {displayTitle ?? doc.title}</h4>}
      <ol className="traceCodeList" aria-label={`${label ? `${label}: ` : ""}${displayTitle ?? doc.title} pseudocode`}>
        {doc.lines.map((line, index) => {
          const lineNumber = index + 1;
          const isActive = typeof activeLine === "number" && lineNumber === activeLine;
          return (
            <li
              key={`${keyId}-line-${lineNumber}`}
              ref={isActive ? activeLineRef : undefined}
              className={isActive ? "traceLine traceLineActive" : "traceLine"}
              data-active={isActive}
              aria-current={isActive ? "step" : undefined}
            >
              <span className="traceLineNo">{lineNumber.toString().padStart(2, "0")}</span>
              <code>{line}</code>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
