// Spec docs/specs/M6c-challenge-bot-mcts.md §5.2 AC 7 and AC 12: the Challenge in positions taken
// from seeded games (level 1 "Sensible" vs level 2, both sizes; cheap to generate in Jest).
import {
  createGame,
  groupAt,
  legalMoves,
  pass,
  play,
  type Board,
  type Color,
  type GameState,
  type Point,
} from '@/engine';

import { botRng, chooseMove, scoreMoves, type BotLevel } from './index';

function selfPlay(size: 9 | 13, seed: number, plies: number): GameState[] {
  let state = createGame(size, { komi: size === 9 ? 5.5 : 6.5 });
  const states = [state];
  while (!state.isOver && state.moves.length < plies) {
    const level: BotLevel = state.toPlay === 'B' ? 1 : 2;
    const { move } = chooseMove(state, {
      level,
      rng: botRng(seed * 2 + (state.toPlay === 'B' ? 0 : 1), state.moves.length),
      boardN: true,
      slip: level === 2 ? 0.7 : 0,
    });
    const result = move.type === 'pass' ? pass(state) : play(state, move.point);
    if (!result.ok) throw new Error(`illegal: ${result.reason}`);
    state = result.state;
    states.push(state);
  }
  return states;
}

const challenge = (state: GameState, seed: number) =>
  chooseMove(state, { level: 3, rng: botRng(seed, state.moves.length), boardN: true }).move;

describe('AC 7: no self-atari of an own group of ≥ 2 stones', () => {
  it.each([9, 13] as const)('%i×%i: 40 positions (plies 8–80, seeds 1–40)', (size) => {
    for (let seed = 1; seed <= 40; seed++) {
      const ply = 8 + ((seed * 17) % 73);
      const states = selfPlay(size, seed, ply);
      const state = states[states.length - 1];
      if (state.isOver) continue;
      const move = challenge(state, seed);
      if (move.type !== 'play') continue;
      const result = play(state, move.point);
      if (!result.ok) throw new Error('illegal Challenge move');
      const { facts } = result;
      const nonPass = legalMoves(state).length;
      const bad =
        facts.captured.length === 0 &&
        facts.playedGroup.stones.length >= 2 &&
        facts.playedGroup.liberties.length === 1;
      expect({ seed, ply, bad: bad && nonPass > 1 }).toEqual({ seed, ply, bad: false });
    }
  });
});

/**
 * Dame: empty regions of at most 3 points bordered by both colours, where each colour touches the
 * region with one group only (so the point neither connects nor cuts) and every bordering group
 * has ≥ 3 liberties (nothing tactical).
 */
function damePoints(board: Board): Set<number> {
  const { size, cells } = board;
  const seen = new Uint8Array(cells.length);
  const dame = new Set<number>();
  for (let start = 0; start < cells.length; start++) {
    if (cells[start] !== null || seen[start]) continue;
    const region = [start];
    seen[start] = 1;
    const borders = new Set<Color>();
    const stones: Point[] = [];
    for (let i = 0; i < region.length; i++) {
      const c = region[i];
      const x = c % size;
      for (const n of [x > 0 ? c - 1 : -1, x < size - 1 ? c + 1 : -1, c - size, c + size]) {
        if (n < 0 || n >= cells.length) continue;
        const stone = cells[n];
        if (stone !== null) {
          borders.add(stone);
          stones.push({ x: n % size, y: Math.floor(n / size) });
        } else if (!seen[n]) {
          seen[n] = 1;
          region.push(n);
        }
      }
    }
    const groups = stones.map((p) => groupAt(board, p));
    const calm = groups.every((g) => (g?.liberties.length ?? 0) >= 3);
    const ids = (color: Color) =>
      new Set(
        groups
          .filter((g) => g?.color === color)
          .map((g) => Math.min(...(g?.stones ?? []).map((p) => p.y * size + p.x))),
      ).size;
    const single = ids('B') === 1 && ids('W') === 1;
    if (borders.size === 2 && region.length <= 3 && calm && single) {
      region.forEach((c) => dame.add(c));
    }
  }
  return dame;
}

describe('AC 12: no dame while a capture or save is available', () => {
  it('9×9: 20 mid-game positions (plies 20–60) with a dame and an urgent move', () => {
    const positions: GameState[] = [];
    for (let seed = 1; positions.length < 20 && seed <= 400; seed++) {
      const states = selfPlay(9, seed, 60).slice(20);
      const found = states.find(
        (s) =>
          !s.isOver &&
          damePoints(s.board).size > 0 &&
          scoreMoves(s).some((m) => m.kind === 'capture' || m.kind === 'save'),
      );
      if (found) positions.push(found);
    }
    expect(positions.length).toBe(20);
    positions.forEach((state, i) => {
      const move = challenge(state, i + 1);
      const size = state.board.size;
      const dame = damePoints(state.board);
      const at = move.type === 'play' ? move.point.y * size + move.point.x : -1;
      expect({ i, dame: dame.has(at) }).toEqual({ i, dame: false });
    });
  });
});
