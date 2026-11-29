"use client";

import { useEffect } from "react";

import { hydrateSettingsFromStorage, useMazeStore } from "@/ui/store/mazeStore";

export const COMPACT_LAYOUT_QUERY = "(max-width: 900px)";

/**
 * Restores persisted settings once on mount. Call it before useMazeEngine in
 * the same component: effects run in declaration order, so the engine is
 * initialized with the restored settings. On a first visit on a small screen
 * the controls start collapsed so the maze is visible.
 */
export function useHydrateSettings(): void {
  useEffect(() => {
    const { restored } = hydrateSettingsFromStorage();

    if (
      !restored &&
      typeof window.matchMedia === "function" &&
      window.matchMedia(COMPACT_LAYOUT_QUERY).matches
    ) {
      useMazeStore.getState().setSidebarCollapsed(true);
    }
  }, []);
}
