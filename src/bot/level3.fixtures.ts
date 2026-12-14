// Spec M6c §5.2: the tactical positions T1–T6 (9×9; bot = side to move).
import type { GameState } from '@/engine';

import { position } from './__fixtures__/board';

const withKomi = (state: GameState, komi: number): GameState => ({ ...state, komi });

/** T1 — White e5 has one liberty (e4); extending gives the group 3 liberties. */
export const T1 = withKomi(
  position(
    `
    9 . . . . . . . . .
    8 . . . . . . . . .
    7 . . . . . . . . .
    6 . . . X X . . . .
    5 . . . X O X . . .
    4 . . . . . . . . .
    3 . . . . . . . . .
    2 . . . . . . . . .
    1 . . . . . . . . .
      a b c d e f g h j
    `,
    'W',
  ),
  5.5,
);

/** T2 — Black d5+e5 has one liberty (e4); every White stone has ≥ 3 liberties. */
export const T2 = withKomi(
  position(
    `
    9 . . . . . . . . .
    8 . . . . . . . . .
    7 . . . . . . . . .
    6 . . . O O . . . .
    5 . . O X X O . . .
    4 . . . O . . . . .
    3 . . . . . . . . .
    2 . . . . . . . . .
    1 . . . . . . . . .
      a b c d e f g h j
    `,
    'W',
  ),
  5.5,
);

/** T3 — White a2 would be a stone with the single liberty a1. */
export const T3 = withKomi(
  position(
    `
    9 . . . . . . . . .
    8 . . . . . . . . .
    7 . . . . . . . . .
    6 . . . . . . . . .
    5 . . . . . . . . .
    4 . . . . . . . . .
    3 X . . . . . . . .
    2 . X . . . . . . .
    1 . . . . . . . . .
      a b c d e f g h j
    `,
    'W',
  ),
  5.5,
);

/** T4 — Black to move; White c3 (liberties b3, c2) is caught in a ladder by c2. */
export const T4 = withKomi(
  position(
    `
    9 . . . . . . . . .
    8 . . . . . . . . .
    7 . . . . . . . . .
    6 . . . . . . . . .
    5 . . . . . . . . .
    4 . X X . . . . . .
    3 . . O X . . . . .
    2 . . . . . . . . .
    1 . . . . . . . . .
      a b c d e f g h j
    `,
    'B',
  ),
  5.5,
);

/** T4b — T4 after Black c2: White c3 is in atari (b3) and the ladder is lost. */
export const T4B = withKomi(
  position(
    `
    9 . . . . . . . . .
    8 . . . . . . . . .
    7 . . . . . . . . .
    6 . . . . . . . . .
    5 . . . . . . . . .
    4 . X X . . . . . .
    3 . . O X . . . . .
    2 . . X . . . . . .
    1 . . . . . . . . .
      a b c d e f g h j
    `,
    'W',
  ),
  5.5,
);

/** T5 — settled: Black area 54 vs White 27 + 5.5. */
export const T5 = withKomi(
  position(
    `
    9 . . . . . . . . .
    8 . . . . . . . . .
    7 O O O O O O O O O
    6 X X X X X X X X X
    5 . . . . . . . . .
    4 . . . . . . . . .
    3 . . . . . . . . .
    2 . . . . . . . . .
    1 . . . . . . . . .
      a b c d e f g h j
    `,
    'B',
  ),
  5.5,
);

/** T6 — e1–e4 are dame between two walls; rows 6–9 are open. */
export const T6 = withKomi(
  position(
    `
    9 . . . . . . . . .
    8 . . . . . . . . .
    7 . . . . . . . . .
    6 . . . . . . . . .
    5 . . . X . O . . .
    4 . . . X . O . . .
    3 . . . X . O . . .
    2 . . . X . O . . .
    1 . . . X . O . . .
      a b c d e f g h j
    `,
    'B',
  ),
  5.5,
);
