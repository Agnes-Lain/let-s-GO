// Shared parts of the Challenge (level 3) tuning reports, spec docs/specs/M6c-challenge-bot-mcts.md
// §5.1, §5.4 (AC 1, 3, 19): the tree-search knobs, the legacy (flat) bot, the group-loss metric and
// the per-move statistics. Imported by scripts/bot9-tuning.tune9.ts and bot13-tuning.tune13.ts.
//
//   TUNE_SIMS=500 TUNE_UCT_C=0.1 TUNE_RAVE_K=500   tree-search budget and constants
//   TUNE_PICK_T=2 TUNE_PICK_CLOSE=0.3 TUNE_PICK_AHEAD=0.7   relaxed final pick when ahead (PO 2026-11-27)
//   TUNE_LEGACY=1                                  "L3" is the old flat Monte-Carlo bot
//   TUNE_TEMP / TUNE_PLAYOUTS                      knobs of the old flat bot only ("L3old")
import { groupAt, play, type Color, type GameState, type Group, type Point } from '@/engine';
import { forcedCapture, type BotOptions, type Level3Search, type SearchTuning } from '@/bot';

const num = (name: string): number | undefined =>
  process.env[name] !== undefined ? Number(process.env[name]) : undefined;

/** Tree-search overrides from the environment (undefined = the shipped constants). */
export const SEARCH: SearchTuning = {
  playouts: num('TUNE_SIMS'),
  uctC: num('TUNE_UCT_C'),
  raveK: num('TUNE_RAVE_K'),
  pickTemperature: num('TUNE_PICK_T'),
  pickClose: num('TUNE_PICK_CLOSE'),
  pickAhead: num('TUNE_PICK_AHEAD'),
};
export const LEGACY = process.env.TUNE_LEGACY === '1';

export function describeSearch(): string {
  const set = Object.entries(SEARCH).filter(([, v]) => v !== undefined);
  const knobs = set.length ? set.map(([k, v]) => `${k} ${v}`).join(', ') : 'default constants';
  return LEGACY ? 'L3 = legacy flat bot' : `L3 tree search (${knobs})`;
}

/** Playouts per tree-search move (statistics of the report). */
export const searchPlayouts: number[] = [];

/** The level-3 options of a player: the tree search, or the flat bot for "L3old" / TUNE_LEGACY. */
export function level3Options(
  legacy: boolean,
  flat: { playoutsPerCandidate?: number; temperature?: number },
): Partial<BotOptions> {
  if (legacy || LEGACY) return { legacy: true, ...flat };
  return {
    search: SEARCH,
    onSearch: (search: Level3Search) => {
      if (search.playouts > 0) searchPlayouts.push(search.playouts);
    },
  };
}

const other = (c: Color): Color => (c === 'B' ? 'W' : 'B');

function groupsInAtari(state: GameState, color: Color, minStones: number): Group[] {
  const { size, cells } = state.board;
  const seen = new Uint8Array(cells.length);
  const out: Group[] = [];
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== color || seen[i]) continue;
    const group = groupAt(state.board, { x: i % size, y: Math.floor(i / size) });
    if (!group) continue;
    for (const s of group.stones) seen[s.y * size + s.x] = 1;
    if (group.liberties.length === 1 && group.stones.length >= minStones) out.push(group);
  }
  return out;
}

/**
 * The tactical layer's "proven lost" (§4.4): extending at the last liberty is illegal, leaves at
 * most one liberty, or the opponent then captures the group by force (ladder).
 */
function provenLost(state: GameState, group: Group): boolean {
  const liberty = group.liberties[0];
  const result = play({ ...state, toPlay: group.color }, liberty);
  if (!result.ok) return true;
  if (result.facts.captured.length > 0) return false;
  const libs = result.facts.playedGroup.liberties.length;
  if (libs <= 1) return true;
  if (libs > 2) return false;
  return forcedCapture(result.state, {
    attacker: other(group.color),
    target: liberty,
    maxMoves: 8,
    maxNodes: 600,
  }).forced;
}

/**
 * AC 3 group-loss metric: the Challenge moves elsewhere while an own group of ≥ 2 stones is in
 * atari (and not proven lost), and the opponent's next move captures that group.
 */
export class GroupLoss {
  losses = 0;
  games = 0;
  private pending: Point[] = [];

  /** Call before the Challenge's move with the position and after it with the move. */
  challengeMove(before: GameState, after: GameState): void {
    const bot = before.toPlay;
    this.pending = [];
    for (const group of groupsInAtari(before, bot, 2)) {
      const stone = group.stones[0];
      const still = groupAt(after.board, stone);
      if (!still || still.liberties.length !== 1) continue; // saved (or captured already)
      if (provenLost(before, group)) continue;
      this.pending.push(stone);
    }
  }

  /** Call after the opponent's reply. */
  opponentMove(after: GameState): void {
    for (const stone of this.pending) {
      if (after.board.cells[stone.y * after.board.size + stone.x] === null) this.losses++;
    }
    this.pending = [];
  }

  endGame(): void {
    this.pending = [];
    this.games++;
  }

  perGame(): string {
    return this.games === 0 ? '–' : (this.losses / this.games).toFixed(3);
  }
}
