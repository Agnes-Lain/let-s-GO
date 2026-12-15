// Spec docs/specs/M6b-13x13-bot-tuning.md §4.3 (AC 5, 11): the 13×13 knobs live in their own
// `_13` constants and are selected by board size; the 9×9 values stay as they were.
import {
  OPENING_MOVES,
  OPENING_MOVES_13,
  SETTLED_REGION_MAX,
  SETTLED_REGION_MAX_13,
  openingMoves,
  settledOwners,
  settledRegionMax,
} from './index';
import { position } from './__fixtures__/board';

describe('AC 5: the 9×9 values are unchanged', () => {
  it('opening 30 moves, settled region ≤ 12', () => {
    expect(OPENING_MOVES).toBe(30);
    expect(SETTLED_REGION_MAX).toBe(12);
    expect(openingMoves(9)).toBe(30);
    expect(settledRegionMax(9)).toBe(12);
  });
});

describe('AC 11: the tuned 13×13 values, selected by size', () => {
  it('opening 50 moves, settled region ≤ 25', () => {
    expect(OPENING_MOVES_13).toBe(50);
    expect(SETTLED_REGION_MAX_13).toBe(25);
    expect(openingMoves(13)).toBe(OPENING_MOVES_13);
    expect(settledRegionMax(13)).toBe(SETTLED_REGION_MAX_13);
  });
});

describe('settledOwners by size', () => {
  // A 16-point empty corner (a10–d13) bordered by Black only.
  const BOARD = position(
    `
    13 . . . . X . . . . . . . .
    12 . . . . X . . . . . . . .
    11 . . . . X . . . . . . . .
    10 . . . . X . . . . . . . .
     9 X X X X X . . . . . . . .
     8 . . . . . . . . . . . . .
     7 . . . . . . . . . . . . .
     6 . . . . . . . . . . . . .
     5 . . . . . . . . . . . . .
     4 . . . . . . . . . . . . .
     3 . . . . . . . . . . . . .
     2 . . . . . . . . . . . . .
     1 . . . . . . . . . . . . .
    `,
    'W',
  );
  const corner = 12 * 13; // a13

  it('a 16-point corner is settled on 13×13 by default, not with the 9×9 limit', () => {
    expect(settledOwners(BOARD.board)[corner]).toBe('B');
    expect(settledOwners(BOARD.board, SETTLED_REGION_MAX)[corner]).toBeNull();
  });
});
