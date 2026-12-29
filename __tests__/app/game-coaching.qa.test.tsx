// QA edge cases for docs/specs/M6b-13x13-coaching.md on the game screen: several groups, a shared
// liberty, the hint's life cycle (take-back, pass, new game, touch), Challenge at 0 hints,
// "Confirm each move", column J and the iOS announcement. Positions and hints are injected.
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { AccessibilityInfo, Platform } from 'react-native';

import type { Hint } from '@/coach';
import * as coach from '@/coach';
import { groupAt, parseBoard, parseVertex, toVertex } from '@/engine';
import * as session from '@/game9/session';
import { setLanguageChoice } from '@/i18n';
import { progressStore } from '@/store';

jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en' }],
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 360, height: 740, scale: 2, fontScale: 1 }),
}));
jest.mock('@/board/sound', () => ({ playStoneSound: jest.fn(() => Promise.resolve()) }));
jest.mock('@/board/useScreenReader', () => ({ useScreenReader: () => true }));
jest.mock('@/game9/session', () => {
  const actual = jest.requireActual('@/game9/session');
  return { ...actual, startSession: jest.fn(actual.startSession) };
});
jest.mock('@/coach', () => {
  const actual = jest.requireActual('@/coach');
  return { ...actual, hintFor: jest.fn(actual.hintFor) };
});

const actualStart = jest.requireActual<typeof session>('@/game9/session').startSession;
const COLUMNS = 'abcdefghjklmn';

/** An ASCII board from vertex lists, top row first. */
function board(size: 9 | 13, black: string[], white: string[]): string {
  return Array.from({ length: size }, (_, r) =>
    Array.from({ length: size }, (_, x) => {
      const v = `${COLUMNS[x]}${size - r}`;
      return black.includes(v) ? 'X' : white.includes(v) ? 'O' : '.';
    }).join(' '),
  ).join('\n');
}

/** Black c3 and e3, each with the one liberty d3. */
const SHARED_OWN = board(13, ['c3', 'e3'], ['b3', 'c4', 'c2', 'f3', 'e4', 'e2']);
/** Black c3 and White e3, each with the one liberty d3. */
const SHARED_BOTH = board(13, ['c3', 'f3', 'e4', 'e2'], ['e3', 'b3', 'c4', 'c2']);
/** P of the spec plus White a13 (liberty a12). */
const P_AND_CORNER = board(
  13,
  ['k11', 'j10', 'l10', 'd4', 'm1', 'b13'],
  ['k10', 'c4', 'e4', 'd3', 'm2', 'l1', 'a13'],
);
/** Only White k10 in atari (P1). */
const P1 = board(13, ['k11', 'j10', 'l10'], ['k10']);
/** Only Black d4 in atari (P2). */
const P2 = board(13, ['d4'], ['c4', 'e4', 'd3']);

const settle = async () => act(async () => {});
const press = async (testID: string) => {
  await act(async () => {
    await fireEvent.press(screen.getByTestId(testID));
  });
};
const wait = async () => act(async () => jest.advanceTimersByTime(session.BOT_DELAY_MS + 50));
const ids = (re: RegExp) =>
  screen.queryAllByTestId(re, { includeHiddenElements: true }).map((n) => n.props.testID as string);
const OUTLINE = /^board-hint-outline-/;
const DIAMOND = /^board-marker-diamond-/;
const card = () => screen.getByTestId('practice-feedback').props.accessibilityLabel as string;
const disabled = (testID: string) =>
  screen.getByTestId(testID).props.accessibilityState?.disabled as boolean;

async function open(
  ascii: string,
  {
    level = 2,
    size = 13,
    confirm = false,
    change = {},
  }: {
    level?: 1 | 2 | 3;
    size?: 9 | 13;
    confirm?: boolean;
    change?: Partial<session.GameSession>;
  } = {},
) {
  jest.mocked(session.startSession).mockImplementationOnce((...args) => {
    const s = actualStart(...args);
    return { ...s, game: { ...s.game, board: parseBoard(ascii).board }, ...change };
  });
  const url = `/game/play?level=${level}&size=${size}${confirm ? '&confirm=1' : ''}`;
  await renderRouter('./app', { initialUrl: url });
  await settle();
}

async function hint(vertex: string | null, rest: Omit<Hint, 'point'>) {
  jest
    .mocked(coach.hintFor)
    .mockReturnValueOnce({ point: vertex ? parseVertex(vertex, 13) : null, ...rest });
  await press('game9-hint');
}

beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockReturnValue(0.25);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  progressStore.getState().reset();
  for (const flag of ['onboardingSeen', 'passExplained'] as const)
    progressStore.getState().setFlag(flag);
  progressStore.getState().recordGame(1, 'win', 0);
  await act(() => setLanguageChoice('en'));
});
afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  await act(() => setLanguageChoice('system'));
});

it('the diagrams are what their comments say', () => {
  const liberties = (ascii: string, v: string) =>
    groupAt(parseBoard(ascii).board, parseVertex(v, 13))?.liberties.map((p) => toVertex(p, 13));
  for (const [ascii, v] of [
    [SHARED_OWN, 'c3'],
    [SHARED_OWN, 'e3'],
    [SHARED_BOTH, 'c3'],
    [SHARED_BOTH, 'e3'],
  ])
    expect(liberties(ascii, v)).toEqual(['d3']);
  expect(liberties(P_AND_CORNER, 'a13')).toEqual(['a12']);
});

describe('several groups and shared liberties', () => {
  it('two learner and two White groups: four rings, White counted as 2 groups', async () => {
    await open(P_AND_CORNER);
    expect(ids(/^board-highlight-(error|success)-/).sort()).toEqual([
      'board-highlight-error-d4',
      'board-highlight-error-m1',
      'board-highlight-success-a13',
      'board-highlight-success-k10',
    ]);
    expect(card()).toMatch(/D4.*D5.*\. Groups also in atari: you 1, White 2\.$/);
  });

  it('two learner groups sharing the hinted liberty', async () => {
    await open(SHARED_OWN);
    expect(card()).toMatch(/C3.*D3.*\. Also in atari: 1 of your groups\.$/);
    await hint('d3', { category: 'save' });
    expect(ids(OUTLINE)).toEqual(['board-hint-outline-d3']);
    expect(ids(DIAMOND).at(-1)).toBe('board-marker-diamond-d3-hint');
    expect(card()).toMatch(/ Try D3\. This saves your group in atari\.$/);
  });

  it('a learner and a White group sharing the hinted liberty', async () => {
    await open(SHARED_BOTH);
    expect(card()).toMatch(/C3.*D3.*\. Also in atari: 1 of White's groups\.$/);
    await hint('d3', { category: 'capture', count: 1 });
    expect(ids(DIAMOND)).toEqual([
      'board-marker-diamond-d3-danger',
      'board-marker-diamond-d3-chance',
      'board-marker-diamond-d3-hint',
    ]);
    expect(ids(OUTLINE)).toEqual(['board-hint-outline-d3']);
  });
});

describe('column letters on 13×13', () => {
  it('J and K, no I: coordinates, the atari line and the hint line', async () => {
    await open(P1);
    expect(ids(/^board-label-col-/).map((id) => id.slice(-1))).toEqual([...'ABCDEFGHJKLMN']);
    expect(card()).toBe("White's stone at K10 can be captured at K9.");
    await hint('j7', { category: 'territory' });
    expect(card()).toMatch(/ Try J7\. /);
  });
});

describe('the hint outline goes with the hint', () => {
  it('stays through a touch of the board (§12)', async () => {
    await open(P2);
    await hint('d5', { category: 'save' });
    await act(async () => {
      await fireEvent(screen.getByTestId('game9-board'), 'touchStart');
    });
    expect(ids(OUTLINE)).toEqual(['board-hint-outline-d5']);
  });

  it('take-back with the hint showing', async () => {
    await open(P2);
    await press('board-point-a1');
    await wait();
    await hint('h7', { category: 'territory' });
    expect(ids(OUTLINE)).toEqual(['board-hint-outline-h7']);
    await press('game9-takeback');
    expect(ids(OUTLINE)).toEqual([]);
    expect(ids(DIAMOND)).toEqual(['board-marker-diamond-d5-danger']);
  });

  it('pass, then the bot reply', async () => {
    await open(P2);
    await hint('h7', { category: 'territory' });
    await press('game9-pass');
    expect(ids(OUTLINE)).toEqual([]);
    await wait();
    expect(ids(OUTLINE)).toEqual([]);
  });

  it('resign and a new game', async () => {
    await open(P2);
    await hint('h7', { category: 'territory' });
    await press('game9-resign');
    await press('game9-resign-confirm');
    await press('game9-again');
    expect(ids(OUTLINE)).toEqual([]);
    expect(ids(DIAMOND)).toEqual([]);
    expect(card()).not.toContain('Try');
  });
});

describe('Challenge allowance', () => {
  it('the last hint keeps its outline and leaves 0', async () => {
    const coachState = { notes: [], hint: null, hintsLeft: 1, hintsUsed: 2 };
    await open(P2, { level: 3, change: { coach: coachState } });
    await hint('d5', { category: 'save' });
    expect(screen.getByText('Hint · 0')).toBeOnTheScreen();
    expect(ids(OUTLINE)).toEqual(['board-hint-outline-d5']);
  });

  it('at 0 hints the button is disabled and nothing shows', async () => {
    const coachState = { notes: [], hint: null, hintsLeft: 0, hintsUsed: 3 };
    await open(P2, { level: 3, change: { coach: coachState } });
    expect(disabled('game9-hint')).toBe(true);
    await press('game9-hint');
    expect(ids(OUTLINE)).toEqual([]);
    expect(card()).not.toContain('Try');
  });
});

it('a pass hint with danger hints off still names the atari (AC 13)', async () => {
  await open(P2, { change: { atariHints: false } });
  await hint(null, { category: 'pass' });
  expect(card()).toBe(
    'No good way to save your stones in atari. If the game is over, you can pass.',
  );
  expect(ids(DIAMOND)).toEqual([]);
});

it('"Confirm each move" on 13×13: Play replaces Hint; rings and the atari line stay', async () => {
  await open(P2, { confirm: true });
  expect(screen.queryByTestId('game9-hint')).toBeNull();
  expect(screen.getByTestId('game-confirm-play')).toBeOnTheScreen();
  expect(ids(DIAMOND)).toEqual(['board-marker-diamond-d5-danger']);
  expect(card()).toMatch(/D4.*D5/);
});

it('iOS: a later hint is announced again, and a pass hint without a point', async () => {
  const os = Platform.OS;
  Platform.OS = 'ios';
  try {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation();
    await open(P1);
    await hint('k9', { category: 'capture', count: 1 });
    await press('board-point-a1');
    await wait();
    await press('game9-takeback');
    announce.mockClear();
    await hint(null, { category: 'pass' });
    expect(announce.mock.calls).toEqual([
      ['Nothing urgent here. If you think the game is over, you can pass.'],
    ]);
  } finally {
    Platform.OS = os;
  }
});
