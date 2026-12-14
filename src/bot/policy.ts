// The playout policy of the tree-search Challenge (spec docs/specs/M6c-challenge-bot-mcts.md §4.3)
// on the mutable playout board. It replaces "50 % capture, else uniform" only for level 3: the
// review's `winRate` and the dead-stone playouts keep `PlayoutBoard.randomMove`, so Easy, Normal
// and the coach do not change. Pure: the Rng is injected.
import { PlayoutBoard } from './playout';

const EMPTY = 0;

/** (a) Answer an atari the opponent's last move made on the mover's group, with this chance. */
export const POLICY_ANSWER_ATARI = 0.9;
/** (b) Take a capture when one exists, with this chance. */
export const POLICY_CAPTURE = 0.9;
/** (c) Extend an own group that is in atari (anywhere), with this chance. */
export const POLICY_ESCAPE = 0.9;

/** What a move would do, read without playing it. */
export interface MoveShape {
  /** Opponent stones the move captures. */
  captures: number;
  /** Liberties of the played stone's group after the move, counted up to 3 (captures ignored). */
  liberties: number;
  /** Stones in the played stone's group after the move. */
  stones: number;
  /** An adjacent own group had one liberty before the move. */
  savesAtari: boolean;
  /** An adjacent opponent group gets one liberty (atari) from the move. */
  givesAtari: boolean;
}

/** The playout board with the level-3 policy and the last move remembered. */
export class PolicyBoard extends PlayoutBoard {
  /** The cell of the last move, -1 after a pass or at the start. */
  last = -1;
  /** The cell of the move before the last one, -1 when none. */
  last2 = -1;
  private readonly found: Int16Array;
  private readonly captures: Int16Array;
  /**
   * One stone of every group that may be in atari: a group only loses liberties when a stone is
   * played next to it, so `play` adds the neighbours of each move and the scan drops stale ones.
   */
  private readonly ataris: Int16Array;
  private atariCount = 0;
  private readonly libList: Int16Array;

  constructor(size: number) {
    super(size);
    this.found = new Int16Array(this.count);
    this.captures = new Int16Array(this.count);
    this.ataris = new Int16Array(this.count * 2);
    this.libList = new Int16Array(4);
  }

  /**
   * Makes this board a copy of `source`. (No `super` calls in this class: the Babel helper behind
   * them costs more than the playout move itself.)
   */
  copyPolicy(source: PlayoutBoard): void {
    this.copyFrom(source);
    this.last = source instanceof PolicyBoard ? source.last : -1;
    this.last2 = source instanceof PolicyBoard ? source.last2 : -1;
    if (source instanceof PolicyBoard) {
      this.ataris.set(source.ataris.subarray(0, source.atariCount));
      this.atariCount = source.atariCount;
    } else {
      this.findAllAtaris();
    }
  }

  /** Plays a legal move for `toPlay` and keeps the last moves and atari groups up to date. */
  move(cell: number): number {
    const captured = this.play(cell);
    this.last2 = this.last;
    this.last = cell;
    this.noteAtari(cell);
    const { adj, cells } = this;
    for (let k = cell * 4, end = k + 4; k < end; k++) {
      const n = adj[k];
      if (n >= 0 && cells[n] !== EMPTY) this.noteAtari(n);
    }
    return captured;
  }

  passMove(): void {
    this.pass();
    this.last2 = this.last;
    this.last = -1;
  }

  /** Remembers the group on `cell` when it has one liberty. */
  private noteAtari(cell: number): void {
    if (this.atariCount >= this.ataris.length) this.compactAtaris();
    if (this.atariCount < this.ataris.length && this.libertiesOf(cell, this.libList, 2) === 1) {
      this.ataris[this.atariCount++] = cell;
    }
  }

  /** Every group in atari on the board (a full scan, for a board set up from a state). */
  findAllAtaris(): void {
    this.atariCount = 0;
    for (let c = 0; c < this.count; c++) if (this.cells[c] !== EMPTY) this.noteAtari(c);
    this.compactAtaris();
  }

  /** Drops stones that are gone or whose group no longer has one liberty. */
  private compactAtaris(): void {
    let kept = 0;
    for (let i = 0; i < this.atariCount; i++) {
      const c = this.ataris[i];
      if (this.cells[c] !== EMPTY && this.libertiesOf(c, this.libList, 2) === 1) {
        this.ataris[kept++] = c;
      }
    }
    this.atariCount = kept;
  }

  /** The liberties of the group on `cell`, up to `limit`, written into `out`; returns how many. */
  libertiesOf(cell: number, out: Int16Array, limit: number): number {
    const color = this.cells[cell];
    const m = ++this.mark;
    const { cells, adj, stamp, stack } = this;
    let sp = 0;
    stack[sp++] = cell;
    stamp[cell] = m;
    let libs = 0;
    while (sp > 0) {
      const c = stack[--sp];
      for (let k = c * 4, end = k + 4; k < end; k++) {
        const n = adj[k];
        if (n < 0 || stamp[n] === m) continue;
        const v = cells[n];
        if (v === EMPTY) {
          stamp[n] = m;
          out[libs++] = n;
          if (libs >= limit) return libs;
        } else if (v === color) {
          stamp[n] = m;
          stack[sp++] = n;
        }
      }
    }
    return libs;
  }

  /** Stones in the group on `cell`. */
  groupSize(cell: number): number {
    const color = this.cells[cell];
    const m = ++this.mark;
    const { cells, adj, stamp, stack } = this;
    let sp = 0;
    stack[sp++] = cell;
    stamp[cell] = m;
    let size = 0;
    while (sp > 0) {
      const c = stack[--sp];
      size++;
      for (let k = c * 4, end = k + 4; k < end; k++) {
        const n = adj[k];
        if (n >= 0 && stamp[n] !== m && cells[n] === color) {
          stamp[n] = m;
          stack[sp++] = n;
        }
      }
    }
    return size;
  }

  /** Reads what `toPlay` playing the empty `cell` would do (the board is not changed). */
  shapeOf(cell: number): MoveShape {
    const color = this.toPlay;
    const { cells, adj } = this;
    let captures = 0;
    let savesAtari = false;
    let givesAtari = false;
    const lib = this.libList;
    for (let k = cell * 4, end = k + 4; k < end; k++) {
      const n = adj[k];
      if (n < 0) continue;
      const v = cells[n];
      if (v === EMPTY || v === color) {
        if (v === color && this.libertiesOf(n, lib, 2) === 1) savesAtari = true;
        continue;
      }
      const libs = this.libertiesOf(n, lib, 3);
      if (libs === 1) captures += this.groupSizeOnce(n, k, cell);
      else if (libs === 2) givesAtari = true;
    }
    // Liberties and stones of the merged group, the played cell itself excluded.
    const m = ++this.mark;
    const { stamp, stack } = this;
    stamp[cell] = m;
    let libs = 0;
    let stones = 1;
    let sp = 0;
    for (let k = cell * 4, end = k + 4; k < end; k++) {
      const n = adj[k];
      if (n < 0 || stamp[n] === m) continue;
      if (cells[n] === EMPTY) {
        stamp[n] = m;
        libs++;
      } else if (cells[n] === color) {
        stamp[n] = m;
        stack[sp++] = n;
      }
    }
    while (sp > 0) {
      const c = stack[--sp];
      stones++;
      for (let k = c * 4, end = k + 4; k < end; k++) {
        const n = adj[k];
        if (n < 0 || stamp[n] === m) continue;
        if (cells[n] === EMPTY) {
          stamp[n] = m;
          libs++;
        } else if (cells[n] === color) {
          stamp[n] = m;
          stack[sp++] = n;
        }
      }
    }
    return { captures, liberties: Math.min(libs, 3), stones, savesAtari, givesAtari };
  }

  /**
   * Size of the opponent group on `n`, counted once per move even when it touches `cell` on
   * several sides (only the first adjacency slot `k` that reaches it counts).
   */
  private groupSizeOnce(n: number, k: number, cell: number): number {
    const { adj, cells } = this;
    for (let j = cell * 4; j < k; j++) {
      const other = adj[j];
      if (other >= 0 && cells[other] === cells[n] && this.sameGroup(other, n)) return 0;
    }
    return this.groupSize(n);
  }

  private sameGroup(a: number, b: number): boolean {
    this.groupSize(a);
    return this.stamp[b] === this.mark;
  }

  /** A self-atari of two or more stones that captures nothing (§4.3 e, §4.4). */
  isBadSelfAtari(cell: number): boolean {
    const own = this.toPlay;
    const { adj, cells, stamp, stack } = this;
    let empty = 0;
    let friends = false;
    for (let k = cell * 4, end = k + 4; k < end; k++) {
      const n = adj[k];
      if (n < 0) continue;
      if (cells[n] === EMPTY) {
        // Two empty neighbours always leave two liberties.
        if (++empty >= 2) return false;
      } else if (cells[n] === own) friends = true;
    }
    // A lone stone is never a "bad" self-atari (throw-ins are fine).
    if (!friends) return false;
    const lib = this.libList;
    for (let k = cell * 4, end = k + 4; k < end; k++) {
      const n = adj[k];
      if (n >= 0 && cells[n] !== EMPTY && cells[n] !== own && this.libertiesOf(n, lib, 2) === 1) {
        return false; // it captures
      }
    }
    // Liberties of the merged group, the played cell excluded: stop at 2.
    const m = ++this.mark;
    stamp[cell] = m;
    let libs = 0;
    let sp = 0;
    for (let k = cell * 4, end = k + 4; k < end; k++) {
      const n = adj[k];
      if (n < 0 || stamp[n] === m) continue;
      stamp[n] = m;
      if (cells[n] === EMPTY) libs++;
      else if (cells[n] === own) stack[sp++] = n;
    }
    while (sp > 0) {
      const c = stack[--sp];
      for (let k = c * 4, end = k + 4; k < end; k++) {
        const n = adj[k];
        if (n < 0 || stamp[n] === m) continue;
        if (cells[n] === EMPTY) {
          stamp[n] = m;
          if (++libs >= 2) return false;
        } else if (cells[n] === own) {
          stamp[n] = m;
          stack[sp++] = n;
        }
      }
    }
    return libs <= 1;
  }

  /** Adds to `out` the moves that rescue the own group on `cell` when it is in atari. */
  private rescues(cell: number, out: Int16Array, found: number): number {
    const lib = this.libList;
    if (this.libertiesOf(cell, lib, 2) !== 1) return found;
    const liberty = lib[0];
    if (this.isLegal(liberty) && this.shapeOf(liberty).liberties >= 2) {
      found = addOnce(out, found, liberty);
    }
    // Capturing an adjacent opponent group in atari also rescues it.
    const color = this.cells[cell];
    const m = ++this.mark;
    const { adj, cells, stamp, stack } = this;
    const members: number[] = [];
    let sp = 0;
    stack[sp++] = cell;
    stamp[cell] = m;
    while (sp > 0) {
      const c = stack[--sp];
      members.push(c);
      for (let k = c * 4, end = k + 4; k < end; k++) {
        const n = adj[k];
        if (n >= 0 && stamp[n] !== m && cells[n] === color) {
          stamp[n] = m;
          stack[sp++] = n;
        }
      }
    }
    for (const c of members) {
      for (let k = c * 4, end = k + 4; k < end; k++) {
        const n = adj[k];
        if (n < 0 || cells[n] === EMPTY || cells[n] === color) continue;
        if (this.libertiesOf(n, lib, 2) === 1 && lib[0] !== this.ko) {
          found = addOnce(out, found, lib[0]);
        }
      }
    }
    return found;
  }

  /**
   * (a) Rescues of own groups in atari next to the last move (extend to ≥ 2 liberties or capture
   * a neighbour in atari), written into `found`.
   */
  private answersToAtari(): number {
    const last = this.last;
    if (last < 0) return 0;
    const own = this.toPlay;
    const { adj, cells } = this;
    let found = 0;
    for (let k = last * 4, end = k + 4; k < end; k++) {
      const n = adj[k];
      if (n >= 0 && cells[n] === own) found = this.rescues(n, this.found, found);
    }
    return found;
  }

  /**
   * (b) The last liberty of every opponent group in atari goes to `captures`, (c) extensions of
   * own groups in atari that reach ≥ 2 liberties to `found` (from the remembered atari groups).
   */
  private scanAtari(counts: { escape: number; capture: number }): void {
    this.compactAtaris();
    const own = this.toPlay;
    const lib = this.libList;
    for (let i = 0; i < this.atariCount; i++) {
      const c = this.ataris[i];
      this.libertiesOf(c, lib, 1);
      const liberty = lib[0];
      if (this.cells[c] !== own) {
        if (liberty !== this.ko) counts.capture = addOnce(this.captures, counts.capture, liberty);
      } else if (this.isLegal(liberty) && this.shapeOf(liberty).liberties >= 2) {
        counts.escape = addOnce(this.found, counts.escape, liberty);
      }
    }
  }

  /**
   * The policy move for `toPlay` (§4.3), each step with chance 0.9: (a) answer an atari the last
   * move made, (b) capture, (c) extend an own group out of atari; else (e) a random legal point
   * that is not an own eye or a bad self-atari. -1 = pass.
   */
  policyMove(rng: () => number): number {
    if (this.last >= 0) {
      const n = this.answersToAtari();
      if (n > 0 && rng() < POLICY_ANSWER_ATARI) {
        return this.found[Math.min(n - 1, Math.floor(rng() * n))];
      }
    }
    const counts = { escape: 0, capture: 0 };
    this.scanAtari(counts);
    if (counts.capture > 0 && rng() < POLICY_CAPTURE) {
      return this.captures[Math.min(counts.capture - 1, Math.floor(rng() * counts.capture))];
    }
    if (counts.escape > 0 && rng() < POLICY_ESCAPE) {
      return this.found[Math.min(counts.escape - 1, Math.floor(rng() * counts.escape))];
    }
    return this.randomPolicyMove(rng);
  }

  /**
   * (e) A random legal point that is not an own eye and not a bad self-atari: one random start,
   * then the first such point in board order from there (wrapping), so a move costs one draw.
   */
  private randomPolicyMove(rng: () => number): number {
    const { cells, count } = this;
    const start = Math.min(count - 1, Math.floor(rng() * count));
    for (let i = 0; i < count; i++) {
      let cell = start + i;
      if (cell >= count) cell -= count;
      if (cells[cell] !== EMPTY) continue;
      if (!this.isOwnEye(cell, this.toPlay) && this.isLegal(cell) && !this.isBadSelfAtari(cell)) {
        return cell;
      }
    }
    return -1;
  }

  /** Plays policy moves until two passes in a row or `maxPlies` plies on this board. */
  policyPlayout(rng: () => number, maxPlies: number, record?: (cell: number) => void): void {
    while (this.plies < maxPlies && this.passes < 2) {
      const cell = this.policyMove(rng);
      if (cell < 0) this.passMove();
      else {
        this.move(cell);
        record?.(cell);
      }
    }
  }

  /**
   * The area result like `areaDifference`, and the owner of every point added into `owners`
   * (+1 Black stone or territory, -1 White, 0 neutral).
   */
  areaWithOwners(komi: number, owners: Int8Array): number {
    const { cells, adj, seen, stack } = this;
    const scan = ++this.seenMark;
    const region = this.found;
    let black = 0;
    let white = 0;
    for (let start = 0; start < this.count; start++) {
      const v = cells[start];
      if (v === 1) {
        black++;
        owners[start] = 1;
      } else if (v === 2) {
        white++;
        owners[start] = -1;
      }
      if (v !== EMPTY || seen[start] === scan) continue;
      let sp = 0;
      stack[sp++] = start;
      seen[start] = scan;
      let size = 0;
      let borders = 0;
      while (sp > 0) {
        const c = stack[--sp];
        region[size++] = c;
        for (let k = c * 4, end = k + 4; k < end; k++) {
          const n = adj[k];
          if (n < 0) continue;
          const w = cells[n];
          if (w === EMPTY) {
            if (seen[n] !== scan) {
              seen[n] = scan;
              stack[sp++] = n;
            }
          } else {
            borders |= w;
          }
        }
      }
      const owner = borders === 1 ? 1 : borders === 2 ? -1 : 0;
      if (owner === 1) black += size;
      else if (owner === -1) white += size;
      for (let i = 0; i < size; i++) owners[region[i]] = owner;
    }
    return black - white - komi;
  }
}

function addOnce(out: Int16Array, found: number, cell: number): number {
  for (let i = 0; i < found; i++) if (out[i] === cell) return found;
  out[found] = cell;
  return found + 1;
}
