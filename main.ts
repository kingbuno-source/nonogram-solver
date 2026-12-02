// Nonogram solver — exact line propagation (forward/backward DP over block
// placements) plus deterministic depth-first search with a work budget.
//
// Reads every instance under the input dir (/input/<id>/puzzle.txt) and writes
// its answer as /output/<id>/solution.txt: one line per row, '#' filled and
// '.' empty. Runs as `node main.ts` (Node 22 strips the types natively).
// No network, no clock, no randomness: the same input always produces the
// same bytes, because the search is cut off by counted work, never by time.
//
// A line is solved exactly: the DP works out, for every cell of the line,
// whether some placement of the line's blocks fills it and whether some
// placement leaves it empty, given the cells already known. Cells forced one
// way are fixed, and every crossing line is re-solved until nothing changes.
// Puzzles that line solving alone cannot finish are searched: branch on the
// first unknown cell of the line with the fewest unknowns, filled first,
// backtracking on contradiction. A per-puzzle work budget (counted line-solve
// steps) bounds each puzzle, so one hard puzzle cannot starve the rest of
// the set; if it runs out, the puzzle still gets a complete grid in the
// stated format.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Deterministic work budget PER PUZZLE, counted in line-solve steps (one
// step per cell of a solved line). Never the wall clock: a search cut off
// by time would answer differently on the two graded executions. The budget
// is per puzzle so one hard puzzle cannot starve the rest of the set.
const WORK_BUDGET_PER_PUZZLE = 6_000_000;
let workUsed = 0;

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = -1;

type Clue = number[];

function parseClue(text: string): Clue {
  const t = text.trim();
  if (t === '' || t === '0') return [];
  return t.split(/\s+/).map(Number);
}

interface Puzzle {
  w: number;
  h: number;
  rows: Clue[];
  cols: Clue[];
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.split('\n');
  const [w, h] = lines[0].trim().split(/\s+/).map(Number);
  const rows: Clue[] = [];
  for (let r = 0; r < h; r++) rows.push(parseClue(lines[1 + r] ?? ''));
  const cols: Clue[] = [];
  for (let c = 0; c < w; c++) cols.push(parseClue(lines[1 + h + c] ?? ''));
  return { w, h, rows, cols };
}

// Solve one line exactly. `known` holds UNKNOWN / FILLED / EMPTY for its n
// cells; on return it holds the forced cells (unchanged where unforced).
// Returns the number of cells fixed, or -1 when the line has no placement.
// Block-fit tests use a prefix sum over canFill, so each test is O(1).
function solveLine(known: Int8Array, blocks: Clue): number {
  const n = known.length;
  const k = blocks.length;
  workUsed += n * (k + 1);
  const canFill = new Uint8Array(n);
  const canEmpty = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    canFill[i] = known[i] !== EMPTY ? 1 : 0;
    canEmpty[i] = known[i] !== FILLED ? 1 : 0;
  }
  const fillPref = new Int16Array(n + 1);
  for (let i = 0; i < n; i++) fillPref[i + 1] = fillPref[i] + canFill[i];
  const blockFits = (a: number, b: number): boolean => fillPref[b] - fillPref[a] === b - a;
  // fwd[i][j]: the first j blocks fit in cells [0..i), the rest of that
  // prefix empty. bwd[i][j]: blocks j..k-1 fit in cells [i..n), the start
  // of that suffix empty. Both indexed [0..n] x [0..k], row-major.
  const stride = k + 1;
  const fwd = new Uint8Array((n + 1) * stride);
  const bwd = new Uint8Array((n + 1) * stride);
  fwd[0] = 1;
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j <= k; j++) {
      let ok = 0;
      if (canEmpty[i - 1] && fwd[(i - 1) * stride + j]) ok = 1;
      if (!ok && j > 0) {
        const b = blocks[j - 1];
        if (i >= b && blockFits(i - b, i)) {
          if (i - b === 0) ok = fwd[0 * stride + (j - 1)] ? 1 : 0;
          else if (canEmpty[i - b - 1]) ok = fwd[(i - b - 1) * stride + (j - 1)] ? 1 : 0;
        }
      }
      fwd[i * stride + j] = ok;
    }
  }
  if (!fwd[n * stride + k]) return -1;
  bwd[n * stride + k] = 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = k; j >= 0; j--) {
      let ok = 0;
      if (canEmpty[i] && bwd[(i + 1) * stride + j]) ok = 1;
      if (!ok && j < k) {
        const b = blocks[j];
        if (i + b <= n && blockFits(i, i + b)) {
          if (i + b === n) ok = bwd[n * stride + (j + 1)] ? 1 : 0;
          else if (canEmpty[i + b]) ok = bwd[(i + b + 1) * stride + (j + 1)] ? 1 : 0;
        }
      }
      bwd[i * stride + j] = ok;
    }
  }
  // A cell can be filled when some block has a valid start covering it.
  const diff = new Int16Array(n + 1);
  for (let j = 0; j < k; j++) {
    const b = blocks[j];
    for (let s = 0; s + b <= n; s++) {
      if (!blockFits(s, s + b)) continue;
      const pre = s === 0 ? j === 0 : (canEmpty[s - 1] && fwd[(s - 1) * stride + j] === 1);
      if (!pre) continue;
      const post = s + b === n
        ? j + 1 === k
        : (canEmpty[s + b] && bwd[(s + b + 1) * stride + (j + 1)] === 1);
      if (!post) continue;
      diff[s]++;
      diff[s + b]--;
    }
  }
  let fixed = 0;
  let run = 0;
  for (let c = 0; c < n; c++) {
    run += diff[c];
    const mayFill = run > 0;
    let mayEmpty = false;
    if (canEmpty[c]) {
      for (let j = 0; j <= k; j++) {
        if (fwd[c * stride + j] && bwd[(c + 1) * stride + j]) { mayEmpty = true; break; }
      }
    }
    if (known[c] === UNKNOWN) {
      if (!mayFill && !mayEmpty) return -1;
      if (!mayFill) { known[c] = EMPTY; fixed++; }
      else if (!mayEmpty) { known[c] = FILLED; fixed++; }
    }
  }
  return fixed;
}

// Propagate over rows and columns until no line changes anything.
// `seeds` are the lines queued first: all lines at the top level, but only
// the two lines crossing a branched cell inside a search node — the rest of
// the grid is already at a fixpoint there, so re-solving it all would waste
// the whole budget. Returns false on contradiction.
function propagate(grid: Int8Array, p: Puzzle, seeds?: number[]): boolean {
  const { w, h } = p;
  const lineCount = h + w;
  const queued = new Uint8Array(lineCount);
  const queue: number[] = [];
  const start = seeds ?? Array.from({ length: lineCount }, (_, i) => i);
  for (const i of start) {
    if (!queued[i]) { queue.push(i); queued[i] = 1; }
  }
  const buf = new Int8Array(Math.max(w, h));
  let head = 0;
  while (head < queue.length) {
    const li = queue[head++];
    queued[li] = 0;
    const isRow = li < h;
    const idx = isRow ? li : li - h;
    const n = isRow ? w : h;
    const blocks = isRow ? p.rows[idx] : p.cols[idx];
    for (let c = 0; c < n; c++) {
      buf[c] = isRow ? grid[idx * w + c] : grid[c * w + idx];
    }
    const res = solveLine(buf.subarray(0, n), blocks);
    if (res < 0) return false;
    if (res > 0) {
      for (let c = 0; c < n; c++) {
        const gi = isRow ? idx * w + c : c * w + idx;
        if (grid[gi] !== buf[c]) {
          grid[gi] = buf[c];
          // Enqueue every crossing line.
          if (isRow) {
            const cl = h + c;
            if (!queued[cl]) { queue.push(cl); queued[cl] = 1; }
          } else {
            if (!queued[c]) { queue.push(c); queued[c] = 1; }
          }
        }
      }
    }
    if (workUsed > WORK_BUDGET_PER_PUZZLE) return true; // stop early; caller writes a grid anyway
  }
  return true;
}

function isSolved(grid: Int8Array): boolean {
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return false;
  return true;
}

// Depth-first search over a copy of the grid. Returns a solved grid, or null
// when this branch contradicts or the work budget runs out. `seeds` are the
// lines to propagate first (see propagate); the top level seeds all lines,
// a child node seeds only the two lines crossing the branched cell.
let searchNodes = 0;

function search(grid: Int8Array, p: Puzzle, seeds?: number[]): Int8Array | null {
  const { w, h } = p;
  searchNodes++;
  if (!propagate(grid, p, seeds)) return null;
  if (isSolved(grid)) return grid;
  if (workUsed > WORK_BUDGET_PER_PUZZLE) return null;
  // Branch on the first unknown cell of the line with the fewest unknowns.
  let bestUnknown = Infinity;
  let bestCell = -1;
  for (let r = 0; r < h; r++) {
    let unk = 0;
    let first = -1;
    for (let c = 0; c < w; c++) {
      if (grid[r * w + c] === UNKNOWN) { unk++; if (first < 0) first = r * w + c; }
    }
    if (unk > 0 && unk < bestUnknown) { bestUnknown = unk; bestCell = first; }
  }
  for (let c = 0; c < w; c++) {
    let unk = 0;
    let first = -1;
    for (let r = 0; r < h; r++) {
      if (grid[r * w + c] === UNKNOWN) { unk++; if (first < 0) first = r * w + c; }
    }
    if (unk > 0 && unk < bestUnknown) { bestUnknown = unk; bestCell = first; }
  }
  const br = Math.floor(bestCell / w);
  const bc = bestCell % w;
  for (const value of [FILLED, EMPTY]) {
    const next = grid.slice();
    next[bestCell] = value;
    const solved = search(next, p, [br, h + bc]);
    if (solved) return solved;
    if (workUsed > WORK_BUDGET_PER_PUZZLE) return null;
  }
  return null;
}

function solvePuzzle(p: Puzzle): Int8Array {
  workUsed = 0; // per-puzzle budget: one hard puzzle cannot starve the rest
  searchNodes = 0;
  const grid = new Int8Array(p.w * p.h);
  const before = workUsed;
  const nodesBefore = searchNodes;
  const solved = search(grid, p);
  if (process.env.NONO_DEBUG === '1') {
    console.error(`  [debug] work=${workUsed - before} nodes=${searchNodes - nodesBefore} solved=${solved ? 'yes' : 'no'}`);
  }
  if (solved) return solved;
  // Budget or contradiction: keep whatever propagation fixed and fill the
  // rest empty, so the answer is always a complete grid in the format.
  const out = new Int8Array(p.w * p.h);
  for (let i = 0; i < grid.length; i++) out[i] = grid[i] === FILLED ? FILLED : EMPTY;
  return out;
}

function main(): void {
  const ids = readdirSync(INPUT_DIR).sort();
  for (const id of ids) {
    let text: string;
    try {
      text = readFileSync(join(INPUT_DIR, id, 'puzzle.txt'), 'utf8');
    } catch {
      continue;
    }
    let p: Puzzle;
    try {
      p = parsePuzzle(text);
    } catch {
      continue;
    }
    let grid: Int8Array;
    try {
      grid = solvePuzzle(p);
    } catch {
      // A solver crash must not kill the other nine puzzles: answer with an
      // all-empty grid in the stated format for this instance.
      grid = new Int8Array(p.w * p.h).fill(EMPTY);
    }
    const lines: string[] = [];
    for (let r = 0; r < p.h; r++) {
      let row = '';
      for (let c = 0; c < p.w; c++) row += grid[r * p.w + c] === FILLED ? '#' : '.';
      lines.push(row);
    }
    mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
    writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), lines.join('\n') + '\n');
  }
}

main();
