// Spec docs/specs/M6b-13x13-coaching.md on the game screen, both boards (§11): the hint outline and
// line (AC 1–5), the note card (AC 6–8, 10), the atari suffix (AC 12), the pass hint (AC 13), the
// rings and diamonds of P (AC 18, 20) and the screen reader (AC 22, 23). The position and the hint
// are injected, so nothing depends on the move scorer.
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { AccessibilityInfo, Platform } from 'react-native';

import type { Hint } from '@/coach';
import * as coach from '@/coach';
import { parseBoard, parseVertex } from '@/engine';
import * as session from '@/game9/session';
import { setLanguageChoice, type Language } from '@/i18n';
import { progressStore } from '@/store';

const mockWindow = { width: 360, height: 740, scale: 2, fontScale: 1 };
const mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };

jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en' }],
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => mockInsets,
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

const EMPTY = '. . . . . . . . . . . . .\n';
const P = `${EMPTY.repeat(2)}. . . . . . . . . X . . .
. . . . . . . . X O X . .
${EMPTY.repeat(5)}. . O X O . . . . . . . .
. . . O . . . . . . . . .
. . . . . . . . . . . O .
. . . . . . . . . . O X .
`;
const P1 = `${EMPTY.repeat(2)}. . . . . . . . . X . . .
. . . . . . . . X O X . .
${EMPTY.repeat(9)}`;
const P2 = `${EMPTY.repeat(9)}. . O X O . . . . . . . .
. . . O . . . . . . . . .
${EMPTY.repeat(2)}`;
/** The same shapes on 9×9: White g6 → g5, Black d4 → d5. */
const EMPTY9 = '. . . . . . . . .\n';
const P1_9 = `${EMPTY9.repeat(2)}. . . . . . X . .
. . . . . X O X .
${EMPTY9.repeat(5)}`;
const P2_9 = `${EMPTY9.repeat(5)}. . O X O . . . .
. . . O . . . . .
${EMPTY9.repeat(2)}`;

const settle = async () => act(async () => {});
const press = async (testID: string) => {
  await act(async () => {
    await fireEvent.press(screen.getByTestId(testID));
  });
};
const flat = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...[style].flat(5).filter(Boolean));
const ids = (re: RegExp) =>
  screen.queryAllByTestId(re, { includeHiddenElements: true }).map((n) => n.props.testID as string);
const OUTLINE = /^board-hint-outline-/;
const DIAMOND = /^board-marker-diamond-/;
const card = () => screen.getByTestId('practice-feedback').props.accessibilityLabel as string;
const cardHeight = () => flat(screen.getByTestId('practice-feedback').props.style).height;
const boardWidth = () => flat(screen.getByTestId('game9-board').props.style).width;
const pointLabel = (v: string) =>
  screen.getByTestId(`board-point-${v}`).props.accessibilityLabel as string;

async function open(
  size: 9 | 13,
  ascii: string,
  { level = 2, change = {} }: { level?: 1 | 2 | 3; change?: Partial<session.GameSession> } = {},
) {
  jest.mocked(session.startSession).mockImplementation((...args) => {
    const s = actualStart(...args);
    return { ...s, game: { ...s.game, board: parseBoard(ascii).board }, ...change };
  });
  await renderRouter('./app', { initialUrl: `/game/play?level=${level}&size=${size}` });
  await settle();
}

async function hint(size: 9 | 13, vertex: string | null, rest: Omit<Hint, 'point'>) {
  jest
    .mocked(coach.hintFor)
    .mockReturnValueOnce({ point: vertex ? parseVertex(vertex, size) : null, ...rest });
  await press('game9-hint');
}

beforeEach(async () => {
  jest.useFakeTimers();
  mockWindow.height = 740;
  mockInsets.top = mockInsets.bottom = 0;
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  progressStore.getState().reset();
  progressStore.getState().setFlag('onboardingSeen');
  progressStore.getState().recordGame(1, 'win', 0);
  await act(() => setLanguageChoice('en'));
});
afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  await act(() => setLanguageChoice('system'));
});

describe.each([
  { size: 13 as const, p1: P1, p2: P2, k9: 'k9', K9: 'K9' },
  { size: 9 as const, p1: P1_9, p2: P2_9, k9: 'g5', K9: 'G5' },
])('F1 on $size×$size', ({ size, p1, p2, k9, K9 }) => {
  it('AC 1, 2: outline and filled diamond on the "chance" point; the line names it', async () => {
    await open(size, p1);
    expect(ids(OUTLINE)).toEqual([]);
    await hint(size, k9, { category: 'capture', count: 1 });
    expect(ids(OUTLINE)).toEqual([`board-hint-outline-${k9}`]);
    expect(ids(DIAMOND)).toEqual([
      `board-marker-diamond-${k9}-chance`,
      `board-marker-diamond-${k9}-hint`,
    ]);
    expect(card()).toMatch(new RegExp(`Try ${K9}\\. This captures 1 stone\\.$`));
  });

  it('AC 3: the hint is drawn above the danger diamond', async () => {
    await open(size, p2);
    await hint(size, 'd5', { category: 'save' });
    expect(ids(OUTLINE)).toEqual(['board-hint-outline-d5']);
    expect(ids(DIAMOND)).toEqual([
      'board-marker-diamond-d5-danger',
      'board-marker-diamond-d5-hint',
    ]);
    expect(card()).toMatch(/Try D5\. This saves your group in atari\.$/);
  });

  it('AC 5: a move clears the outline; the danger diamond stays when hints come back', async () => {
    await open(size, p2);
    await hint(size, 'd5', { category: 'save' });
    // The board is in screen-reader mode: a point is a button.
    await press('board-point-a1');
    expect(ids(OUTLINE)).toEqual([]);
    await act(async () => jest.advanceTimersByTime(session.BOT_DELAY_MS + 50));
    // The learner takes the move back: the rings are there again, the hint is not.
    await press('game9-takeback');
    expect(ids(OUTLINE)).toEqual([]);
    expect(ids(DIAMOND)).toEqual(['board-marker-diamond-d5-danger']);
  });

  it('AC 6, 10: 328 px board and a 128 px card, before and after a hint', async () => {
    await open(size, p1);
    expect(boardWidth()).toBe(328);
    expect(cardHeight()).toBe(128);
    await hint(size, k9, { category: 'capture', count: 1 });
    expect(cardHeight()).toBe(128);
  });

  it('AC 7: 360×640 keeps the 296 px board and the 96 px card', async () => {
    mockWindow.height = 640;
    await open(size, p1);
    expect(boardWidth()).toBe(296);
    expect(cardHeight()).toBe(96);
  });

  it('AC 8: insets 24 + 24 give a 116 px card', async () => {
    mockInsets.top = mockInsets.bottom = 24;
    await open(size, p1);
    expect(boardWidth()).toBe(328);
    expect(cardHeight()).toBe(116);
  });

  it('AC 13: a pass hint with an own group in atari: no point, no marker', async () => {
    await open(size, p2, { level: 3 });
    const before = ids(DIAMOND);
    await hint(size, null, { category: 'pass' });
    expect(card()).toMatch(
      / No good way to save your stones in atari\. If the game is over, you can pass\.$/,
    );
    expect(card()).not.toContain('Try');
    expect(ids(OUTLINE)).toEqual([]);
    expect(ids(DIAMOND)).toEqual(before);
    expect(screen.getByText('Hint · 3')).toBeOnTheScreen();
  });

  it('AC 14: a pass hint with only a White group in atari', async () => {
    await open(size, p1);
    await hint(size, null, { category: 'pass' });
    expect(card()).toMatch(/ Nothing urgent here\. .* you can pass\.$/);
    expect(ids(OUTLINE)).toEqual([]);
  });

  it('AC 23: the hint point says "hint"; a danger diamond keeps its own words', async () => {
    await open(size, p1);
    expect(pointLabel(k9)).toBe(`${K9}, empty, marked point`);
    await hint(size, k9, { category: 'capture', count: 1 });
    expect(pointLabel(k9)).toBe(`${K9}, empty, marked point, hint`);
  });
});

describe('AC 4: the hint line in each language', () => {
  const lines: [Language, Omit<Hint, 'point'>, string][] = [
    ['en', { category: 'atari', count: 2 }, 'Try K9. This puts 2 white stones in atari.'],
    ['en', { category: 'territory' }, 'Try K9. This claims space on the board (territory).'],
    ['en', { category: 'liberties' }, 'Try K9. This gives your weak group more room (liberties).'],
    ['fr', { category: 'capture', count: 1 }, 'Jouez en K9. Ce coup capture 1 pierre.'],
    ['zh-CN', { category: 'capture', count: 1 }, '下在 K9。这手能提 1 颗子。'],
  ];
  it.each(lines)('%s %j', async (language, rest, expected) => {
    await act(() => setLanguageChoice(language));
    await open(13, EMPTY.repeat(13));
    await hint(13, 'k9', rest);
    expect(card()).toBe(expected);
  });

  it('a language change translates the whole line, the reason included', async () => {
    await open(13, EMPTY.repeat(13));
    await hint(13, 'k9', { category: 'capture', count: 2 });
    expect(card()).toBe('Try K9. This captures 2 stones.');
    await act(() => setLanguageChoice('fr'));
    expect(card()).toBe('Jouez en K9. Ce coup capture 2 pierres.');
  });
});

describe('P on 13×13', () => {
  it('AC 18: every ring and diamond at once', async () => {
    await open(13, P);
    expect(ids(/^board-highlight-(error|success)-/).sort()).toEqual([
      'board-highlight-error-d4',
      'board-highlight-error-m1',
      'board-highlight-success-k10',
    ]);
    const dash = (id: string) =>
      screen.getByTestId(id, { includeHiddenElements: true }).props.strokeDasharray;
    expect(dash('board-highlight-success-k10')).toBeTruthy();
    expect(dash('board-highlight-error-d4')).toBeFalsy();
    expect(dash('board-highlight-error-m1')).toBeFalsy();
    expect(ids(DIAMOND).sort()).toEqual([
      'board-marker-diamond-d5-danger',
      'board-marker-diamond-k9-chance',
      'board-marker-diamond-n1-danger',
    ]);
  });

  it.each<[Language, RegExp]>([
    ['en', /D4.*D5.*\. Groups also in atari: you 1, White 1\.$/],
    ['fr', /D4.*D5.*\. Groupes aussi en atari\u00a0: vous 1, Blanc 1\.$/],
    ['zh-CN', /D4.*D5。另外，黑 1 块、白 1 块也被叫吃。$/],
  ])('AC 12, 19: the %s line', async (language, expected) => {
    await act(() => setLanguageChoice(language));
    await open(13, P);
    expect(card()).toMatch(expected);
  });

  it.each([{ thinking: true }, { atariHints: false }])('AC 20: nothing with %j', async (change) => {
    await open(13, P, { change });
    expect(ids(/^board-highlight-/)).toEqual([]);
    expect(ids(DIAMOND)).toEqual([]);
    expect(card()).toBe('');
  });
});

describe('AC 22: the hint is announced once', () => {
  const os = Platform.OS;
  afterEach(() => {
    Platform.OS = os;
  });

  it.each([
    ['ios', ['Try K9. This captures 1 stone.']],
    ['android', []],
  ] as const)('%s', async (platform, expected) => {
    Platform.OS = platform;
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation();
    await open(13, P1);
    announce.mockClear();
    await hint(13, 'k9', { category: 'capture', count: 1 });
    await press('game9-hint');
    await act(() => setLanguageChoice('fr'));
    expect(announce.mock.calls.map(([text]) => text)).toEqual(expected);
    // Android reads the card, which holds the same line, through its live region.
    expect(screen.getByTestId('practice-feedback').props.accessibilityLiveRegion).toBe('polite');
  });
});
