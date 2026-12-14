// Beginner bots (pure TS; specs docs/specs/M4-bot-capture-go.md §6, docs/specs/M6-bot-levels.md §6). No React, timers, clock or
// global randomness: randomness comes only from the injected Rng, so games replay from their seed.
export { chooseMove, level2, level3 } from './choose';
export {
  MAX_PLAY_ON,
  MAX_PLIES_13,
  MAX_PLIES_9,
  botIsAhead,
  maxPliesFor,
  opponentJustPassed,
  passAfterOpponentPass,
  playOnStreak,
} from './board9';
export {
  DEAD_PLAYOUTS,
  DEAD_PLAYOUT_PLIES,
  DEAD_RATE,
  deadPlayoutPlies,
  deadStonesOf,
  judgeDeadMarks,
  judgeGroups,
  proposeDead,
  type DeadDispute,
  type DeadMarksJudgement,
  type GroupJudgement,
  type GroupStatus,
} from './deadStones';
export { isOwnEye } from './eyes';
export { OPENING_EMPTY_POINTS, openingEmptyPoints } from './heuristic';
export {
  OPENING_MOVES,
  OPENING_MOVES_13,
  PASS_BELOW,
  SETTLED_REGION_MAX,
  SETTLED_REGION_MAX_13,
  openingMoves,
  playableMoves,
  settledRegionMax,
  scoreMoves,
  settledOwners,
  type MoveKind,
  type ScoredMove,
} from './level2';
export {
  EXPAND_AT,
  MCTS_MAX_PLIES_13,
  MCTS_MAX_PLIES_9,
  MCTS_PLAYOUTS_13,
  MCTS_PLAYOUTS_9,
  PRIOR_VISITS,
  RAVE_K,
  SETTLED_OWNERSHIP,
  TACTIC_NODES,
  UCT_C,
  WIDEN_BASE,
  level3Search,
  mctsBudget,
  type Level3Search,
  type MctsBudget,
  type RootChild,
  type SearchTuning,
} from './level3';
export {
  MC_CANDIDATES,
  MC_MAX_PLIES,
  MC_MAX_PLIES_13,
  MC_PLAYOUTS,
  MC_PLAYOUTS_13,
  MC_PLAYOUTS_PER_CANDIDATE,
  MC_PLAYOUTS_PER_CANDIDATE_13,
  MC_PRIOR_WEIGHT,
  MC_TEMPERATURE,
  MC_TEMPERATURE_13,
  level3FlatSearch,
  mcBudget,
  mcTemperature,
  softmaxPick,
  type CandidateValue,
  type FlatSearch,
  type McBudget,
  type McTuning,
} from './level3Flat';
export { createRng, deriveSeed, type Rng } from './rng';
export { winRate } from './playout';
export { exposedStones } from './analysis';
export type { BotChoice, BotLevel, BotOptions, BotReason } from './types';
export {
  botRng,
  captureGoStatus,
  playCaptureGo,
  referencePlayout,
  type CaptureGoConfig,
  type CaptureGoRules,
  type CaptureGoStatus,
  type Player,
  type PlayoutResult,
} from './captureGo';
export {
  FORCED_CAPTURE_MAX_NODES,
  defenderReplies,
  forcedCapture,
  judgeAttack,
  winningMoves,
  type AttackJudgement,
  type AttackReply,
  type CaptureProblem,
  type CaptureSearch,
  type WinningMoves,
} from './forcedCapture';
