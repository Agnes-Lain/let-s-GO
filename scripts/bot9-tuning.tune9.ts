// 9×9 bot tuning report (spec docs/specs/M6-bot-levels.md AC 7–9, §14).
//
// Plays seeds 1–N per pairing, each seed once with each colour (komi 5.5), ends every game by
// two passes, counts it with the dead stones of the bots' own proposal and prints win rates,
// game lengths and the time per move of each level (desktop Node, Date.now()).
//
//   npm run tune:bot9                                  # all pairings, seeds 1–100
//   TUNE_SEEDS=20 TUNE_PAIRS=L2-L1,L3-L2 npm run tune:bot9
//   TUNE_BLUNDER=0.6 npm run tune:bot9                 # level-1 (Easy) blunder to try
//   TUNE_SKIP_SAVE=0.4 TUNE_SKIP_ATARI=0.3 TUNE_SLIP=0.2 npm run tune:bot9   # softer Easy / Normal
//   TUNE_HANDICAP=4 TUNE_LEVELS=1,2 npm run tune:bot9  # handicap table only (M6-beginner-friendly AC 41)
//   TUNE_HANDICAP=2-5 TUNE_LEVELS=3 npm run tune:bot9  # Challenge handicap table (M6c AC 2)
//   TUNE_FIRST=51 TUNE_SEEDS=100 …                      # seeds 51–100 only (split long runs)
//   TUNE_SIMS / TUNE_UCT_C / TUNE_RAVE_K / TUNE_LEGACY=1 / TUNE_TEMP / TUNE_PLAYOUTS
//                                                       # Challenge knobs (scripts/challenge-tuning.ts)
//
// Challenge rows (M6c §5.1): Sensible / Noob vs L3, L3 vs L2 / L1, L3 vs L3old (the legacy flat
// bot), Sensible vs L3old (the old group-loss number). Group loss = AC 3, per Challenge game.
//
// Runs under Jest (for the `@/` paths and TS) with its own config: NOT part of `npm test`. It
// fails only on a hard error (AC 9: a throw, an illegal move, a game over 202 plies or one that
// does not end by two passes); the win rates are a report for the product owner.
import { createGame, pass, play, score, type Color, type GameState } from '@/engine';
import { botRng, chooseMove, mcBudget, mcTemperature, proposeDead, type BotLevel } from '@/bot';
import {
  GAME_KOMI_9,
  L1_BLUNDER_9,
  L1_SKIP_ATARI_9,
  L1_SKIP_SAVE_9,
  L2_SLIP_9,
} from '@/game9/config';
import { HANDICAP_KOMI, handicapStones } from '@/game9/handicap';

import { GroupLoss, describeSearch, level3Options, searchPlayouts } from './challenge-tuning';

type PlayerId = 'L1' | 'L2' | 'L3' | 'L3old' | 'Sensible' | 'Noob';

const SEEDS = Number(process.env.TUNE_SEEDS ?? 100);
/** First seed (default 1): split a long run over processes, e.g. 1–50 and TUNE_FIRST=51. */
const FIRST = Number(process.env.TUNE_FIRST ?? 1);
const COUNT = SEEDS - FIRST + 1;
/** Legacy flat Challenge knobs (L3old only). */
const TEMP = Number(process.env.TUNE_TEMP ?? mcTemperature(9));
const PLAYOUTS = Number(process.env.TUNE_PLAYOUTS ?? mcBudget(9).perCandidate);
const BLUNDER = Number(process.env.TUNE_BLUNDER ?? L1_BLUNDER_9);
const SKIP_SAVE = Number(process.env.TUNE_SKIP_SAVE ?? L1_SKIP_SAVE_9);
const SKIP_ATARI = Number(process.env.TUNE_SKIP_ATARI ?? L1_SKIP_ATARI_9);
const SLIP = Number(process.env.TUNE_SLIP ?? L2_SLIP_9);
/** M6-beginner-friendly AC 41 / M6c AC 2: "n" or "a-b" → only the handicap table (learner = Black). */
const HANDICAPS = parseRange(process.env.TUNE_HANDICAP);

function parseRange(value: string | undefined): number[] {
  if (!value) return [];
  const [from, to] = value.split('-').map(Number);
  const out: number[] = [];
  for (let n = from; n <= (to ?? from); n++) out.push(n);
  return out;
}
const LEVELS = (process.env.TUNE_LEVELS ?? '1,2,3').split(',').map(Number) as BotLevel[];

/**
 * Noob (M6-beginner-friendly AC 38): a weak beginner who just finished the lessons — level-1
 * rules of thumb that misses a quarter of its captures and saves (blunder 0.25: capture missed
 * 12.5 %, any move 25 %; skipSave 0.25), never fills its own eyes (board9).
 */
const NOOB = { level: 1 as BotLevel, blunder: 0.25, skipSave: 0.25, skipAtari: 0, slip: 0 };

/** Spec AC 8 targets: A beats B at least this often (Challenge rows: M6c §5.1 pass bands). */
const PAIRS: { a: PlayerId; b: PlayerId; target: string; min: number; max?: number }[] = [
  { a: 'L2', b: 'L1', target: 'L2 beats L1 ≥ 80 %', min: 80 },
  { a: 'L3', b: 'L2', target: 'M6c: ≥ 95 % [≥ 92]', min: 92 },
  { a: 'L3', b: 'L1', target: 'M6c: ≥ 99 % [≥ 97]', min: 97 },
  { a: 'Sensible', b: 'L1', target: 'Sensible beats L1 90–95 %', min: 90, max: 95 },
  { a: 'Noob', b: 'L1', target: 'Noob beats L1 ≥ 50 %', min: 50 },
  { a: 'Sensible', b: 'L2', target: 'Sensible beats L2 50–60 % (≥ 40 % minimum)', min: 40 },
  { a: 'Noob', b: 'L2', target: 'report only', min: 0 },
  { a: 'Sensible', b: 'L3', target: 'M6c: < 10 % [2–10]', min: 2, max: 10 },
  { a: 'Noob', b: 'L3', target: 'M6c: ≤ 3 % [0–3]', min: 0, max: 3 },
  { a: 'L3', b: 'L3old', target: 'M6c: new vs old ≥ 85 % [≥ 80]', min: 80 },
  { a: 'Sensible', b: 'L3old', target: 'report only (old group loss)', min: 0 },
];

const selected = process.env.TUNE_PAIRS?.split(',');

interface Settings {
  level: BotLevel;
  blunder: number;
  skipSave: number;
  skipAtari: number;
  slip: number;
}

/** A player's bot options. Sensible = level 1, no mistakes, never fills own eyes. */
function settings(id: PlayerId): Settings {
  const none = { blunder: 0, skipSave: 0, skipAtari: 0, slip: 0 };
  switch (id) {
    case 'L1':
      return { level: 1, blunder: BLUNDER, skipSave: SKIP_SAVE, skipAtari: SKIP_ATARI, slip: 0 };
    case 'Sensible':
      return { level: 1, ...none };
    case 'Noob':
      return NOOB;
    case 'L2':
      return { level: 2, ...none, slip: SLIP };
    case 'L3':
    case 'L3old':
      return { level: 3, ...none };
  }
}

const isBot = (id: PlayerId) => id === 'L1' || id === 'L2' || id === 'L3' || id === 'L3old';
const isChallenge = (id: PlayerId) => id === 'L3' || id === 'L3old';

const timing: Record<BotLevel, number[]> = { 1: [], 2: [], 3: [] };
const legacyTiming: number[] = [];
/** AC 3 group loss of the Challenge side, per pairing. */
const groupLoss = new Map<string, GroupLoss>();

interface GameResult {
  winner: Color | null;
  plies: number;
  margin: number;
}

function playGame(black: PlayerId, white: PlayerId, seed: number, handicap = 0): GameResult {
  const komi = handicap > 0 ? HANDICAP_KOMI : GAME_KOMI_9;
  let state: GameState =
    handicap > 0
      ? createGame(9, { komi, setup: { B: handicapStones(9, handicap) }, toPlay: 'W' })
      : createGame(9, { komi });
  // Group loss is measured against a learner-type player (not in bot-vs-bot Challenge pairs).
  const challenger =
    isChallenge(black) && !isChallenge(white)
      ? black
      : isChallenge(white) && !isChallenge(black)
        ? white
        : null;
  const human = challenger === black ? white : black;
  const loss = challenger
    ? (groupLoss.get(`${human}-${challenger}`) ??
      groupLoss.set(`${human}-${challenger}`, new GroupLoss()).get(`${human}-${challenger}`))
    : undefined;
  while (!state.isOver) {
    const id = state.toPlay === 'B' ? black : white;
    const rngSeed = seed * 2 + (state.toPlay === 'B' ? 0 : 1);
    const started = performance.now();
    const { move } = chooseMove(state, {
      ...settings(id),
      ...(isChallenge(id)
        ? level3Options(id === 'L3old', { playoutsPerCandidate: PLAYOUTS, temperature: TEMP })
        : {}),
      board9: true,
      rng: botRng(rngSeed, state.moves.length),
    });
    const ms = performance.now() - started;
    if (id === 'L3old') legacyTiming.push(ms);
    else if (isBot(id)) timing[settings(id).level].push(ms);
    const result = move.type === 'pass' ? pass(state) : play(state, move.point);
    if (!result.ok) throw new Error(`${id} played an illegal move: ${result.reason}`);
    if (loss && id === challenger) loss.challengeMove(state, result.state);
    else if (loss) loss.opponentMove(result.state);
    state = result.state;
    if (state.moves.length > 202) throw new Error(`game over 202 plies (seed ${seed})`);
  }
  loss?.endGame();
  if (state.consecutivePasses !== 2) throw new Error('game did not end by two passes');
  const deadStones = proposeDead(state, botRng(seed, 0xdead));
  const counted = score(state.board, { komi, deadStones });
  return { winner: counted.winner, plies: state.moves.length, margin: counted.margin };
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

const constants = () =>
  `L1 blunder ${BLUNDER}, skipSave ${SKIP_SAVE}, skipAtari ${SKIP_ATARI}; L2 slip ${SLIP}; ` +
  `${describeSearch()}; L3old temp ${TEMP}, playouts/candidate ${PLAYOUTS}`;

/** AC 41 / M6c AC 2: Sensible and Noob (Black, n stones, komi 0.5) against each level. */
function handicapReport(): string[] {
  const lines = [
    `9×9 handicap — seeds ${FIRST}–${SEEDS}, learner Black, White first, komi ${HANDICAP_KOMI}; ${constants()}`,
    '| Level | n | Sensible wins | Noob wins | Plies (mean) |',
    '|---|---|---|---|---|',
  ];
  for (const level of LEVELS) {
    const bot = `L${level}` as PlayerId;
    for (const n of HANDICAPS) {
      const wins: Record<string, number> = { Sensible: 0, Noob: 0 };
      const plies: number[] = [];
      for (const learner of ['Sensible', 'Noob'] as const) {
        for (let seed = FIRST; seed <= SEEDS; seed++) {
          const game = playGame(learner, bot, seed, n);
          if (game.winner === 'B') wins[learner]++;
          plies.push(game.plies);
        }
      }
      const pct = (k: number) => `${((100 * k) / COUNT).toFixed(1)} %`;
      const mean = plies.reduce((k, p) => k + p, 0) / plies.length;
      lines.push(
        `| L${level} | ${n} | ${pct(wins.Sensible)} | ${pct(wins.Noob)} | ${mean.toFixed(0)} |`,
      );
    }
  }
  return lines;
}

function timingLines(): string[] {
  const lines = [
    '',
    '| Level | Moves timed | Mean ms | p95 ms | Max ms |',
    '|---|---|---|---|---|',
  ];
  const row = (name: string, t: number[]) => {
    const mean = t.reduce((n, x) => n + x, 0) / t.length;
    return `| ${name} | ${t.length} | ${mean.toFixed(1)} | ${percentile(t, 95).toFixed(1)} | ${Math.max(...t).toFixed(1)} |`;
  };
  for (const level of [1, 2, 3] as BotLevel[]) {
    if (timing[level].length > 0) lines.push(row(String(level), timing[level]));
  }
  if (legacyTiming.length > 0) lines.push(row('3 (legacy flat)', legacyTiming));
  if (searchPlayouts.length > 0) {
    const p = searchPlayouts;
    lines.push(
      '',
      `Tree-search playouts per move: mean ${(p.reduce((n, x) => n + x, 0) / p.length).toFixed(0)}, ` +
        `min ${Math.min(...p)}, max ${Math.max(...p)} (${p.length} searched moves)`,
    );
  }
  if (groupLoss.size > 0) {
    lines.push(
      '',
      '| Group loss (AC 3) | Challenge games | Losses | Per game |',
      '|---|---|---|---|',
    );
    for (const [name, loss] of groupLoss) {
      lines.push(`| ${name} | ${loss.games} | ${loss.losses} | ${loss.perGame()} |`);
    }
  }
  return lines;
}

it('prints the 9×9 tuning report', () => {
  if (HANDICAPS.length > 0) {
    console.log([...handicapReport(), ...timingLines()].join('\n'));
    return;
  }
  const lines: string[] = [
    `9×9 bot tuning — seeds ${FIRST}–${SEEDS} × both colours, komi ${GAME_KOMI_9}; ${constants()}`,
    '| Pairing (A vs B) | A wins | A as Black | A as White | Plies (mean / max) | Target | OK |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const pair of PAIRS) {
    const name = `${pair.a}-${pair.b}`;
    if (selected && !selected.includes(name)) continue;
    let winsBlack = 0;
    let winsWhite = 0;
    const plies: number[] = [];
    for (let seed = FIRST; seed <= SEEDS; seed++) {
      const asBlack = playGame(pair.a, pair.b, seed);
      const asWhite = playGame(pair.b, pair.a, seed);
      if (asBlack.winner === 'B') winsBlack++;
      if (asWhite.winner === 'W') winsWhite++;
      plies.push(asBlack.plies, asWhite.plies);
    }
    const rate = (100 * (winsBlack + winsWhite)) / (2 * COUNT);
    const ok = rate >= pair.min && (pair.max === undefined || rate <= pair.max);
    const mean = plies.reduce((n, p) => n + p, 0) / plies.length;
    lines.push(
      `| ${pair.a} vs ${pair.b} | ${rate.toFixed(1)} % | ${winsBlack}/${COUNT} | ${winsWhite}/${COUNT} | ` +
        `${mean.toFixed(0)} / ${Math.max(...plies)} | ${pair.target} | ${ok ? 'yes' : 'NO'} |`,
    );
  }
  console.log([...lines, ...timingLines()].join('\n'));
});
