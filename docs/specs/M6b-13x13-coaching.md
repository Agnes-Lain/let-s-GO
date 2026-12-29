# M6b-3 — Coaching notes and danger rings on 13×13

Status: approved by the PO on 2026-12-29 (see §11).

## 0. Summary
**The feature mostly works already on 13×13. This item is small fixes plus tests, not a redesign.**
**Goal:** on 13×13 at 360×740 the learner can see which stones are in danger, read the whole note and find the hinted point.

Checked (audit 2026-12-29, 2 169 learner turns) and unchanged: rings and liberty diamonds sit on the right stones; labels are right
("K10", no "I") and readable at 22.8 px cells; no pile-up (at most 4 groups in atari, 2 or more on 6 % of turns; rings last 1 turn median);
note facts and dedupe; hint point and speed (about 0.12 s max on desktop); zh-CN text fits.
Also unchanged: `scoreMoves`, bot strength, the level-2 hint choice, hint allowances (unlimited Easy/Normal, 3 on Challenge),
handicap cap, 13×13 unlock, "Confirm each move" (Play takes the Hint slot). No new dependency.

**Scope S** = the boards that get F1–F4: **9×9 and 13×13** (PO, §11). ACs say "on a board in S".

## 1. User stories
- As a beginner, I want Hint to visibly change something and name the point, so that I know where to play.
- As a beginner, I want to read the whole note without scrolling, so that I do not miss the advice.
- As a beginner, I want to know whether the other groups in atari are mine or White's, so that I know if I am in danger.
- As a beginner, I want the hint not to say "nothing urgent" while my stones are ringed, so that I can trust it.

## 2. Test positions (13×13, Black = learner, to play)
**P** (checked by hand; no other group has one liberty):
```
     A B C D E F G H J K L M N
11   . . . . . . . . . X . . .
10   . . . . . . . . X O X . .
 4   . . O X O . . . . . . . .
 3   . . . O . . . . . . . . .
 2   . . . . . . . . . . . O .
 1   . . . . . . . . . . O X .      (rows 13, 12, 9–5 are empty)
```
Black D4: one liberty, D5. Black M1: one liberty, N1. White K10: one liberty, K9.
**P1** = only K10 and its three Black neighbours (hint: capture at K9). **P2** = only D4 and its three White neighbours (D5).

## 3. Fixes and acceptance criteria

### F1 — The hint is hidden under a danger diamond
The hint diamond gets an outer outline diamond (amber `color.hint`, 2 px, half-diagonal 0.40 × cell; the filled green diamond stays 0.24),
and the hint line names the point. Shape, not colour, tells it apart; it is still not a ring.
1. Given a board in S and a hint at a point, When it shows, Then that point has the filled hint diamond **and** the outline; no other point has an outline.
2. Given P1, When the hint is K9 (on the green "chance" diamond), Then the outline is at K9 and the hint line is "Try K9. This captures 1 stone."
3. Given P2, When the hint is D5 (on the rouge "danger" diamond), Then the outline is at D5 and the line starts "Try D5."; the hint diamond is drawn above the danger one.
4. Given any non-pass category, Then the line is `coach.hint.at` with `{point}` in board labels and `{reason}` = the existing sentence. Pass lines have no prefix and no diamond.
5. Given the hint is cleared (next touch or move, as today), Then the outline goes with it; rings and danger diamonds stay.

### F2 — The note card cuts text
Make the card taller only with free height; shorten nothing. In phase `playing`:
`cardHeight = 96 + clamp(windowHeight − insets − boardWidth − GAME9_FIXED_HEIGHT, 0, 32)`. `GAME9_FIXED_HEIGHT` and board width do not change.
6. Given 360×740, insets 0, a board in S, Then `boardWidth` = 328, the card is 128 px and the screen does not scroll (total 700 px: 52+56+8+328+128+8+48+8+48+16).
7. Given 360×640, insets 0, Then the board is 296 px and the card 96 px, as today (the card still scrolls inside as the fallback).
8. Given 360×740 with insets 24 + 24, Then the card is 116 px and the board stays 328 px.
9. Given P at 360×740 in en and fr, the atari line plus `coach.hint.passAtari` as second line (the longest), Then neither line is clipped (web screenshot; scroll height ≤ card height).
10. The card height depends only on the window, so it never changes between turns.

### F3 — "+n more in atari" mixes colours
Replace `game9.atari.more` with three keys chosen by the owners of the groups after the first one.
11. Given only Black groups remain, Then `…more.you {you}`; only White, `…more.bot {bot}`; both, `…more.both {you, bot}`; none, no suffix. Counts are groups, not stones.
12. Given P, Then the line names D4 and D5 first and ends "Groups also in atari: you 1, White 1."; no space before the suffix in zh-CN.

### F4 — "Nothing urgent" while a learner group is in atari
13. Given a hint with no point (pass) and at least one learner group with one liberty (with danger hints on or off), Then the line is `coach.hint.passAtari`, no hint is spent and no marker is added.
14. Given a pass hint and no learner group in atari (White groups may be), Then `coach.hint.pass` as today.

### F6 — Pinyin in zh-CN
15. Given zh-CN on either board, Then `coach.you.selfAtari_one/_other` contain no "qì" (no `coach.*` or `game9.*` zh-CN value contains a tone-marked letter). en/fr are unchanged.

### Regression and lock-in
16. If S = 13×13 only: Given a 9×9 game, Then markers, lines, keys and card height (96) are exactly as before this item. (F6 applies to both in either case.)
17. If S = both: 9×9 changes only as in AC 1–14; rings, danger diamonds, atari sentences, hint point and allowances are unchanged. Lesson bot games are unchanged in both cases.
18. Given P on 13×13, Then D4 and M1 have solid rouge rings, K10 a dashed green ring, and D5, N1, K9 their diamonds, all at once.
19. Given P, Then labels are D4/D5 and K10/K9 style (column after H is J), and the groups order is D4, M1, K10.
20. Given the bot is thinking or atari hints are off, Then no rings, danger diamonds or atari line (as today).
21. Given Challenge with 3 hints, When a pointed hint shows, Then 2 remain; Easy/Normal have no count.

## 4. Copy (no pinyin in zh-CN)
| Key | zh-CN | en | fr |
|---|---|---|---|
| `coach.hint.at` (new) | 下在 {{point}}。{{reason}} | Try {{point}}. {{reason}} | Jouez en {{point}}. {{reason}} |
| `coach.hint.passAtari` (new) | 被叫吃的子暂时没有好办法救。如果棋下完了，可以弃权。 | No good way to save your stones in atari. If the game is over, you can pass. | Pas de bon moyen de sauver vos pierres en atari. Si la partie est finie, passez. |
| `game9.atari.more.you` (new) | 另有 {{you}} 块黑棋被叫吃。 | Also in atari: {{you}} of your groups. | Aussi en atari : {{you}} de vos groupes. |
| `game9.atari.more.bot` (new) | 另有 {{bot}} 块白棋被叫吃。 | Also in atari: {{bot}} of White's groups. | Aussi en atari : {{bot}} des groupes blancs. |
| `game9.atari.more.both` (new) | 另外，黑 {{you}} 块、白 {{bot}} 块也被叫吃。 | Groups also in atari: you {{you}}, White {{bot}}. | Groupes aussi en atari : vous {{you}}, Blanc {{bot}}. |
| `game9.atari.more` | delete | delete | delete |
| `coach.you.selfAtari_one` | 小心：你 {{point}} 的子只剩一口气。 | unchanged | unchanged |
| `coach.you.selfAtari_other` | 小心：你 {{point}} 的棋只剩一口气。 | unchanged | unchanged |

## 5. Layout (360×740, playing)
```
┌ top bar 52 ─────────────────┐
│ status 56 (+8 gap)          │
│ board 328                   │
│ ┌ note card 96 → 128 ─────┐ │  ● atari line (up to 4 lines)
│ └─────────────────────────┘ │  ● hint / note (up to 2 lines)
│ (spacer 40)                 │
│ [ Hint    ] [ Take back   ] │  48 (≥ 44)
│ [ Pass    ] [ ...         ] │  48 + 16 bottom
└─────────────────────────────┘
Hint point:  outer outline ◇ around filled ◆
```

## 6. Accessibility
22. Given a hint, Then its card text (which names the point) is announced once: Android by the existing live region, iOS by `announceForAccessibility`.
23. Given a screen reader on the hint point, Then its label includes `board.a11y.highlight.hint` ("提示" / "hint" / "indice"), in place of "marked point" for the hint diamond; a danger diamond there keeps its own label.

## 7. Game design notes
No new lesson, exercise, star, sound or animation. Difficulty and hint policy are unchanged. No 3-failures rule applies here.

## 8. Test notes
- Unit: suffix key choice (AC 11); pass vs passAtari with an injected pass hint (do not rely on the scorer to pass); card height formula at the three sizes.
- Component: P, P1, P2 with the hint injected in session state, so tests do not depend on `scoreMoves`; marker test ids and lines.
- Web at 360×740, zh-CN/en/fr: P with a hint, and the longest case (two 3-stone-plus groups, both suffix counts).

## 9. Out of scope
- F5: "This saves your group" can be wrong after a long forced sequence (13×13 6 of 228, 9×9 12 of 113). It comes from the scorer, not the board size; possible follow-up.
- Hint search or scoring, bot, handicap, unlock, review on 13×13, a Hint button with "Confirm each move", new notes.

## 10. Open questions for the PO
1. F1–F4 on 13×13 only, or both boards? **Default: both.** Same code, same bugs (F1 29 % of 9×9 turns, F3 5.4 %), and one path is simpler to test. (F6 is a zh-CN string fix for both.)
2. Hint marker: outline around the diamond, or only a new colour? **Default: outline** (visible without colour vision).
3. F5 now? **Default: no**; add it to the backlog. A softer sentence would still not be provably true.

## 11. PO decisions (2026-12-29)
Spec approved with the fixes on **both boards** (S = 9×9 and 13×13, so AC 17 applies and AC 16 does not). The defaults of
questions 2 and 3 stand: outline marker; F5 goes to the backlog.

## 12. Developer deviations
- **AC 5, "next touch or move, as today":** today a touch clears only the coaching notes; the hint stays until a move, a pass or a
  take-back. That behaviour is kept, so the outline goes with the hint at the next move, not at the touch.
- **§4, fr copy:** the space before ":" in the three `game9.atari.more.*` strings is a non-breaking space (the app's French typography rule).
