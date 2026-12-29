# Roadmap

One checkbox ≈ one Claude Code session ≈ one PR. Paste the suggested prompt into a new session.

## M0 — Project setup
- [x] Scaffold Expo + TS app, expo-router, ESLint/Prettier, Jest, folder layout from CLAUDE.md
  > Prompt: "Scaffold the project per CLAUDE.md and docs/TECH_STACK.md. Add npm scripts lint, typecheck, test. Add a GitHub Actions workflow running them on PRs. Open a PR."
- [x] GitHub Actions CI (lint, typecheck, test)

## M1 — Rules engine (`src/engine`)
- [x] Board model, coordinates, ASCII board helper for tests
- [x] Groups & liberties
- [x] Move legality: occupied, suicide, simple ko; captures
- [x] Move facts after each move (captures, atari, liberties) — needed by M3 feedback and M7 tutor
- [x] Pass / game end, Chinese area scoring + komi
  > Prompt: "Implement <item> in src/engine test-first, using ASCII boards in tests. No React imports."

## M2 — Board UI (`src/board`)
- [x] `<GoBoard size stones onPlay highlights markers/>` with SVG, star points, coordinates
- [x] Touch preview + commit, last-move marker, capture animation, stone sound
- [x] Verify on web via `npx expo start --web` + Playwright screenshot at 360×740

## M3 — Lesson framework
- [x] Lesson JSON schema + validator + loader
- [x] Explanation player (step-through boards with text)
- [x] Exercise runners: tap-point, play-move, choice, count
- [x] Progress store (stars, unlocks) — AsyncStorage behind an adapter; MMKV at the EAS build (M6)
- [x] Home / unit map screen

## M4 — Content units 1–6 (through 吃子棋 Capture Go)
- [x] Units 1–5 content (zh + en + fr)
- [x] Beginner bot v1 (heuristic) + Capture Go mini-game

## M5 — Units 7–14
- [x] Ko, forbidden points, ladders (nets deferred)
- [x] SGF import for problem sets (moved from M1)
- [x] Eyes, life & death (`sequence` runner for tsumego)
- [x] Sequence v2: search-judged `sequence` runner (several correct moves) + ladder play-along
- [x] Territory & counting exercises (Units 12–14: territory, counting, end of game)

## M6 — Full games & release
- [x] Bot levels 1–3 for 9×9 (Monte-Carlo playouts for level 3)
  - End-of-game count (PO, 2026-10-21): after two passes 弃权, the learner marks dead stones (reuse the
    `mark` dead runner from Unit 14), the bot agrees or disputes, then a count screen like Unit 13
    (stones + territory, komi, winner) via `score()`.
  - Learner can end the game (PO, 2026-10-21): "Count now" (asks the bot to pass, then the same count
    screen) and Resign 认输 (other side wins, no count; optionally show the would-be score as a learning aid).
- [x] Game coaching for 9×9: move notes from engine facts, 提示 hint button, post-game review of key moments
- [x] Beginner-friendly 9×9: handicap 让子, take-back 悔棋, danger rings (atari 叫吃), softer Easy
- [x] Settings, onboarding, accessibility pass
- [x] EAS Build, Play internal testing (Android first; Apple later — PO 2026-10-24)

---

# Backlog (after MVP)

## M6b — 13×13 games (after the EAS Build item)
The next board after 9×9 (PO 2026-10-24). 19×19 comes later: it needs board zoom and a stronger bot.
- [x] 13×13 game vs the bot: size picker, komi, handicap star points for 13×13, game screen sized for a phone
      (tap help: preview stone, maybe a magnifier; tap targets per CLAUDE.md rule 7).
- [x] Bot levels, dead-stone count and review tuned for 13×13 (speed per move on a phone; win-rate targets like M6).
- [x] Coaching notes and danger rings checked on the bigger board. Spec `docs/specs/M6b-13x13-coaching.md`.

## M6c — Stronger Challenge bot (PO 2026-11-19, after user tests: too easy, silly moves, loses groups)
- [x] Challenge (level 3) as MCTS (UCT + RAVE, progressive widening, atari-aware playouts, ladder check) for 9×9 and 13×13:
      sensible beginner wins < 10 %, ≈ 1 s/move on a phone, Easy/Normal unchanged. Spec `docs/specs/M6c-challenge-bot-mcts.md`.

## Small follow-ups
- [ ] Hint wording: "This saves your group" is sometimes untrue when White can still capture through a long sequence
      (13×13 6 of 228 save hints, 9×9 12 of 113; `docs/specs/M6b-13x13-coaching.md` §9). Must not change bot strength.

## M7 — AI tutor 问老师 "Ask the teacher" (needs a small backend)
Optional button on exercises and finished games that explains *why* a move was good or bad.
- [ ] Engine "facts" API: `describePosition(state, move)` returns structured facts (groups, liberties,
      atari, captures, illegal-move reason, missed capture/escape point). Pure TS, unit-tested. Useful offline too.
- [ ] Server function (Supabase Edge Function or Cloudflare Worker) holding the Claude API key.
      The key is **never** shipped in the app.
- [ ] Auth + per-user rate limit / daily quota; log token usage.
- [ ] Prompt: "patient Go teacher", answer in the user's language, short (≤ 3 sentences),
      use only the provided engine facts, never invent board analysis.
- [ ] App UI: "问老师" button, loading state, graceful offline message, report-bad-answer button.
- [ ] Eval set: ~50 positions with expected key points; check answers mention the right facts.

## M8 — Accounts & sync (optional)
- [ ] Supabase auth; sync progress across devices
- [ ] Post-game review: engine finds the biggest mistakes, AI tutor explains them
- [ ] Play online vs friends (9×9)

## M9 — Monetisation: free download + one-time unlock (PO 2026-11-01, not started)
The app is published as **Free** on Play (Free → Paid can't be changed later, and Free apps can sell in-app products).
- [ ] Spec (product-designer): what stays free vs. what the unlock opens, soft paywall screen, i18n zh-CN/en/fr.
- [ ] Google Play Billing via `expo-iap` / `react-native-iap` (or RevenueCat if the PO accepts a third-party service);
      one non-consumable product (e.g. `full_unlock`), acknowledged on the device within 3 days, entitlement cached in MMKV.
      No server receipt check in v1 (CLAUDE.md rule 9).
- [ ] "Restore purchase" in Settings; offline, refund/revoked and existing-progress behaviour.
- [ ] Web / Expo Go fallback (no paywall or dev unlock) so web checks and tests keep working.
- [ ] PO Play Console steps: payments profile, upload a build with the billing permission, create the product and price,
      licence testers; testable only from a Play testing track. Update privacy page / App content if needed.
