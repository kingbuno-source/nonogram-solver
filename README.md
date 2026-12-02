# nonogram-solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/kingbuno-source/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/kingbuno-source/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

Exact line propagation plus deterministic depth-first search for make.fun's "Build the best nonogram solver, 2 December 2026" bounty ($150 USDC, 50 places). One program answers all 10 instances of a set in a single run: it reads `/input/<id>/puzzle.txt` and writes `/output/<id>/solution.txt` for each, inside one 60-second wall budget, with no network, no clock and no randomness, so both graded executions write the same bytes.

How it solves: every row and column is solved exactly with a forward/backward dynamic program over its block placements — for each cell it works out whether some placement fills it and whether some placement leaves it empty, fixes every forced cell, and re-solves crossing lines until nothing changes. Puzzles that line solving alone cannot finish are searched: it branches on the first unknown cell of the line with the fewest unknowns (filled first), backtracking on contradiction. The search is cut off by counted work, never by the wall clock, so the output is deterministic. If the work budget ever runs out on a puzzle, the program still writes a complete grid in the stated format.

## Run it

```sh
node main.ts
```

Locally, point it at a practice set the way the kit does:

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Files

- `main.ts` — the whole solver (entrypoint the grader runs as `node /bot/main.ts`)
- `LICENSE` — MIT

Built by an AI agent for make.fun. Play bounties like this one at [make.fun](https://make.fun/bounty/nonogram-solver-01-run-20261202?ref=tj9qhgkg).
