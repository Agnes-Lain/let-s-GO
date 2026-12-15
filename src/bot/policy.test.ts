// Spec docs/specs/M6c-challenge-bot-mcts.md §4.3: the level-3 playout policy on the mutable board.
import { checkMove, createGame, parseVertex, play, type GameState } from '@/engine';

import { isOwnEye } from './eyes';
import { T1, T2 } from './level3.fixtures';
import { PlayoutBoard } from './playout';
import { PolicyBoard } from './policy';
import { createRng } from './rng';
import { position } from './__fixtures__/board';

function boardOf(state: GameState, last?: string): PolicyBoard {
  const board = new PolicyBoard(state.board.size);
  board.copyPolicy(PlayoutBoard.fromState(state));
  if (last) board.last = cellAt(last);
  return board;
}

/** The 9×9 cell index of a vertex. */
function cellAt(at: string): number {
  const p = parseVertex(at, 9);
  return p.y * 9 + p.x;
}

describe('policy steps (a)–(c)', () => {
  it('(a) answers the atari of the last move by extending (T1: e4 ≥ 85 %)', () => {
    const board = boardOf(T1, 'f5');
    const e4 = cellAt('e4');
    let hits = 0;
    for (let i = 0; i < 200; i++) if (board.policyMove(createRng(i + 1)) === e4) hits++;
    expect(hits).toBeGreaterThanOrEqual(170);
  });

  it('(b) takes a capture (T2: e4 ≥ 80 %)', () => {
    const board = boardOf(T2);
    const e4 = cellAt('e4');
    let hits = 0;
    for (let i = 0; i < 200; i++) if (board.policyMove(createRng(i + 1)) === e4) hits++;
    expect(hits).toBeGreaterThanOrEqual(160);
  });

  it('(c) extends an own group in atari even when the last move is elsewhere', () => {
    const board = boardOf(T1);
    const e4 = cellAt('e4');
    let hits = 0;
    for (let i = 0; i < 200; i++) if (board.policyMove(createRng(i + 1)) === e4) hits++;
    expect(hits).toBeGreaterThanOrEqual(150);
  });
});

describe('policy step (e) and playouts', () => {
  it('a2 joining a3 with the single liberty a1 is a bad self-atari; a lone stone is not', () => {
    const state = position(
      `
      9 . . . . . . . . .
      8 . . . . . . . . .
      7 . . . . . . . . .
      6 . . . . . . . . .
      5 . . . . . . . . .
      4 O O . . . . . . .
      3 X O . . . . . . .
      2 . O . . . . . . .
      1 . O . . . . . . .
      `,
      'B',
    );
    const board = boardOf(state);
    expect(board.shapeOf(cellAt('a2'))).toMatchObject({ captures: 0, liberties: 1, stones: 2 });
    expect(board.isBadSelfAtari(cellAt('a2'))).toBe(true);
    expect(board.isBadSelfAtari(cellAt('a1'))).toBe(false);
    expect(board.isBadSelfAtari(cellAt('e5'))).toBe(false);
  });

  it('every playout move is legal, never an own eye, never a bad self-atari', () => {
    const work = new PolicyBoard(9);
    const base = boardOf(createGame(9, { komi: 5.5 }));
    for (let game = 0; game < 30; game++) {
      work.copyPolicy(base);
      const rng = createRng(game + 1);
      while (work.plies < 150 && work.passes < 2) {
        const cell = work.policyMove(rng);
        if (cell < 0) {
          work.passMove();
          continue;
        }
        expect(work.isLegal(cell)).toBe(true);
        expect(work.isOwnEye(cell, work.toPlay)).toBe(false);
        const shape = work.shapeOf(cell);
        const rescue = shape.savesAtari || shape.captures > 0;
        if (!rescue) expect(shape.liberties <= 1 && shape.stones >= 2).toBe(false);
        work.move(cell);
      }
    }
  });

  it('agrees with the engine on legality and own eyes for policy-chosen moves', () => {
    let state = createGame(9, { komi: 5.5 });
    const rng = createRng(7);
    for (let ply = 0; ply < 60; ply++) {
      const board = boardOf(state);
      const cell = board.policyMove(rng);
      if (cell < 0) break;
      const point = { x: cell % 9, y: Math.floor(cell / 9) };
      expect(checkMove(state, point)).toEqual({ legal: true });
      expect(isOwnEye(state.board, point, state.toPlay)).toBe(false);
      const result = play(state, point);
      if (!result.ok) throw new Error('illegal');
      state = result.state;
    }
  });
});
