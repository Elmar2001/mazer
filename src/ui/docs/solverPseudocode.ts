import type { SolverPluginId } from "@/core/plugins/solvers";

export interface SolverPseudocodeDoc {
  title: string;
  summary: string;
  lines: string[];
}

export const SOLVER_PSEUDOCODE: Record<SolverPluginId, SolverPseudocodeDoc> = {
  "random-mouse": {
    title: "Random Mouse",
    summary: "Follows passages and picks a random branch at every junction until it stumbles onto the goal.",
    lines: [
      "initialize at start and mark visited/current",
      "if current is goal: reconstruct and finish",
      "follow the passage; at junctions pick a random branch (reverse only at dead ends)",
      "record first-discovery parent edges",
      "if goal reached: mark path and finish",
      "if stuck or the move budget is spent: give up (no path)",
    ],
  },
  bfs: {
    title: "Breadth-First Search (BFS)",
    summary: "Queue-based level expansion for shortest path on unweighted graph.",
    lines: [
      "initialize queue with start and mark as frontier",
      "if queue is empty: no path",
      "dequeue next cell and mark visited/current",
      "if current is goal: reconstruct path and finish",
      "enqueue each undiscovered open neighbor",
    ],
  },
  dfs: {
    title: "Depth-First Search (DFS)",
    summary: "Stack-driven deep exploration with backtracking.",
    lines: [
      "initialize stack with start and mark as frontier",
      "if stack is empty: no path",
      "pop top cell and mark visited/current",
      "if current is goal: reconstruct path and finish",
      "push undiscovered open neighbors",
    ],
  },
  astar: {
    title: "A* Search",
    summary: "Prioritize open set by g(n)+h(n) heuristic score.",
    lines: [
      "seed open set with start and initialize scores",
      "if open set is empty: no path",
      "pick node with minimum f-score from open set",
      "if current is goal: reconstruct path and finish",
      "relax neighbors and update open set entries",
    ],
  },
  "astar-euclidean": {
    title: "A* (Euclidean)",
    summary: "A* variant using Euclidean heuristic distance.",
    lines: [
      "seed open set with start and euclidean heuristic",
      "if open set is empty: no path",
      "pick node with minimum f-score",
      "if current is goal: reconstruct path and finish",
      "relax neighbors and update g/f scores",
    ],
  },
  dijkstra: {
    title: "Dijkstra",
    summary: "Expand the minimum distance frontier each step.",
    lines: [
      "initialize distance(start)=0 and push start",
      "if open set is empty: no path",
      "pick node with smallest known distance",
      "if current is goal: reconstruct path and finish",
      "relax neighbor distances and enqueue improvements",
    ],
  },
  bmssp: {
    title: "BMSSP (Bounded Multi-Source Shortest Path)",
    summary: "Recursive bounded frontier reduction inspired by the 2025 BMSSP paper.",
    lines: [
      "initialize top-level boundary, complete start, and seed the frontier",
      "if level is zero: run bounded mini-Dijkstra from the singleton source",
      "run k bounded relaxation rounds to collect witnesses and choose pivots",
      "pull the next smallest pivot batch and recurse one level lower",
      "relax edges from the returned complete batch and requeue labels in range",
      "if the bounded frontier is empty: reconstruct the path and finish",
    ],
  },
  "bellman-ford": {
    title: "Bellman-Ford",
    summary: "Repeated pass-snapshot edge relaxation until distances converge.",
    lines: [
      "initialize distance(start)=0 and all others to infinity",
      "for each pass, relax every open maze edge against previous-pass distances",
      "record improved parent links and frontier updates",
      "if a full pass makes no improvements: distances converged",
      "reconstruct path from goal via parents and finish",
    ],
  },
  "iterative-deepening-dfs": {
    title: "Iterative Deepening DFS (IDDFS)",
    summary: "Depth-limited DFS repeated with a growing depth limit.",
    lines: [
      "initialize depth limit to zero",
      "run depth-limited DFS (skip cells already reached at a shallower depth)",
      "if goal found: the DFS stack is the path; finish",
      "increase depth limit and restart from start",
      "if nothing was cut off or no new cells were reached: no path",
    ],
  },
  "greedy-best-first": {
    title: "Greedy Best-First",
    summary: "Expand node closest to goal by heuristic only.",
    lines: [
      "initialize open set with start",
      "if open set is empty: no path",
      "pick node with smallest heuristic distance",
      "if current is goal: reconstruct path and finish",
      "add undiscovered open neighbors",
    ],
  },
  "bidirectional-bfs": {
    title: "Bidirectional BFS",
    summary: "Grow BFS frontiers from start and goal until they meet.",
    lines: [
      "initialize two frontiers: from start and from goal",
      "if either frontier is exhausted: no path",
      "expand one side (usually smaller frontier)",
      "if frontiers meet: stitch path and finish",
      "otherwise continue alternating expansions",
    ],
  },
  "collision-solver": {
    title: "Collision Solver (Bidirectional BFS)",
    summary: "Same algorithm as Bidirectional BFS: two BFS frontiers grow until they collide.",
    lines: [], // shared with bidirectional-bfs (see SOLVER_PSEUDOCODE_ALIAS_SOURCES)
  },
  "dead-end-filling": {
    title: "Dead-End Filling",
    summary: "Iteratively remove dead ends, leaving the solution corridor.",
    lines: [
      "scan grid and enqueue non-endpoint dead ends",
      "if no dead ends exist: remaining cells are final path",
      "if queue exhausted: finalize remaining path",
      "remove one dead end cell from consideration",
      "update neighbor degrees and enqueue new dead ends",
    ],
  },
  "cul-de-sac-filler": {
    title: "Cul-de-sac Filler (Dead-End Filling)",
    summary: "Prune cul-de-sac branches first, then route on the reduced graph.",
    lines: [
      "initialize node degrees and enqueue removable non-endpoint leaves",
      "iteratively remove queued cul-de-sac nodes and update neighbor degrees",
      "when pruning stabilizes, start BFS on remaining non-removed graph",
      "if goal is discovered, reconstruct the reduced-graph route",
      "expand BFS frontier over non-removed nodes only",
      "if BFS exhausts without goal, report no path",
      "trace and paint the final mapped route",
    ],
  },
  "blind-alley-sealer": {
    title: "Blind Alley Sealer (Dead-End Filling)",
    summary: "Same algorithm as Dead-End Filling: seals blind alleys until only the route remains.",
    lines: [], // shared with dead-end-filling (see SOLVER_PSEUDOCODE_ALIAS_SOURCES)
  },
  "blind-alley-filler": {
    title: "Blind Alley Filler (Dead-End Filling)",
    summary: "Same algorithm as Dead-End Filling: fills blind alleys until only the route remains.",
    lines: [], // shared with dead-end-filling (see SOLVER_PSEUDOCODE_ALIAS_SOURCES)
  },
  "weighted-astar": {
    title: "Weighted A*",
    summary: "A* with inflated heuristic for speed-biased search.",
    lines: [
      "seed open set and weighted heuristic score",
      "if open set is empty: no path",
      "pick node with minimum weighted f-score",
      "if current is goal: reconstruct path and finish",
      "relax neighbors and update weighted priorities",
    ],
  },
  "lee-wavefront": {
    title: "Lee Wavefront",
    summary: "Wave expansion from goal, then reverse trace to start.",
    lines: [
      "initialize reverse wave from goal",
      "if wave cannot reach start: no path",
      "expand one wave node and record distances",
      "switch to trace phase once start distance is known",
      "trace downhill distance steps toward goal",
      "finish once trace reaches goal",
    ],
  },
  "flood-fill": {
    title: "Flood Fill (Lee Wavefront)",
    summary: "Same algorithm as Lee Wavefront: flood distances from the goal, then walk downhill.",
    lines: [], // shared with lee-wavefront (see SOLVER_PSEUDOCODE_ALIAS_SOURCES)
  },
  "shortest-path-finder": {
    title: "Shortest Path Finder (BFS)",
    summary: "Same algorithm as Breadth-First Search: layer-by-layer expansion finds a shortest path.",
    lines: [], // shared with bfs (see SOLVER_PSEUDOCODE_ALIAS_SOURCES)
  },
  "shortest-paths-finder": {
    title: "Shortest Paths Finder (All)",
    summary: "Compute and mark all cells belonging to shortest routes.",
    lines: [
      "run BFS distances from start",
      "run BFS distances from goal",
      "derive shortest length from start to goal",
      "collect nodes where dStart + dGoal == shortest",
      "mark all collected shortest-path nodes",
      "finish after full shortest-set marking",
    ],
  },
  "wall-follower": {
    title: "Wall Follower (Right-Hand)",
    summary: "Local rule: keep right hand on wall while moving.",
    lines: [
      "initialize at start and mark visited",
      "if current already goal: reconstruct and finish",
      "pick next step by right-hand priority",
      "if goal reached after move: reconstruct and finish",
      "otherwise continue following wall",
    ],
  },
  "left-wall-follower": {
    title: "Wall Follower (Left-Hand)",
    summary: "Local rule: keep left hand on wall while moving.",
    lines: [
      "initialize at start and mark visited",
      "if current already goal: reconstruct and finish",
      "pick next step by left-hand priority",
      "if goal reached after move: reconstruct and finish",
      "otherwise continue following wall",
    ],
  },
  pledge: {
    title: "Pledge Algorithm",
    summary: "Maintain preferred heading and net turn sum while wall-following.",
    lines: [
      "initialize preferred heading from start toward goal",
      "if preferred heading is open and not wall-following: move straight",
      "otherwise wall-follow (right-hand priority) and update turn sum",
      "leave wall-follow mode only when heading matches preferred and turn sum is zero",
      "if goal reached: reconstruct path and finish",
      "if no move exists or the move budget is spent: no path",
    ],
  },
  tremaux: {
    title: "Tremaux",
    summary: "Mark every passage walked; never re-enter a passage marked twice.",
    lines: [
      "start at the entrance; the once-marked route holds only the start",
      "take a random unmarked passage and mark it once",
      "if it leads to an already-visited cell: turn straight back (now marked twice)",
      "dead end: walk back along the once-marked route, marking it twice",
      "goal reached: the once-marked passages are the path",
      "back at the entrance with no unmarked passages: no path",
    ],
  },
  chain: {
    title: "Chain (Bidirectional BFS)",
    summary: "Same algorithm as Bidirectional BFS: chains of frontier cells grow from both ends until they link.",
    lines: [], // shared with bidirectional-bfs (see SOLVER_PSEUDOCODE_ALIAS_SOURCES)
  },
  "q-learning": {
    title: "Q-Learning (RL)",
    summary: "Reinforcement learning agent explores repeatedly, updating a Q-table until optimal path is learned.",
    lines: [
      "run training episode: agent walks maze with ε-greedy policy",
      "update Q(s,a) ← Q(s,a) + α·(r + γ·max Q(s') − Q(s,a))",
      "decay ε from exploration toward exploitation",
      "after training: follow greedy policy from start",
      "mark learned path and finish",
    ],
  },
  "ant-colony": {
    title: "Ant Colony Optimization",
    summary: "Simulated ants deposit pheromones; shorter paths get stronger trails guiding future ants.",
    lines: [
      "release ants: each walks maze weighted by pheromone intensity",
      "ants backtrack from dead ends to find alternate routes",
      "evaporate pheromones globally by decay factor ρ",
      "successful ants deposit pheromone inversely proportional to path length",
      "elite bonus: reinforce global best path each generation",
      "after training: trace best path found and finish",
    ],
  },
  genetic: {
    title: "Genetic Algorithm",
    summary: "Evolve populations of movement chromosomes and keep the fittest path candidates.",
    lines: [
      "initialize a random chromosome population",
      "simulate each chromosome and score by goal proximity/path quality",
      "select elite chromosomes",
      "create next generation via crossover + mutation",
      "if solved or generation cap reached: pick best/fallback path",
      "trace final best path and finish",
    ],
  },
  "rrt-star": {
    title: "RRT* (Grid Approximation)",
    summary: "Grow a sampled search tree from start, with local rewiring for lower-cost parents.",
    lines: [
      "initialize tree at start with frontier edges",
      "sample random target (goal-biased) and pick best frontier expansion",
      "insert new node into tree",
      "attempt local rewiring to reduce path costs",
      "if goal reached or budget exhausted: finalize best/fallback path",
      "trace final path and finish",
    ],
  },
  physarum: {
    title: "Physarum (Slime Mold)",
    summary: "Adapt tube conductivities from pressure-driven flow until a dominant route emerges.",
    lines: [
      "initialize edge conductivities and terminal pressures (start=1, goal=0)",
      "run one Gauss-Seidel pressure relaxation sweep",
      "compute edge flows and update conductivity with growth/decay rule",
      "map high-conductivity corridors to visited/frontier overlays",
      "when converged, greedily extract max-conductivity path",
      "fallback to BFS path only if extraction stalls",
    ],
  },
  "electric-circuit": {
    title: "Electric Circuit (Resistor Network)",
    summary: "Solve Laplace voltages, then descend voltage gradient to the goal.",
    lines: [
      "set boundary voltages (start=1, goal=0) and initialize others",
      "run one voltage relaxation sweep over non-terminal cells",
      "emit gradient overlays from voltage bands",
      "repeat until max voltage delta is below epsilon",
      "extract path by steepest voltage drop at each step",
      "fallback to BFS path only if greedy descent fails",
    ],
  },
  "ida-star": {
    title: "IDA* (Iterative Deepening A*)",
    summary: "Depth-first f-bound search with explicit stack and increasing thresholds.",
    lines: [
      "initialize threshold = h(start)",
      "expand depth-first within the f-bound (skip cells already reached cheaper)",
      "if f(node) exceeds threshold: prune and remember the smallest excess",
      "if goal reached: the DFS stack is the path; finish",
      "when the stack empties: clear the wave and raise threshold",
      "if nothing exceeded the bound: no path",
    ],
  },
  "potential-field": {
    title: "Artificial Potential Field",
    summary: "Move by local potential minima with random escape from local traps.",
    lines: [
      "at each step score neighbors by attraction + repulsion + revisit penalty",
      "move to minimum-potential neighbor",
      "detect stagnation from repeated revisits",
      "enter short random-escape mode when stuck counter exceeds threshold",
      "mark traversed cells as visited/current during movement",
      "when goal reached, reconstruct and mark final path",
    ],
  },
  "frontier-explorer": {
    title: "Frontier-Based Exploration",
    summary: "Explore unknown map boundary first, then navigate once goal is known.",
    lines: [
      "reveal start cell and immediate traversable neighbors",
      "frontier = known cells bordering unknown territory",
      "explore: BFS through known cells to the nearest frontier",
      "move one step and reveal the new neighborhood",
      "once the goal is known, navigate to it over the known map",
      "trace final path at the goal (or stop when no frontier remains)",
    ],
  },
  "fringe-search": {
    title: "Fringe Search",
    summary: "Threshold-layered search with now/later lists instead of priority queue.",
    lines: [
      "initialize now=[start], later=[], threshold=h(start)",
      "pop one node from now each step",
      "if f(node) > threshold, move node to later",
      "otherwise expand neighbors and relax g/parent links",
      "when now empties, set threshold=min exceeded f and swap lists",
      "finish when goal is expanded or both lists are exhausted",
    ],
  },
};

/**
 * Pure aliases delegate to another plugin's stepper, so their trace reports
 * the canonical implementation's line numbers. They share its pseudocode
 * (keeping their own title and summary) so the highlighted line always
 * matches what is running.
 */
export const SOLVER_PSEUDOCODE_ALIAS_SOURCES: Partial<
  Record<SolverPluginId, SolverPluginId>
> = {
  chain: "bidirectional-bfs",
  "collision-solver": "bidirectional-bfs",
  "blind-alley-sealer": "dead-end-filling",
  "blind-alley-filler": "dead-end-filling",
  "flood-fill": "lee-wavefront",
  "shortest-path-finder": "bfs",
};

for (const [aliasId, sourceId] of Object.entries(
  SOLVER_PSEUDOCODE_ALIAS_SOURCES,
) as Array<[SolverPluginId, SolverPluginId]>) {
  SOLVER_PSEUDOCODE[aliasId] = {
    ...SOLVER_PSEUDOCODE[aliasId],
    lines: [...SOLVER_PSEUDOCODE[sourceId].lines],
  };
}
