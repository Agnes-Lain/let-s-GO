// Bot level 3 — 挑战 Challenge (spec docs/specs/M6c-challenge-bot-mcts.md §4): a Monte-Carlo
// tree search (UCT with a RAVE/AMAF blend) over all legal moves, widened by prior. Priors come
// from the level-2 scores and a small tactical layer (`forcedCapture`) at the root and from cheap
// shape rules in the tree; playouts use the policy of policy.ts. The budget is a count of
// playouts (and tactical nodes), never a time, so a move replays exactly from its seed (AC 14, 17).
import {
  groupAt,
  legalMoves,
  play,
  type Color,
  type GameState,
  type Group,
  type Point,
} from '@/engine';

import { isOwnEye } from './eyes';
import { forcedCapture, judgeAttack } from './forcedCapture';
import { scoreMoves, type MoveKind } from './level2';
import { PlayoutBoard } from './playout';
import { PolicyBoard } from './policy';
import { createRng, deriveSeed } from './rng';

/** Playouts per move on 9×9 (AC 16–17: mean ≤ 120 ms desktop). */
export const MCTS_PLAYOUTS_9 = 200;
/** Playouts per move on 13×13 (PO §10a.1: 2 s on a phone, p95 ≤ 330 ms desktop). */
export const MCTS_PLAYOUTS_13 = 150;
/** Plies per playout, counted from the root (tree moves included). */
export const MCTS_MAX_PLIES_9 = 120;
export const MCTS_MAX_PLIES_13 = 260;
/** Node cap of the root's tactical layer (§4.4: ≤ 4 questions of ≈ 600 nodes). */
export const TACTIC_NODES = 2400;
/** Nodes of one tactical question. */
export const TACTIC_QUESTION_NODES = 600;
/** Tactical questions per move. */
export const TACTIC_QUESTIONS = 4;
/** Attacker moves a tactical question may use (ladders to the corner fit). */
export const TACTIC_MAX_MOVES = 8;
/** Engine nodes that cost as much as one playout (tactical nodes are counted in the budget). */
export const TACTIC_NODES_PER_PLAYOUT = 6;
/** UCT exploration constant. */
export const UCT_C = 0.1;
/** RAVE equivalence: β = sqrt(K / (3n + K)). */
export const RAVE_K = 500;
/** The prior counts as this many visits at its own win rate. */
export const PRIOR_VISITS = 10;
/**
 * Root captures, saves and proven ladders count their prior as this many visits: light playouts
 * cannot see that one or two stones matter, the tactical layer can (§4.4, §8 risk 1).
 */
export const TACTIC_PRIOR_VISITS = 150;
/** Extra virtual visits per point of a tactical move's level-2 score. */
export const TACTIC_SCORE_VISITS = 4;
/**
 * The playout reward blends the win (weight 1 − MARGIN_WEIGHT) with a soft margin
 * 0.5 + 0.5·tanh(margin / MARGIN_SCALE), so a stone more or less still moves the value.
 */
export const MARGIN_WEIGHT = 0.5;
export const MARGIN_SCALE = 20;
/** Progressive widening: a node with n visits offers its best WIDEN_BASE + floor(sqrt(n)) moves. */
export const WIDEN_BASE = 4;
/** A leaf is expanded on this visit. */
export const EXPAND_AT = 2;
/**
 * A move is "useless" (filling own territory, a hopeless invasion) when the playouts give the
 * point and all its neighbours to one side at least this often (T5, AC 10).
 */
export const SETTLED_OWNERSHIP = 0.9;
/**
 * PO 2026-11-27 (play-test: too strong): the final pick is a seeded draw among root moves whose
 * visits are at least PICK_CLOSE × the leader's, weighted visits^(1 / PICK_TEMPERATURE). A clear
 * leader is still always played; captures and saves are never dropped for a quiet move. Only when
 * the bot is ahead (PICK_AHEAD): in a close or lost game it plays its most-visited move. 0 = off.
 */
export const PICK_TEMPERATURE = 4;
export const PICK_CLOSE = 0.15;
/** The draw happens only when the bot's playouts win at least this share (it relaxes when ahead). */
export const PICK_AHEAD = 0.6;

/** The level-3 budget of one move: counts, never a time (AC 17). */
export interface MctsBudget {
  playouts: number;
  maxPlies: number;
}

export function mctsBudget(size: number): MctsBudget {
  return size >= 13
    ? { playouts: MCTS_PLAYOUTS_13, maxPlies: MCTS_MAX_PLIES_13 }
    : { playouts: MCTS_PLAYOUTS_9, maxPlies: MCTS_MAX_PLIES_9 };
}

/** Tuning overrides (`npm run tune:bot9` / `tune:bot13`, AC 19); default: the constants. */
export interface SearchTuning {
  playouts?: number;
  uctC?: number;
  raveK?: number;
  pickTemperature?: number;
  pickClose?: number;
  pickAhead?: number;
}

export interface RootChild {
  point: Point;
  /** Prior win rate in 0..1 (level-2 score + tactics). */
  prior: number;
  visits: number;
  /** Playouts won by the bot after this move. */
  wins: number;
  kind: MoveKind;
}

export interface Level3Search {
  /** Root moves, best prior first (vetoed moves are left out). */
  children: RootChild[];
  /** Playouts run for this move. */
  playouts: number;
  /** Engine nodes used by the tactical layer. */
  tacticNodes: number;
  /** Share of the playouts the bot won (0 when none ran). */
  winRate: number;
  /** The chosen move (null: the bot passes). */
  best: RootChild | null;
}

const other = (c: Color): Color => (c === 'B' ? 'W' : 'B');

interface RootMove {
  cell: number;
  prior: number;
  kind: MoveKind;
  /** A capture, a save or a proven ladder: never "useless". */
  tactical: boolean;
  /** Virtual visits of the prior. */
  weight: number;
}

interface RootAnalysis {
  moves: RootMove[];
  /** Legal points that are not own eyes (before vetoes). */
  legal: number;
  onlyMove: number;
  nodes: number;
}

/** Distinct groups of `color` with at most `max` liberties, biggest first. */
function weakGroups(state: GameState, color: Color, max: number): Group[] {
  const { size, cells } = state.board;
  const seen = new Uint8Array(cells.length);
  const groups: Group[] = [];
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== color || seen[i]) continue;
    const group = groupAt(state.board, { x: i % size, y: Math.floor(i / size) });
    if (!group) continue;
    for (const s of group.stones) seen[s.y * size + s.x] = 1;
    if (group.liberties.length <= max) groups.push(group);
  }
  return groups.sort((a, b) => b.stones.length - a.stones.length);
}

/**
 * The root moves (§4.2, §4.4): every legal point but own eyes, with the level-2 score as prior;
 * the tactical layer raises proven captures and vetoes lost ladders; bad self-ataris are vetoed.
 */
function analyseRoot(state: GameState, board: PolicyBoard): RootAnalysis {
  const bot = state.toPlay;
  const size = state.board.size;
  const scored = new Map(scoreMoves(state).map((m) => [m.point.y * size + m.point.x, m]));
  const legal = legalMoves(state).filter((p) => !isOwnEye(state.board, p, bot));
  /** Proven capturing moves → attacker moves they need (fewest = the reading's answer). */
  const proven = new Map<number, number>();
  const vetoed = new Set<number>();
  let nodes = 0;
  let questions = 0;
  const left = () => Math.min(TACTIC_QUESTION_NODES, TACTIC_NODES - nodes);

  // Opponent groups with two liberties: which liberty captures them by force (ladder, T4)?
  const asks: { group: Group; own: boolean }[] = [
    ...weakGroups(state, bot, 1).map((group) => ({ group, own: true })),
    ...weakGroups(state, other(bot), 2)
      .filter((g) => g.liberties.length === 2)
      .map((group) => ({ group, own: false })),
  ].sort((a, b) => b.group.stones.length - a.group.stones.length);
  for (const { group, own } of asks) {
    if (questions >= TACTIC_QUESTIONS || left() <= 0) break;
    questions++;
    const target = group.stones[0];
    if (own) {
      // An own group in atari: extending into a proven ladder is vetoed (T4b).
      const liberty = group.liberties[0];
      const result = play(state, liberty);
      if (!result.ok || result.facts.captured.length > 0) continue;
      if (result.facts.playedGroup.liberties.length > 2) continue;
      const search = forcedCapture(result.state, {
        attacker: other(bot),
        target,
        maxMoves: TACTIC_MAX_MOVES,
        maxNodes: left(),
      });
      nodes += search.nodes;
      if (search.forced) vetoed.add(liberty.y * size + liberty.x);
    } else {
      for (const liberty of group.liberties) {
        const budget = Math.floor(left() / 2);
        if (budget <= 0) break;
        const judged = judgeAttack(
          state,
          { attacker: bot, target, maxMoves: TACTIC_MAX_MOVES, maxNodes: budget },
          liberty,
        );
        if (!judged.ok) continue;
        nodes += judged.nodes;
        if (judged.forced && judged.moves !== null) {
          proven.set(liberty.y * size + liberty.x, judged.moves);
        }
      }
    }
  }

  const fastest = Math.min(...proven.values());
  const moves: RootMove[] = [];
  for (const p of legal) {
    const cell = p.y * size + p.x;
    if (vetoed.has(cell) || board.isBadSelfAtari(cell)) continue;
    const m = scored.get(cell);
    let prior = m ? 0.5 + Math.max(-12, Math.min(20, m.score)) / 45 : 0.15;
    let kind: MoveKind = m?.kind ?? 'random';
    // A quiet move between two strong walls (dame-like, T6) is worth little: a low prior keeps the
    // small budget away from it (PO 2026-11-27).
    if ((kind === 'pressure' || kind === 'random') && betweenStrongWalls(state, p)) {
      prior = Math.min(prior, QUIET_CONTACT_PRIOR);
    }
    const need = proven.get(cell);
    if (need !== undefined) {
      // The fastest forced capture is the reading's answer (T4: c2, not b3).
      prior = need === fastest ? 0.99 : 0.9;
      if (kind === 'random' || kind === 'pressure') kind = 'atari';
    }
    const tactical = need === fastest || kind === 'capture' || kind === 'save';
    // Tactical moves count as won playouts (prior 1, even in a won game where every move scores
    // about 1), weighted more the bigger their level-2 score (capture 2 stones > save 1 stone).
    const score = need === fastest ? 30 : Math.max(0, Math.min(30, m?.score ?? 0));
    moves.push({
      cell,
      prior: tactical ? 1 : Math.max(0.05, Math.min(0.95, prior)),
      kind,
      tactical,
      weight: tactical ? TACTIC_PRIOR_VISITS + TACTIC_SCORE_VISITS * score : PRIOR_VISITS,
    });
  }
  // Best prior first (tactical moves by weight); ties keep the engine's point order.
  moves.sort((a, b) => b.prior - a.prior || b.weight - a.weight);
  const only = legal.length === 1 ? legal[0].y * size + legal[0].x : -1;
  return { moves, legal: legal.length, onlyMove: only, nodes };
}

/** Liberties a neighbouring group needs for `betweenStrongWalls`. */
const STRONG_WALL_LIBERTIES = 4;
/** Prior of a quiet move between two strong walls of both colours. */
export const QUIET_CONTACT_PRIOR = 0.3;

/** `p` touches stones of both colours and every touching group has ≥ 4 liberties. */
function betweenStrongWalls(state: GameState, p: Point): boolean {
  const { size } = state.board;
  const colours = new Set<Color>();
  for (const [x, y] of [
    [p.x - 1, p.y],
    [p.x + 1, p.y],
    [p.x, p.y - 1],
    [p.x, p.y + 1],
  ]) {
    if (x < 0 || y < 0 || x >= size || y >= size) continue;
    const group = groupAt(state.board, { x, y });
    if (!group) continue;
    if (group.liberties.length < STRONG_WALL_LIBERTIES) return false;
    colours.add(group.color);
  }
  return colours.size === 2;
}

/** The search tree in preallocated typed arrays (§4.1); node 0 is the root. */
class Tree {
  readonly move: Int16Array;
  readonly first: Int32Array;
  readonly count: Int16Array;
  readonly visits: Int32Array;
  readonly wins: Float32Array;
  readonly raveVisits: Float32Array;
  readonly raveWins: Float32Array;
  readonly prior: Float32Array;
  readonly priorVisits: Float32Array;
  size = 1;

  constructor(capacity: number) {
    this.move = new Int16Array(capacity);
    this.first = new Int32Array(capacity).fill(-1);
    this.count = new Int16Array(capacity);
    this.visits = new Int32Array(capacity);
    this.wins = new Float32Array(capacity);
    this.raveVisits = new Float32Array(capacity);
    this.raveWins = new Float32Array(capacity);
    this.prior = new Float32Array(capacity);
    this.priorVisits = new Float32Array(capacity);
  }

  /** Adds the children of `node` (already sorted, best prior first). */
  expand(
    node: number,
    cells: ArrayLike<number>,
    priors: ArrayLike<number>,
    weights: ArrayLike<number>,
    n: number,
  ): void {
    const room = Math.min(n, this.move.length - this.size);
    this.first[node] = this.size;
    this.count[node] = Math.max(0, room);
    for (let i = 0; i < room; i++) {
      const c = this.size++;
      this.move[c] = cells[i];
      this.prior[c] = priors[i];
      this.priorVisits[c] = weights[i];
    }
  }
}

/** Distance-2 neighbourhood test (Chebyshev ≤ 2) between two cells. */
function near(a: number, b: number, size: number): boolean {
  return (
    Math.abs((a % size) - (b % size)) <= 2 && Math.abs(((a / size) | 0) - ((b / size) | 0)) <= 2
  );
}

function lineOfCell(cell: number, size: number): number {
  const x = cell % size;
  const y = (cell / size) | 0;
  return Math.min(x, y, size - 1 - x, size - 1 - y);
}

/** The cheap in-tree prior of a move (§4.2) on the policy board. */
function treePrior(board: PolicyBoard, cell: number, empties: number): number {
  const shape = board.shapeOf(cell);
  let p = 0.5;
  if (shape.captures > 0) p += 0.3 + Math.min(0.1, 0.03 * shape.captures);
  if (shape.savesAtari && shape.liberties >= 3) p += 0.3;
  if (shape.captures === 0 && shape.liberties <= 1) p -= 0.25;
  if (shape.givesAtari && shape.liberties >= 2) p += 0.1;
  if (board.last >= 0 && near(cell, board.last, board.size)) p += 0.1;
  if (empties * 3 > board.count * 2) {
    const line = lineOfCell(cell, board.size);
    if (line === 0) p -= 0.2;
    else if (line === 1) p -= 0.08;
    else if (line <= 3) p += 0.05;
  }
  return Math.max(0.05, Math.min(0.95, p));
}

/**
 * The game is decided on the board (T5): no group of either side is in atari and every empty
 * point lies in a region bordered by one colour only (no dame, no open area).
 */
function isFinished(state: GameState, board: PolicyBoard): boolean {
  const owners = new Int8Array(board.count);
  board.areaWithOwners(state.komi, owners);
  for (let c = 0; c < board.count; c++) if (board.cells[c] === 0 && owners[c] === 0) return false;
  return weakGroups(state, 'B', 1).length === 0 && weakGroups(state, 'W', 1).length === 0;
}

/** The bot leads on the plain area count (stones + surrounded points + komi). */
function botAhead(state: GameState, board: PolicyBoard): boolean {
  const blackAhead = board.areaWithOwners(state.komi, new Int8Array(board.count));
  return state.toPlay === 'B' ? blackAhead > 0 : blackAhead < 0;
}

/** Runs the tree search for `state.toPlay` with a base seed. Pure and deterministic. */
export function level3Search(
  state: GameState,
  seed: number,
  tuning: SearchTuning = {},
): Level3Search {
  const size = state.board.size;
  const count = size * size;
  const bot = state.toPlay;
  const botStone = bot === 'B' ? 1 : 2;
  const budget = mctsBudget(size);
  const uctC = tuning.uctC ?? UCT_C;
  const raveK = tuning.raveK ?? RAVE_K;

  const base = new PolicyBoard(size);
  base.copyPolicy(PlayoutBoard.fromState(state));
  const lastMove = state.moves[state.moves.length - 1];
  base.last = lastMove?.type === 'play' ? lastMove.point.y * size + lastMove.point.x : -1;
  base.plies = 0;

  if (isFinished(state, base) && botAhead(state, base)) {
    // T5 (AC 10): every empty point already belongs to one side and the bot leads: pass.
    return { children: [], playouts: 0, tacticNodes: 0, winRate: 1, best: null };
  }
  const root = analyseRoot(state, base);
  const toChild = (m: RootMove, visits = 0, wins = 0): RootChild => ({
    point: { x: m.cell % size, y: (m.cell / size) | 0 },
    prior: m.prior,
    visits,
    wins,
    kind: m.kind,
  });
  if (root.moves.length === 0) {
    // Every point is vetoed: play the only legal move, else pass (§4.4).
    const only =
      root.onlyMove >= 0
        ? { cell: root.onlyMove, prior: 0, kind: 'random' as MoveKind, tactical: false, weight: 0 }
        : null;
    return {
      children: [],
      playouts: 0,
      tacticNodes: root.nodes,
      winRate: 0,
      best: only ? toChild(only) : null,
    };
  }

  const total = Math.max(
    1,
    (tuning.playouts ?? budget.playouts) - Math.ceil(root.nodes / TACTIC_NODES_PER_PLAYOUT),
  );
  const widenMax = WIDEN_BASE + Math.floor(Math.sqrt(total)) + 1;
  const tree = new Tree(1 + root.moves.length + total * widenMax);
  tree.expand(
    0,
    root.moves.map((m) => m.cell),
    root.moves.map((m) => m.prior),
    root.moves.map((m) => m.weight),
    root.moves.length,
  );

  const rng = createRng(deriveSeed(seed, state.moves.length));
  const board = new PolicyBoard(size);
  const path = new Int32Array(512);
  const seq = new Int16Array(4096);
  const seqColor = new Uint8Array(4096);
  const firstColor = new Uint8Array(count);
  const owners = new Int8Array(count);
  const ownership = new Float32Array(count);
  const candCells = new Int16Array(count);
  const candPriors = new Float32Array(count);
  const order = new Int16Array(count);
  let seqLen = 0;
  const record = (cell: number) => {
    if (seqLen >= seq.length) return;
    seq[seqLen] = cell;
    seqColor[seqLen] = board.toPlay === 1 ? 2 : 1;
    seqLen++;
  };

  const select = (node: number): number => {
    const n = tree.visits[node];
    const k = Math.min(tree.count[node], WIDEN_BASE + Math.floor(Math.sqrt(n)));
    const logN = Math.log(n + 1);
    const start = tree.first[node];
    let best = start;
    let bestValue = -Infinity;
    for (let c = start; c < start + k; c++) {
      const visits = tree.visits[c];
      // The prior is a few virtual visits in both the plain and the AMAF value.
      const pv = tree.priorVisits[c];
      const virtual = pv * tree.prior[c];
      const q = (tree.wins[c] + virtual) / (visits + pv);
      const amaf = (tree.raveWins[c] + virtual) / (tree.raveVisits[c] + pv);
      const beta = Math.sqrt(raveK / (3 * visits + raveK));
      let value = (1 - beta) * q + beta * amaf;
      value += uctC * Math.sqrt(logN / (visits + 1));
      if (value > bestValue) {
        bestValue = value;
        best = c;
      }
    }
    return best;
  };

  const expandLeaf = (node: number) => {
    let n = 0;
    let empties = 0;
    for (let c = 0; c < count; c++) if (board.cells[c] === 0) empties++;
    for (let c = 0; c < count; c++) {
      if (board.cells[c] !== 0 || board.isOwnEye(c, board.toPlay) || !board.isLegal(c)) continue;
      if (board.isBadSelfAtari(c)) continue;
      candCells[n] = c;
      candPriors[n] = treePrior(board, c, empties);
      order[n] = n;
      n++;
    }
    const idx = Array.from(order.subarray(0, n)).sort(
      (a, b) => candPriors[b] - candPriors[a] || a - b,
    );
    const keep = Math.min(n, widenMax);
    tree.expand(
      node,
      idx.slice(0, keep).map((i) => candCells[i]),
      idx.slice(0, keep).map((i) => candPriors[i]),
      idx.slice(0, keep).map(() => PRIOR_VISITS),
      keep,
    );
  };

  let wonByBot = 0;
  let done = 0;
  for (; done < total; done++) {
    board.copyPolicy(base);
    seqLen = 0;
    let depth = 0;
    let node = 0;
    path[0] = 0;
    while (depth < path.length - 2) {
      if (tree.first[node] < 0) {
        if (node === 0 || tree.visits[node] + 1 < EXPAND_AT || board.passes >= 2) break;
        expandLeaf(node);
      }
      if (tree.count[node] === 0) break;
      const child = select(node);
      board.move(tree.move[child]);
      record(tree.move[child]);
      node = child;
      path[++depth] = node;
    }
    board.policyPlayout(rng, budget.maxPlies, record);
    const blackAhead = board.areaWithOwners(state.komi, owners);
    const winner = blackAhead > 0 ? 1 : 2;
    if (winner === botStone) wonByBot++;
    const blackReward =
      (1 - MARGIN_WEIGHT) * (winner === 1 ? 1 : 0) +
      MARGIN_WEIGHT * (0.5 + 0.5 * Math.tanh(blackAhead / MARGIN_SCALE));
    const rewardOf = (stone: number) => (stone === 1 ? blackReward : 1 - blackReward);
    const sign = botStone === 1 ? 1 : -1;
    for (let c = 0; c < count; c++) ownership[c] += sign * owners[c];

    // Back-up: node at depth i was reached by a move of the bot when i is odd.
    for (let i = 0; i <= depth; i++) {
      const id = path[i];
      tree.visits[id]++;
      if (i > 0) {
        const mover = i % 2 === 1 ? botStone : 3 - botStone;
        tree.wins[id] += rewardOf(mover);
      }
    }
    // RAVE / AMAF: children of the node at depth i see the moves from seq[i] on.
    firstColor.fill(0);
    const top = Math.min(depth, seqLen - 1);
    for (let j = seqLen - 1; j >= 0; j--) {
      firstColor[seq[j]] = seqColor[j];
      if (j > top) continue;
      const id = path[j];
      const toMove = j % 2 === 0 ? botStone : 3 - botStone;
      const win = rewardOf(toMove);
      const start = tree.first[id];
      for (let c = start, end = start + tree.count[id]; c < end; c++) {
        if (firstColor[tree.move[c]] === toMove) {
          tree.raveVisits[c]++;
          tree.raveWins[c] += win;
        }
      }
    }

    // Early stop (counts only): the leader can no longer be caught.
    const remaining = total - done - 1;
    let v1 = 0;
    let v2 = 0;
    for (let c = 1, end = 1 + tree.count[0]; c < end; c++) {
      const v = tree.visits[c];
      if (v > v1) {
        v2 = v1;
        v1 = v;
      } else if (v > v2) v2 = v;
    }
    if (v1 - v2 > remaining) {
      done++;
      break;
    }
  }

  const children = root.moves.map((m, i) => toChild(m, tree.visits[1 + i], tree.wins[1 + i]));
  const winRate = done > 0 ? wonByBot / done : 0;
  const owned = (cell: number) => ownership[cell] / done;
  const settled = (cell: number): boolean => {
    const own = owned(cell);
    if (Math.abs(own) < SETTLED_OWNERSHIP) return false;
    const x = cell % size;
    const y = (cell / size) | 0;
    for (const [nx, ny] of [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ]) {
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const o = owned(ny * size + nx);
      if (Math.abs(o) < SETTLED_OWNERSHIP || Math.sign(o) !== Math.sign(own)) return false;
    }
    return true;
  };

  // Most visits first (ties: better prior, then the root order).
  const ranked = root.moves
    .map((m, i) => ({ m, i, visits: tree.visits[1 + i] }))
    .sort((a, b) => b.visits - a.visits || b.m.prior - a.m.prior || a.i - b.i);
  const useful = ranked.filter((r) => r.m.tactical || !settled(r.m.cell));
  let best: RootChild | null;
  if (useful.length > 0) {
    const relaxed = winRate >= (tuning.pickAhead ?? PICK_AHEAD);
    best = relaxed
      ? children[pick(useful, tuning, seed, state.moves.length)]
      : children[useful[0].i];
  } else if (winRate >= 0.5) best = null;
  else best = children[ranked[0].i];

  return { children, playouts: done, tacticNodes: root.nodes, winRate, best };
}

/**
 * The final pick among useful root moves, most visited first (PO 2026-11-27): the leader, unless
 * other moves are close in visits; then a seeded draw weighted by visits^(1/T). When a capture or
 * save is among the close moves, the most-visited one of those is played.
 */
function pick(
  ranked: readonly { m: RootMove; i: number; visits: number }[],
  tuning: SearchTuning,
  seed: number,
  ply: number,
): number {
  const temperature = tuning.pickTemperature ?? PICK_TEMPERATURE;
  const close = tuning.pickClose ?? PICK_CLOSE;
  const top = ranked[0];
  if (temperature <= 0 || top.m.tactical || top.visits === 0) return top.i;
  const pool = ranked.filter((r) => r.visits >= close * top.visits);
  const tactical = pool.find((r) => r.m.tactical);
  if (tactical) return tactical.i;
  if (pool.length === 1) return top.i;
  const weights = pool.map((r) => Math.pow(r.visits / top.visits, 1 / temperature));
  let draw = createRng(deriveSeed(seed, ply ^ 0x7e3a))() * weights.reduce((n, w) => n + w, 0);
  for (let k = 0; k < pool.length; k++) {
    draw -= weights[k];
    if (draw < 0) return pool[k].i;
  }
  return pool[pool.length - 1].i;
}
