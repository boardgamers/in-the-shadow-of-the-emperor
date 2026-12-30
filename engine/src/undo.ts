/**
 * Same-seat consecutive move undo, live updates, and monotonic time increments
 * for Boardgamers.space.
 *
 * When a player stays the sole active seat after a move (e.g. Phase IV once all
 * opponents have passed, or back-to-back choices in Phase V/VI/VII), the move is
 * held in `_pendingMoves` with a pre-move snapshot in `_undo` and flagged via
 * `isLiveUpdate(data) === true`.
 *
 * - `logLength(data)` stays anchored to committed `data.history.length` so
 *   published incremental log indices never shrink.
 * - `timeIncrements(data)` tracks earned increments via a monotonic high-water
 *   mark (`_maxMoveDepth`), so undoing and trying another move never re-awards
 *   `timePerMove`.
 * - Undoing pops `_undo` and `_pendingMoves`, keeping saved history strictly
 *   bounded regardless of how many times a player undoes/redoes.
 * - Once the turn hands off to another player (or ends), `commitPending` flushes
 *   `_pendingMoves` into `data.history` and clears `_undo` / `_liveUpdate`.
 */

import type { GameData, HistoryEntry, UndoSnapshot } from './types.js';

const MAX_IN_TURN_UNDO = 64;

const TRANSIENT_KEYS = new Set<string>([
  '_undo',
  '_pendingMoves',
  'history',
  'log',
  '_timeIncrements',
  '_maxMoveDepth',
  '_liveUpdate',
  '_canUndoPlayer'
]);

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function moveDepth(data: GameData): number {
  return data._moveDepth ?? (Array.isArray(data.history) ? data.history.length : 0);
}

/**
 * Returns whether the current saved state is a mid-turn live update (holding
 * tentative same-seat moves in `_pendingMoves` without publishing a turn summary).
 */
export function isLiveUpdate(data: GameData): boolean {
  return data._liveUpdate === true;
}

/**
 * Returns each player's cumulative count of earned `timePerMove` increments.
 * Monotonically non-decreasing: undoing and re-playing at the same move depth
 * keeps the count unchanged so players can never farm extra clock time.
 */
export function timeIncrements(data: GameData): number[] {
  if (Array.isArray(data._timeIncrements) && data._timeIncrements.length === data.players.length) {
    return [...data._timeIncrements];
  }
  return data.players.map(() => 0);
}

/**
 * Whether `player` can currently undo their last same-seat consecutive move.
 */
export function canUndoInTurn(data: GameData, player: number): boolean {
  if (!data || data.phase === 'game_ended' || data.cancelled) return false;
  if (!Number.isInteger(player) || player < 0 || player >= data.players.length) return false;
  if (data.players[player]?.dropped) return false;
  return data._undo?.at(-1)?.player === player;
}

/**
 * Flushes any pending same-seat moves into committed `data.history` and clears
 * transient undo state (mutating `data` in place).
 */
export function commitPending(data: GameData): GameData {
  if (!Array.isArray(data.history)) {
    data.history = [];
  }
  if (Array.isArray(data._pendingMoves) && data._pendingMoves.length > 0) {
    data.history.push(...data._pendingMoves);
  }
  delete data._pendingMoves;
  delete data._undo;
  if (data._maxMoveDepth !== undefined) {
    data._moveDepth = data._maxMoveDepth;
  }
  delete data._liveUpdate;
  return data;
}

/**
 * Records a completed move into either `_pendingMoves` (reversible same-seat
 * continuation) or committed `history` (turn handoff / end / non-reversible).
 * Mutates `after` in place and returns it.
 */
export function recordMoveForUndo(
  before: GameData,
  after: GameData,
  entry: HistoryEntry,
  player: number,
  samePlayer: boolean
): GameData {
  const prevDepth = moveDepth(before);
  const prevMax = before._maxMoveDepth ?? prevDepth;
  const nextDepth = prevDepth + 1;

  after._moveDepth = nextDepth;
  after._maxMoveDepth = Math.max(prevMax, nextDepth);
  after._timeIncrements = timeIncrements(before);
  if (nextDepth > prevMax) {
    after._timeIncrements[player] = (after._timeIncrements[player] ?? 0) + 1;
  }

  after.history = Array.isArray(before.history) ? [...before.history] : [];
  after._pendingMoves = [...(before._pendingMoves ?? []), entry];

  const isSecretVote =
    (before.phase === 'phase_6_elect_emperor' && before.pendingDecision?.type === 'secret_vote') ||
    (entry.kind === 'move' && entry.move.type === 'cast_vote');

  const reversible =
    samePlayer &&
    before.round === after.round &&
    before.phase === after.phase &&
    after.phase !== 'game_ended' &&
    !after.cancelled &&
    !isSecretVote;

  if (!reversible) {
    return commitPending(after);
  }

  const snapshotState: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(before)) {
    if (!TRANSIENT_KEYS.has(key)) {
      snapshotState[key] = deepClone(val);
    }
  }
  snapshotState._moveDepth = prevDepth;

  const priorUndo = before._undo?.at(-1)?.player === player ? before._undo : [];
  const nextSnapshot: UndoSnapshot = {
    player,
    logLength: before.log.length,
    state: snapshotState
  };

  after._undo = [...priorUndo.slice(-(MAX_IN_TURN_UNDO - 1)), nextSnapshot];
  after._liveUpdate = true;
  return after;
}

/**
 * Reverts the last reversible same-seat move for `player` in place without
 * mutating committed `history` or decreasing `timeIncrements`.
 */
export function applyInTurnUndo(data: GameData, player: number): GameData {
  if (!canUndoInTurn(data, player)) {
    throw new Error('No reversible move is available to undo.');
  }

  const undoStack = data._undo!;
  const entry = undoStack[undoStack.length - 1];
  const savedHistory = Array.isArray(data.history) ? data.history : [];
  const savedLog = data.log.slice(0, entry.logLength);
  const savedPending = (data._pendingMoves ?? []).slice(0, -1);
  const savedUndo = undoStack.slice(0, -1);
  const savedTimeIncrements = timeIncrements(data);
  const savedMaxMoveDepth = data._maxMoveDepth;
  const savedPlayerMeta = data.players.map((p) => ({ name: p.name, dropped: p.dropped }));

  const restored = deepClone(entry.state);

  // Replace non-transient keys on `data` in place
  for (const key of Object.keys(data)) {
    if (!TRANSIENT_KEYS.has(key)) {
      delete (data as unknown as Record<string, unknown>)[key];
    }
  }
  Object.assign(data, restored);

  // Preserve current player names / drop flags
  data.players.forEach((p, idx) => {
    const meta = savedPlayerMeta[idx];
    if (meta) {
      p.name = meta.name;
      if (meta.dropped !== undefined) p.dropped = meta.dropped;
    }
  });

  data.history = savedHistory;
  data.log = savedLog;
  data._pendingMoves = savedPending.length > 0 ? savedPending : undefined;
  data._undo = savedUndo.length > 0 ? savedUndo : undefined;
  data._timeIncrements = savedTimeIncrements;
  data._maxMoveDepth = savedMaxMoveDepth;
  data._liveUpdate = true;

  return data;
}
