// Spec docs/specs/M6b-13x13-coaching.md (unit part): the counts of the other groups in atari
// (AC 11, 12), the pass hint while a learner group is in atari (AC 13, 14), the group order on
// 13×13 (AC 19), the hint allowance (AC 21) and the note card height (AC 6–8).
import { hintFor } from '@/coach';
import { parseBoard, toVertex, type GameState } from '@/engine';

import { atariLine, dangerOf, type DangerGroup } from './danger';
import { gameReducer, startSession, type GameSession } from './session';
import { GAME9_FIXED_HEIGHT, noteCardHeight } from './ui/GameScreen';

jest.mock('@/coach', () => {
  const actual = jest.requireActual<typeof import('@/coach')>('@/coach');
  return { ...actual, hintFor: jest.fn(actual.hintFor) };
});
const mockHint = jest.mocked(hintFor);

const P = `
  . . . . . . . . . . . . .
  . . . . . . . . . . . . .
  . . . . . . . . . X . . .
  . . . . . . . . X O X . .
  . . . . . . . . . . . . .
  . . . . . . . . . . . . .
  . . . . . . . . . . . . .
  . . . . . . . . . . . . .
  . . . . . . . . . . . . .
  . . O X O . . . . . . . .
  . . . O . . . . . . . . .
  . . . . . . . . . . . O .
  . . . . . . . . . . O X .
`;
/** P1: only White K10 is in atari (no learner group). */
const P1 = P.replace('O X O', '. . .')
  .replace('. . . O .', '. . . . .')
  .replace('O X .\n', '. . .\n');

function sessionAt(ascii: string, level: 1 | 2 | 3 = 2, atariHints = true): GameSession {
  const s = startSession(level, 1, 0, atariHints, 13);
  const game: GameState = { ...s.game, board: parseBoard(ascii).board };
  return { ...s, game };
}

const group = (color: 'B' | 'W', x: number, n = 1): DangerGroup => ({
  color,
  stones: Array.from({ length: n }, (_, i) => ({ x: x + i, y: 4 })),
  liberty: { x, y: 3 },
});

describe('AC 11, 12: the suffix counts the other groups by owner', () => {
  const more = (...groups: DangerGroup[]) => atariLine(groups, 'B', 13)?.more;

  it('no other group: no suffix', () => expect(more(group('B', 0))).toBeNull());

  it('only learner groups, counted as groups and not stones', () =>
    expect(more(group('B', 0), group('B', 3, 3), group('B', 8))).toEqual({
      key: 'game9.atari.more.you',
      params: { you: 2 },
    }));

  it("only White groups, after either owner's first group", () => {
    const expected = { key: 'game9.atari.more.bot', params: { bot: 1 } };
    expect(more(group('B', 0), group('W', 3, 2))).toEqual(expected);
    expect(more(group('W', 0), group('W', 3, 2))).toEqual(expected);
  });

  it('P: D4 → D5 first, then one of each', () => {
    const { game } = sessionAt(P);
    expect(atariLine(dangerOf(game, 'B'), 'B', 13)).toEqual({
      note: { key: 'game9.atari.you.one', params: { where: 'D4', lib: 'D5' } },
      more: { key: 'game9.atari.more.both', params: { you: 1, bot: 1 } },
    });
  });
});

it('AC 19: P has the groups D4, M1, K10 in this order', () => {
  const groups = dangerOf(sessionAt(P).game, 'B').map(
    (g) => `${toVertex(g.stones[0], 13)}@${toVertex(g.liberty, 13)}`,
  );
  expect(groups).toEqual(['d4@d5', 'm1@n1', 'k10@k9']);
});

describe('AC 13, 14: a pass hint', () => {
  beforeEach(() => mockHint.mockReturnValueOnce({ point: null, category: 'pass' }));

  it.each([true, false])('own group in atari (danger hints %s): passAtari, free', (atariHints) => {
    const s = gameReducer(sessionAt(P, 3, atariHints), { type: 'hint' });
    expect(s.coach.hint).toEqual({ point: null, note: { key: 'coach.hint.passAtari' } });
    expect(s.coach.hintsLeft).toBe(3);
    expect(s.coach.hintsUsed).toBe(0);
  });

  it('only a White group in atari: pass, as before', () => {
    const s = gameReducer(sessionAt(P1, 3), { type: 'hint' });
    expect(dangerOf(s.game, 'B').map((g) => g.color)).toEqual(['W']);
    expect(s.coach.hint).toEqual({ point: null, note: { key: 'coach.hint.pass' } });
    expect(s.coach.hintsLeft).toBe(3);
  });
});

it.each([
  [1, null],
  [2, null],
  [3, 2],
] as const)('AC 21: level %i has %s hints left after a pointed hint', (level, left) => {
  mockHint.mockReturnValueOnce({ point: { x: 9, y: 4 }, category: 'capture', count: 1 });
  const s = gameReducer(sessionAt(P1, level), { type: 'hint' });
  expect(s.coach.hint?.note).toEqual({ key: 'coach.hint.capture', params: { count: 1 } });
  expect(s.coach.hintsLeft).toBe(left);
});

describe('AC 6–8, 10: note card height', () => {
  it.each([
    ['360×740', 740, 328, 128],
    ['360×640', 640, 296, 96],
    ['360×740, insets 24 + 24', 692, 328, 116],
    ['a very small window', 300, 0, 96],
  ])('%s', (_name, height, board, card) => {
    expect(noteCardHeight(height, board)).toBe(card);
  });

  it('the screen fits 360×740: the 96 px card is inside the fixed height', () => {
    expect(328 + GAME9_FIXED_HEIGHT + (128 - 96)).toBeLessThanOrEqual(740);
  });
});
