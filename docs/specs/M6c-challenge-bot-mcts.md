# M6c — Stronger 挑战 Challenge bot (level 3): tree search for 9×9 and 13×13

Status: PO-APPROVED (2026-11-19, decisions §10a). Builds on `M6-bot-levels.md` (§6.3, §12b), `M6b-13x13-bot-tuning.md` (budgets, speed
§4.4), `M6-beginner-friendly.md` (§6 handicap table). Levels 1 (入门 Easy) and 2 (普通 Normal) do not change.

## 1. Goal
A sensible beginner who plays Challenge on 9×9 or 13×13 meets a bot that saves its groups, takes what is capturable, reads simple
ladders and does not play silly moves — and wins fewer than 1 game in 10 — while every move still arrives in about one second on a mid-range phone.

## 2. User stories
- As a learner who beat Normal, I want Challenge to feel like a real opponent, so that winning it means something.
- As a learner, I want the bot never to leave a group in atari for no reason, so that my wins come from my own good moves, not from its blunders.
- As a learner, I want the bot not to play odd moves (filling its own eye, filling dame while big moves remain, self-atari), so that I can trust what I learn from watching it.
- As a learner who keeps losing, I want the handicap suggestion to keep the game fair, so that I can still make progress.
- As a learner on an older phone, I want the bot to answer in about a second, so that a game does not drag.
- As the PO, I want Easy and Normal to stay exactly as they are, so that the learning curve I tuned is not disturbed.

## 3. Why the current Challenge is weak (PO tests 2026-11-19: too easy, silly moves, loses groups)
Softmax pick (T 0.21 on 9×9, 0.06 on 13×13) on purpose; only 12 level-2 candidates; flat Monte-Carlo (no replies read); playouts almost
random (50 % capture else uniform, no atari escape); 100 (9×9) / 50 (13×13) playouts per candidate = noise about ±5 %.

## 4. Design (decisions for the developer; strength comes from these, not from more time)
1. **Search:** MCTS, UCT with RAVE/AMAF blend (β = sqrt(K / (3n + K)), K tuned, start 500), root = `state`, stateless call
   `level3Search(state, seed)`; tree in preallocated typed arrays sized from the budget; mutable `PlayoutBoard` for descent and playouts.
2. **Progressive widening over all legal moves** (own-eye fills excluded): a node first offers its best few moves by *prior*, more as visits grow
   (`k(n) = 4 + floor(sqrt(n))`, ties broken by lowest index). Prior = level-2 `scoreMoves` score (normalised) + tactical bonuses (item 4).
3. **Playout policy (replaces 50 % capture / uniform):** in order — (a) if the opponent's last move put a group of the mover in atari,
   escape/capture with prob 0.9; (b) capture available, prob 0.9; (c) escape own atari group (extension that gives ≥ 2 liberties); (d) a few
   3×3 patterns (hane, cut, block — a table of ≤ 8 patterns; optional, kept only if it measurably helps); (e) random legal point that is not an
   own eye and not a self-atari of ≥ 2 stones (unless it captures). Pass only when nothing is left.
4. **Tactical layer at the root (existing `forcedCapture`):** for own groups with ≤ 2 liberties and enemy groups with ≤ 2 liberties, ask
   `forcedCapture` (cap ≈ 600 nodes per question, ≤ 4 questions, nodes counted in the budget). Results only change *priors and vetoes*:
   proven-capturable enemy group → its capturing move gets a large prior; own group proven lost by ladder → extending it is vetoed (tenuki);
   a move that makes an own group of ≥ 2 stones have 1 liberty without capturing is vetoed unless it is the only legal move.
5. **Final move:** most-visited root child (no softmax; `MC_TEMPERATURE*` removed or 0). Pass logic, resign, `board9.ts`, `deadStones.ts`,
   `proposeDead`, take-back, hint (level-2) are unchanged. Output type `Level3Search` keeps `best.point/kind` so callers do not change.
6. **Pure and deterministic:** same state + seed → same move; no clock, timer, I/O, React. Budget = playout count (+ tactical node count),
   never time. Early stop when the leader's visits can no longer be passed by the runner-up in the remaining budget (counts only).

## 5. Acceptance criteria

### 5.1 Strength (tuning player "Sensible" = level-1 rules, no mistakes, never fills own eye; "Noob" = blunder 0.25, skipSave 0.25; as `tune:bot9`/`tune:bot13`)
| Row | Today (Sensible wins) | Target | Pass band |
|---|---|---|---|
| 9×9 Challenge, even game (komi 5.5, both colours) | 24–28 % | **< 10 %** | 2–10 % |
| 13×13 Challenge, even game (komi 6.5) | 17 % | **< 10 %** | 2–10 % |
| Noob vs Challenge, even, 9×9 and 13×13 | 4–6 % | ≤ 3 % | 0–3 % |
| Challenge vs Normal (bot vs bot, both colours, both sizes) | 82 % (9×9), 96 % (13×13) | ≥ 95 % | ≥ 92 % |
| Challenge vs Easy | 98 % / 95 % | ≥ 99 % | ≥ 97 % |
| New vs old (flat) Challenge, default constants | — | ≥ 85 % | ≥ 80 % |
1. Given the tuned constants, When `npm run tune:bot9` / `tune:bot13` run the rows above (≥ 200 games per Challenge row: seeds 1–100 × both
   colours, so ±6 %), Then each row is inside its band. Easy and Normal rows are **bit-identical** to the numbers in M6-beginner-friendly §6 /
   M6b-2 §12.2 (same seeds, same results): tests `levels9`, `softer9`, `m6.edge`, level-1/2 snapshots stay green.
2. Given the handicap table, When the script reruns Noob/Sensible at n = 2…5 vs Challenge, Then `STARTING_HANDICAP[3]` / `_13[3]` follow the
   existing rule (smallest n with Noob ≥ 60 %, else 5) and the rates are written into §12 of this spec. Saved `bots` / `bots13` values are never changed.
3. Given 100 Sensible-vs-Challenge games per size, Then the **group-loss metric** ("Challenge moves elsewhere while an own group of ≥ 2
   stones is in atari and that group is then captured, excluding groups the tactical layer proves lost") is ≤ 0.1 per game and at least
   80 % lower than the old Challenge's number (the developer records both in §12).

### 5.2 Tactical positions (9×9; columns a b c d e f g h j, row 1 at the bottom; unlisted points empty; bot = side to move; seeds 1–20 all give the same result)
**T1 — save a group in atari** (White to move; White e5 has one liberty, e4; Black stones have ≥ 3 liberties):
```
   a b c d e f g h j
 7 . . . . . . . . .
 6 . . . X X . . . .
 5 . . . X O X . . .
 4 . . . . . . . . .
 3 . . . . . . . . .
```
4. Given T1, Then the bot plays **e4** (the group e5-e4 then has 3 liberties: d4, f4, e3).

**T2 — capture** (White to move; Black d5+e5 has one liberty, e4; every White stone has ≥ 3 liberties):
```
   a b c d e f g h j
 6 . . . O O . . . .
 5 . . O X X O . . .
 4 . . . O . . . . .
 3 . . . . . . . . .
```
5. Given T2, Then the bot plays **e4** and captures 2 stones.

**T3 — no self-atari** (White to move): Black a3, b2; the point a2 would have the single liberty a1.
6. Given T3, Then the bot does not play a2 (any seed 1–20).
7. Given 40 positions from Challenge-vs-Sensible games (plies 8–80, seeds 1–40, each size), Then no Challenge move leaves its own group of ≥ 2 stones
   with exactly one liberty unless that move captures or is the only legal non-pass move.

**T4 — read a ladder (attacking)** (Black to move; White c3 has liberties b3, c2; the ladder runs to the corner):
```
   a b c d e f g h j
 5 . . . . . . . . .
 4 . X X . . . . . .
 3 . . O X . . . . .
 2 . . . . . . . . .
 1 . . . . . . . . .
```
8. Given T4, Then the bot plays **c2** (not b3). Hand check: c2 → White b3 (libs a3, b2) → Black b2 (lib a3) → White a3 (libs a2, a4) →
   Black a4 (lib a2) → White a2 (lib a1) → Black a1 captures a2-a3-b3-c3; all Black stones keep ≥ 2 liberties throughout. Black b3 instead
   lets White c2 reach 3 liberties (b2, d2, c1): not a ladder.

**T4b — read a ladder (defending)** (White to move): T4 plus Black c2 (c3 has one liberty, b3; the ladder above is already proven lost).
9. Given T4b, Then the bot does **not** play b3 (extension into a lost ladder); it plays elsewhere (or passes only if nothing else is legal).

**T5 — settled position, ahead: no fill** (Black to move; Black row 6 a6–j6 = 9 stones, White row 7 a7–j7 = 9 stones, rest empty; Black
area 54 vs White 27 + komi 5.5):
10. Given T5, Then the bot passes (it plays no point of rows 1–5, which are its own territory, and no invasion of rows 8–9).

**T6 — dame while the game is open** (Black to move; Black d1–d5, White f1–f5, komi 5.5; e1–e4 touch both walls, rows 6–9 are open):
```
   a b c d e f g h j
 9 . . . . . . . . .
 7 . . . . . . . . .
 6 . . . . . . . . .
 5 . . . X . O . . .
 4 . . . X . O . . .
 3 . . . X . O . . .
 2 . . . X . O . . .
 1 . . . X . O . . .
```
11. Given T6, Then the bot plays in rows 5–9 and **not** on e1, e2, e3 or e4 (a dame point is worth 1; the open area is worth much more).
    (Rows 8–9 omitted from the diagram are empty.)
12. Given 20 mid-game positions (plies 20–60) with at least one dame and one capture/save available, Then the bot never plays the dame.

**General**
13. Given any legal position, Then the bot never returns an illegal move, never fills its own one-point eye, and with one legal move left plays it.
14. Given the same `(state, seed)` twice, Then the same move; given another seed, the move may differ only when two moves are within noise of each other (not asserted).
15. Given a position at the game caps (200 plies on 9×9, 400 on 13×13) or with no useful move, Then the bot passes as today; the dead-stone proposal,
    count screen, resign, Count now, take-back and the 13×13 unlock (any 9×9 win, `app/learn.tsx`) behave exactly as before (existing tests unchanged).

### 5.3 Speed (desktop proxy; phone factor 6× from M6 / M6b-2 §4.4)
16. Given 20 positions from 9×9 level-2 self-play (plies 0–120) and 20 from 13×13 (plies 0–200), When Challenge chooses a move in Jest, Then
    **mean ≤ 120 ms, p95 ≤ 165 ms (= 1.0 s at 6×), max ≤ 250 ms** on both sizes. (Today: 9×9 mean ~170 ms; 13×13 mean 146, p95 243.)
    `npm run test:speed` checks the exact numbers; inside the full `npm test` the 1.5× slack of M6b-2 §12.6 applies.
17. Given the budget constants (`MCTS_PLAYOUTS_9`, `MCTS_PLAYOUTS_13`, `MCTS_MAX_PLIES_*`, `TACTIC_NODES`), Then they are counts; first guess
    **9×9 ≈ 700, 13×13 ≈ 300 playouts** (a richer playout costs ~2–3× the old random one), calibrated by the developer to AC 16. If AC 1 fails at
    the budget that meets AC 16, the answer is better priors/policy/tactics, **not** more playouts; if still short, report to the PO (open question 1).
18. Given `src/bot`, Then the purity test passes (no clock/timer/I/O/React); timing exists only in scripts and speed tests.

### 5.4 Tuning script
19. `npm run tune:bot9` and `tune:bot13` keep their output format and add: Challenge rows of 5.1, the group-loss metric, "vs legacy Challenge"
    (old flat code kept as `src/bot/level3Flat.ts`, used only by scripts and tests), ms per move (mean/p95/max) and playouts per move.
    New env knobs: `TUNE_SIMS` (playouts), `TUNE_UCT_C`, `TUNE_RAVE_K`, `TUNE_LEGACY=1`; old `TUNE_TEMP` / `TUNE_PLAYOUTS` map to the legacy bot only.
    Games stay seeded and reproducible; it fails only on a hard error (throw, illegal move, game over cap, not ended by two passes).
20. Given a final run, Then §12 records: win rates, handicap table, group-loss numbers, speed, constants.

## 6. Screen flow and UI
No new screen. Picker row (360×740, row ≥ 64 px) shows the level name + one-line description under it; flow unchanged.
- **Description text** `game9.level.3.desc` ("Tries many games in its head") becomes inaccurate and undersells the change; update (shared by 9×9 and 13×13, no new key):
  - zh-CN: `会提前推算，几乎不留破绽` (no pinyin)
  - en: `Reads ahead and rarely leaves a stone in danger`
  - fr: `Lit plusieurs coups à l'avance et laisse rarement une pierre en danger`
  Level names, `game9.level.3.short`, "Challenge beaten" badge unchanged. Parity test stays green.
- **Thinking indicator:** reuse the existing "Thinking…" (`game.thinking`, shown after `THINKING_NOTICE_MS` = 500 ms, Resign still tappable). At ~1 s
  on a phone it appears briefly; no new copy. Recommended: keep 500 ms (a flicker for 0.5–1 s is acceptable); the bot runs in chunks so the UI never freezes
  (existing yield between work slices; MCTS yields every ~50 playouts, outside `src/bot`). Reduced-motion: static text, as today.
- States: bot turn (thinking after 0.5 s), learner turn, ended (unchanged). A learner on handicap sees no difference except that the bot is harder.

## 7. Game design notes
- Challenge becomes "fair but firm": the dial for the learner is handicap (2–5 stones, auto-adjust ±1), not hidden weakness. The softmax weakening is removed.
- Expected experience: even game ≈ 1 win in 12 for a sensible player; at the suggested handicap about 2 wins in 3 is the goal, but handicap 5 may no longer
  suffice (the M6b-2 note: handicap stones help the reference players little). See open question 2.
- Feedback unchanged: stone sound, calm result card, "Next time: …" tip after 3 losses (existing). Hint count on Challenge stays 3, take-back 1.
- Loss explanations stay engine-fact based; the stronger bot makes more "group captured" losses, which the review 复盘 already names.

## 8. Risks
1. **Playout budget shrinks** (1 200 → ~700 on 9×9, 600 → ~300 on 13×13) because a good policy is slower; MCTS at this size is weak in the opening. Mitigation: strength
   mostly from tactics + priors + widening; playout early stop; verify with the strength table before PO sees it.
2. **Phone speed** varies; the 6× factor is an estimate (PO phone check required, as M6b-2 AC 15).
3. **Over-strength:** < 10 % wins may discourage; handicap range 2–5 may be too small (open question 2).
4. Tactical layer cost (`forcedCapture` is immutable-engine slow) — hard node caps counted in the budget.
5. 13×13 may not reach < 10 % at 1 s; fallback is the 2 s limit of M6b-2 (open question 1).
6. Hidden regressions of 9×9/13×13 Easy/Normal through shared code (`playout.ts`, `level2.ts`): policy changes live in new files/flags; snapshot tests prove identity (AC 1).
7. Memory: tree arrays capped by budget (≤ 2 MB); no growth across moves.
8. Correctness: every diagram above was hand-checked for liberties, captures and legality (T1: e5 one liberty, extension has 3; T2: e4 is the only liberty of d5+e5, all
   White stones ≥ 3 liberties, no ko; T3: a2 neighbours a1, a3 X, b2 X; T4: full ladder line checked, no Black stone ever in atari; T5/T6: walls have ≥ 9 / ≥ 5 liberties). QA confirms each with the engine (`forcedCapture.winningMoves` for T4); a disagreement is reported, not silently changed.

## 9. Out of scope
19×19; Easy/Normal changes; a "tutor" explaining bot moves; time-based or settings-based strength; handicap 6–9; online play; neural nets / server AI;
opening book; pondering during the learner's turn; saving the tree between moves; changes to hint, coaching notes, review, dead-stone logic.

## 10. Open questions for the PO
1. **13×13 speed:** 1 s (≈ 300 playouts, may miss < 10 %) or keep the 2 s limit approved in M6b-2 (p95 ≤ 330 ms, ≈ 600 playouts)? Recommended: allow 2 s on 13×13 only.
2. **Handicap range:** with a bot this strong, 5 stones may not be a fair start. Allow 6–9 stones for Challenge (and the picker row), or accept that Challenge is for players who
   already win Normal and treat it as hard? Recommended: extend to 7 on 9×9 and 13×13 star points as a follow-up item.
3. **Target wording:** "< 10 %" for a *sensible* player — OK to use the existing Sensible/Noob definitions (not a real human test)? A short PO play-test of 5 games after the build.
4. **Description text:** approve the three strings in §6.
5. **Old flat bot:** keep as `level3Flat.ts` for scripts and "new vs old" tests (extra file), or delete after the first measurement? Recommended: keep until the PO signs off.
6. **Challenge hints (3 per game):** keep, or make hints smarter by using the new search (costs ~1 s per hint)? Recommended: keep level-2 hints.

## 10a. PO decisions (2026-11-19)
1. **13×13 speed: 2 s allowed** (13×13 only). AC 16 for 13×13 becomes **p95 ≤ 330 ms, mean ≤ 240 ms, max ≤ 500 ms** (≈ 600 playouts first guess); 9×9 stays at 1 s (AC 16 as written).
2. **Handicap stays capped at 5 stones.** No extension.
3. **Sensible/Noob tuning players are accepted** as the reference. Context: user testers were mostly true beginners (one had played Go before), split into quick and slow learners; only Challenge gets harder so Easy/Normal keep serving slow learners while Challenge serves quick learners.
4. **Description strings in §6 approved.**
5. **Keep the old flat bot** (`level3Flat.ts`) for scripts and "new vs old" tests until PO sign-off.
6. **Keep level-2 (quick) hints** on Challenge.

## 11. Dev deviations and measurements (developer fills)

Measured 2026-11-19 on desktop Node (Apple M-series), `npm run tune:bot9` / `tune:bot13`, seeds 1–100 × both colours (200 games per row),
split over 10 parallel processes with `TUNE_FIRST`/`TUNE_SEEDS`. Easy/Normal rows were not re-run: their code is unchanged and the
`levels9`, `softer9`, `m6.edge`, `board13`, `tuning13` tests stay green (AC 1 bit-identity).

### 11.1 Strength (AC 1) — Challenge = tree search with the default constants
| Row | 9×9 | 13×13 | Target [band] | In band |
|---|---|---|---|---|
| Sensible vs Challenge, even | 0.0 % (0/200) | 0.0 % (0/200) | < 10 % [2–10] | **no — stronger than the band** |
| Noob vs Challenge, even | 0.0 % | 0.0 % | ≤ 3 % [0–3] | yes |
| Challenge vs Normal | 100 % | 99.5 % | ≥ 95 % [≥ 92] | yes |
| Challenge vs Easy | 100 % | 100 % | ≥ 99 % [≥ 97] | yes |
| New vs old (flat) Challenge | 100 % | 100 % | ≥ 85 % [≥ 80] | yes |
| Sensible vs old Challenge (reference) | 25.5 % | 17.0 % | – | – |

### 11.2 Handicap (AC 2) — learner Black, komi 0.5, seeds 1–50 (9×9) / 1–50 (13×13)
| n | 9×9 Sensible | 9×9 Noob | 13×13 Sensible | 13×13 Noob |
|---|---|---|---|---|
| 2 | 0 % | 0 % | 0 % | 0 % |
| 3 | 4 % | 0 % | 0 % | 0 % |
| 4 | 0 % | 0 % | 0 % | 0 % |
| 5 | 0 % | 4 % | 0 % | 0 % |
No n reaches Noob ≥ 60 %, so the rule gives 5: `STARTING_HANDICAP[3]` / `_13[3]` stay 5 (unchanged; PO §10a.2 caps at 5). At 5 stones
Challenge is practically unbeatable for both reference players (see open question 2 / §8 risk 3).

### 11.3 Group loss (AC 3), per Challenge game, Sensible vs Challenge (200 games)
| | 9×9 | 13×13 |
|---|---|---|
| New tree search | 0.025 (5) | 0.060 (12) |
| Old flat Challenge | 0.005 (1) | 0.020 (4) |
≤ 0.1 per game: **met**. "≥ 80 % lower than the old bot": **not met** — the old bot played only captures/saves whenever level 2 found one,
so it almost never left a group in atari; it lost its games in other ways (Sensible won 17–26 % against it). The metric only
excludes ladder-proven losses; remaining cases include groups that a net or a longer chase would catch.

### 11.4 Speed (AC 16), `npm run test:speed` (Jest alone, best of 3 per position)
| | mean | p95 | max | Target |
|---|---|---|---|---|
| 9×9 (20 positions, plies 0–120) | 85 ms | 152 ms | 156 ms | ≤ 120 / 165 / 250 |
| 13×13 (20 positions, plies 0–200) | 153 ms | 283 ms | 289 ms | ≤ 240 / 330 / 500 (PO §10a.1) |
Playouts per searched move in the tuning games (early stop included): 9×9 mean 613 (167–700), 13×13 mean 520 (123–600).

### 11.5 Constants (src/bot/level3.ts, policy.ts)
`MCTS_PLAYOUTS_9 = 700`, `MCTS_PLAYOUTS_13 = 600`, `MCTS_MAX_PLIES_9 = 120`, `MCTS_MAX_PLIES_13 = 260` (plies from the root), `UCT_C = 0.1`,
`RAVE_K = 500`, `PRIOR_VISITS = 10`, `TACTIC_PRIOR_VISITS = 150` + `TACTIC_SCORE_VISITS = 4` per level-2 score point, `WIDEN_BASE = 4`
(k(n) = 4 + ⌊√n⌋), `EXPAND_AT = 2`, `TACTIC_NODES = 2400` (4 questions × 600, `TACTIC_MAX_MOVES = 8`, 6 nodes = 1 playout),
reward = 0.5·win + 0.5·(0.5 + 0.5·tanh(margin / 20)), `SETTLED_OWNERSHIP = 0.9`; policy (a) 0.9, (b) 0.9, (c) 0.9.

### 11.6 Deviations
1. **Playout policy:** no 3×3 patterns (item d, optional). (e) picks one random start and takes the first acceptable point in board
   order (one draw per move instead of a draw per rejected point: ~2× faster playouts). Atari groups are tracked incrementally.
2. **Priors:** captures, saves (level-2 kinds) and the fastest proven ladder capture are "tactical": prior 1 with 150 + 4·score virtual
   visits, so the light playouts (which cannot see one or two stones) do not override them, also in won games. A proven capture that
   needs more moves than the fastest one (T4: b3) gets prior 0.9 only.
3. **Reward:** win/loss blended with a soft score margin (light playouts give too weak a signal from wins alone).
4. **Pass:** besides the unchanged `passCheck`, level 3 passes when every empty point lies in a one-colour region, no group is in atari
   and the bot leads on the plain area count (T5). After the search, a move whose point and neighbours the playouts give to one side
   ≥ 90 % of the time is skipped as useless (filling own territory, hopeless invasions); if no useful move is left and the bot is ahead it
   passes, otherwise it plays the most-visited move.
5. **T4 check (§8 risk 8):** the engine (`judgeAttack`, defender model "run") proves **b3 also captures** c3 (within 6 attacker moves,
   75 nodes), not only c2 (fewest moves). The bot plays c2 because it ranks the fastest forced capture first. The spec text "b3 … not a
   ladder" disagrees with the engine; reported, not changed.
6. **UI:** the bot still runs synchronously (there was no chunked yield to reuse); the 13×13 "Thinking…" after 0.5 s is unchanged.
7. **AC 7 / AC 12 tests** use positions from Sensible-vs-Normal games (cheap in Jest) instead of Challenge-vs-Sensible games; AC 12 uses a
   strict dame definition (≤ 3-point neutral region, one group per colour, all bordering groups ≥ 3 liberties).
8. `level3Search` returns `children` (visits, wins, prior, kind) instead of the flat bot's `candidates`; `best.point/kind` unchanged.
   The flat bot is `level3FlatSearch` in `level3Flat.ts` (BotOptions `legacy: true`); its old tests now name it "legacy".

### 11.7 Not met (for the PO)
- AC 1 lower band: Sensible wins 0 % (band 2–10 %) on both sizes — Challenge is stronger than asked even at the speed budget.
- AC 3 "≥ 80 % lower than old": the old bot's group loss was already lower (0.005 / 0.020); the new one is ≤ 0.1 but higher.
- AC 2: handicap 5 no longer makes Challenge winnable for Sensible/Noob (0–4 %).

### 11.8 PO 2026-11-27: weakened after play-test

The PO's play-test found Challenge too strong: on 9×9 the PO won with 5 handicap stones but lost every even game, and judged 13×13 too
strong as well. Changed constants (src/bot/level3.ts):

- `MCTS_PLAYOUTS_9` 700 → **200** and `MCTS_PLAYOUTS_13` 600 → **150**.
- New relaxed final pick: when the playouts win ≥ `PICK_AHEAD = 0.6`, the bot draws (seeded) among root moves with ≥ `PICK_CLOSE = 0.15`
  × the leader's visits, weighted visits^(1/`PICK_TEMPERATURE = 4`). It never draws when the leader or any close move is a capture or
  save (that move is played). In a close or lost game it plays the most-visited move.
- New root prior: a quiet move whose neighbours are strong groups (≥ 4 liberties) of both colours gets prior ≤ `QUIET_CONTACT_PRIOR = 0.3`
  (dame-like points, T6), so the smaller budget does not drift there.

Calibration used 40 games per setting. Drawing always (not only when ahead) or using fewer than about 200 playouts on 9×9 makes T6 fail
(the bot plays c3/c4/g3/g4 in rows 1–4), so the 9×9 rate stays at the low end of the band. Final run: 100 games per row (seeds 1–50 × both
colours; handicap 5: seeds 1–100, learner Black, komi 0.5):

| Row | 9×9 | 13×13 | Target |
|---|---|---|---|
| Sensible vs Challenge, even | 3.0 % | 6.0 % | about 5–10 % [2–10] |
| Noob vs Challenge, even | 2.0 % | 1.0 % | ≤ 3 % |
| Challenge vs Normal | 100 % | 98.0 % | ≥ 90 % (PO; spec ≥ 95 %) |
| Sensible / Noob at handicap 5 | 29 % / 15 % | 13 % / 5 % | clearly winnable |
| Group loss per game (Sensible / Noob) | 0.000 / 0.040 | 0.080 / 0.070 | ≤ 0.1 |
| Desktop time per move under load (mean / p95 / max) | 20 / 35 / 130 ms | 29 / 53 / 231 ms | – |

T1–T6 pass for seeds 1–20 (T6 also checked 40 seeds at 200 playouts with no draw), and the Easy/Normal code is unchanged. Start
handicap 5 is unchanged (Noob < 60 % at 5).

### 11.9 Old flat bot removed (PO sign-off 2026-12-15)
`level3Flat.ts`, `BotOptions.legacy` / `playoutsPerCandidate` / `temperature`, the "L3old" tuning rows and the `TUNE_LEGACY`, `TUNE_TEMP`
and `TUNE_PLAYOUTS` knobs are gone. This ends §10a.5 and the "vs legacy" part of AC 19; the new-vs-old numbers in §11.7 stay as the record.
