// Spec docs/specs/M6c-challenge-bot-mcts.md §5.2 (AC 4–14): the tactical positions of the
// tree-search Challenge (level 3). Bot = side to move; seeds 1–20 must all agree.
import { checkMove, createGame, groupAt, pass, play, type GameState } from '@/engine';

import { chooseMove, createRng, isOwnEye, type BotLevel } from './index';
import {
  MCTS_MAX_PLIES_13,
  MCTS_MAX_PLIES_9,
  MCTS_PLAYOUTS_13,
  MCTS_PLAYOUTS_9,
  TACTIC_NODES,
  level3Search,
  mctsBudget,
} from './level3';
import { playAt, position, vertexOf } from './__fixtures__/board';
import { T1, T2, T3, T4, T4B, T5, T6 } from './level3.fixtures';

const seeds = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

function choose(state: GameState, seed: number) {
  const choice = chooseMove(state, { level: 3, rng: createRng(seed), boardN: true });
  return { ...choice, at: vertexOf(choice.move, state.board.size) };
}

describe('the diagrams are what the spec says (§8 risk 8)', () => {
  const libs = (state: GameState, at: string) => groupAt(state.board, at)?.liberties.length;
  it('T1: e5 has one liberty; e4 gives three', () => {
    expect(libs(T1, 'e5')).toBe(1);
    const after = play(T1, 'e4');
    expect(after.ok && libs(after.state, 'e5')).toBe(3);
  });
  it('T2: d5+e5 has one liberty; White stones have ≥ 3', () => {
    expect(libs(T2, 'd5')).toBe(1);
    for (const at of ['d6', 'c5', 'f5', 'd4']) expect(libs(T2, at)).toBeGreaterThanOrEqual(3);
  });
  it('T4: c3 has liberties b3 and c2', () => {
    expect(libs(T4, 'c3')).toBe(2);
    expect(libs(T4B, 'c3')).toBe(1);
  });
});

describe('§5.2 tactical positions, seeds 1–20', () => {
  it('AC 4 — T1: saves the group at e4', () => {
    for (const seed of seeds(20)) expect(choose(T1, seed).at).toBe('e4');
  });

  it('AC 5 — T2: captures two stones at e4', () => {
    for (const seed of seeds(20)) expect(choose(T2, seed).at).toBe('e4');
  });

  it('AC 6 — T3: never plays the self-atari a2', () => {
    for (const seed of seeds(20)) expect(choose(T3, seed).at).not.toBe('a2');
  });

  it('AC 8 — T4: reads the ladder and plays c2', () => {
    for (const seed of seeds(20)) expect(choose(T4, seed).at).toBe('c2');
  });

  it('AC 9 — T4b: does not extend into the lost ladder at b3', () => {
    for (const seed of seeds(20)) {
      const { at } = choose(T4B, seed);
      expect(at).not.toBe('b3');
      expect(at).not.toBe('pass');
    }
  });

  it('AC 10 — T5: passes in a settled position when ahead', () => {
    for (const seed of seeds(20)) expect(choose(T5, seed).at).toBe('pass');
  });

  it('AC 11 — T6: plays in the open area (rows 5–9), not on the dame e1–e4', () => {
    for (const seed of seeds(20)) {
      const { at } = choose(T6, seed);
      expect(['e1', 'e2', 'e3', 'e4']).not.toContain(at);
      expect(Number(at.slice(1))).toBeGreaterThanOrEqual(5);
    }
  });
});

/** A level-2 self-play (both sides), the source of the "general" positions. */
function selfPlay(seed: number, plies: number): GameState[] {
  let state = createGame(9, { komi: 5.5 });
  const states = [state];
  while (!state.isOver && state.moves.length < plies) {
    const { move } = chooseMove(state, {
      level: 2 as BotLevel,
      rng: createRng(seed * 31 + state.moves.length),
      boardN: true,
      slip: 0.7,
    });
    const result = move.type === 'pass' ? pass(state) : play(state, move.point);
    if (!result.ok) throw new Error(`illegal: ${result.reason}`);
    state = result.state;
    states.push(state);
  }
  return states;
}

describe('§5.2 general (AC 13, 14, 17)', () => {
  const states = selfPlay(4, 60).filter((_, i) => i % 12 === 5);

  it('AC 13: a legal move or a pass, never an own one-point eye', () => {
    expect(states.length).toBeGreaterThanOrEqual(4);
    for (const state of states) {
      const { move } = choose(state, 3);
      expect(move.color).toBe(state.toPlay);
      if (move.type === 'play') {
        expect(checkMove(state, move.point)).toEqual({ legal: true });
        expect(isOwnEye(state.board, move.point, state.toPlay)).toBe(false);
      }
    }
  });

  it('AC 14: the same state and seed give the same move and the same search', () => {
    const state = states[2];
    expect(level3Search(state, 11)).toEqual(level3Search(state, 11));
    expect(choose(state, 5)).toEqual(choose(state, 5));
  });

  it('AC 17: the budget is a count of playouts and tactical nodes', () => {
    expect(mctsBudget(9)).toEqual({ playouts: MCTS_PLAYOUTS_9, maxPlies: MCTS_MAX_PLIES_9 });
    expect(mctsBudget(13)).toEqual({ playouts: MCTS_PLAYOUTS_13, maxPlies: MCTS_MAX_PLIES_13 });
    expect(TACTIC_NODES).toBeGreaterThan(0);
    const search = level3Search(states[1], 2);
    expect(search.playouts).toBeGreaterThan(0);
    expect(search.playouts).toBeLessThanOrEqual(MCTS_PLAYOUTS_9);
    expect(search.tacticNodes).toBeLessThanOrEqual(TACTIC_NODES);
  });

  it('AC 14: tuning overrides only change the budget', () => {
    const state = states[1];
    const small = level3Search(state, 2, { playouts: 50 });
    expect(small.playouts).toBeLessThanOrEqual(50);
    expect(level3Search(state, 2, { playouts: 50 })).toEqual(small);
  });
});

describe('QA edge cases (regression)', () => {
  it('never plays the ko-banned point right after a ko capture', () => {
    // Black just captured at e5 (white stone taken from f5... classic ko shape).
    const ko = position(
      `
      9 . . . . . . . . .
      8 . . . . . . . . .
      7 . . . . . . . . .
      6 . . . . X O . . .
      5 . . . X O . O . .
      4 . . . . X O . . .
      3 . . . . . . . . .
      2 . . . . . . . . .
      1 . . . . . . . . .
        a b c d e f g h j
      `,
      'B',
    );
    const captured = playAt(ko, 'f5');
    expect(checkMove(captured, 'e5')).toMatchObject({ legal: false });
    for (const state of [ko, captured]) {
      for (const seed of seeds(4)) {
        const c = chooseMove(state, { level: 3, rng: createRng(seed), boardN: true });
        if (c.move.type === 'play') expect(checkMove(state, c.move.point)).toEqual({ legal: true });
      }
    }
  });

  it('near-full board: plays a legal move or passes, no throw', () => {
    let state = createGame(9, { komi: 5.5 });
    // fill a checkerboard-ish pattern with chosen random legal moves until few points remain
    const rng = createRng(77);
    while (!state.isOver && state.moves.length < 160) {
      const empties = state.board.size * state.board.size;
      void empties;
      const c = chooseMove(state, { level: 2, rng, boardN: true });
      const r = c.move.type === 'pass' ? pass(state) : play(state, c.move.point);
      if (!r.ok) throw new Error(r.reason);
      state = r.state;
      if (state.moves.length > 70) break;
    }
    if (state.isOver) return;
    const c = chooseMove(state, { level: 3, rng: createRng(3), boardN: true });
    expect(c.move.color).toBe(state.toPlay);
    if (c.move.type === 'play') expect(checkMove(state, c.move.point)).toEqual({ legal: true });
  });

  it('handicap-style start (Black stones preset, White to move) gives a legal move', () => {
    const state = position(
      `
      9 . . . . . . . . .
      8 . . . . . . . . .
      7 . . X . . . X . .
      6 . . . . . . . . .
      5 . . . . X . . . .
      4 . . . . . . . . .
      3 . . X . . . X . .
      2 . . . . . . . . .
      1 . . . . . . . . .
        a b c d e f g h j
      `,
      'W',
    );
    for (const seed of seeds(3)) {
      const c = choose({ ...state, komi: 0.5 }, seed);
      expect(c.move.type).toBe('play');
      expect(checkMove(state, c.at)).toEqual({ legal: true });
    }
  });
});
