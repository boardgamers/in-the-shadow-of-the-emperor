/**
 * Shared helpers for writing game log entries, so every phase phrases
 * players, nobles and counts the same way.
 */

import type { Aristocrat, ElectorateState, GameData, GamePhase } from './types.js';

/**
 * Log timestamps come from BGS (EngineContext.now), never from the wall clock,
 * so the same inputs always produce the same state. init/move/dropPlayer set
 * the clock for the duration of one synchronous call; without a context
 * (tests, replays) entries get timestamp 0.
 */
let clockNow = 0;

export interface ClockContext {
  now?: number;
}

export function logTime(): number {
  return clockNow;
}

export function withClock<T>(context: ClockContext | undefined, run: () => T): T {
  const previous = clockNow;
  clockNow = typeof context?.now === 'number' && Number.isFinite(context.now) ? context.now : 0;
  try {
    return run();
  } finally {
    clockNow = previous;
  }
}

/** Deterministic, unique piece id ("knight-2-17") from a counter stored in the state. */
export function nextPieceId(data: GameData, prefix: string): string {
  data.pieceCounter = (data.pieceCounter ?? 0) + 1;
  return `${prefix}-${data.pieceCounter}`;
}

export function addLog(
  data: GameData,
  phase: GamePhase,
  message: string,
  player?: number,
  extra: { kind?: 'header' } = {}
): void {
  data.log.push({
    round: data.round,
    phase,
    ...(player !== undefined ? { player } : {}),
    message,
    timestamp: logTime(),
    ...extra
  });
}

const PHASE_TITLES: Partial<Record<GamePhase, string>> = {
  phase_1_income: 'Phase I: Income',
  phase_2_aging: 'Phase II: Aging',
  phase_3_descendants: 'Phase III: Descendants',
  phase_4_actions: 'Phase IV: Actions',
  phase_5_new_electors: 'Phase V: New Electors',
  phase_6_elect_emperor: 'Phase VI: Imperial Election',
  phase_7_emperor_action: 'Phase VII: Emperor Action'
};

/**
 * Logs a phase divider once per round and phase. Safe to call every time
 * the engine re-enters a phase (e.g. after a player decision).
 */
export function logPhaseStart(data: GameData, phase: GamePhase, detail?: string): void {
  const title = PHASE_TITLES[phase];
  if (!title) return;
  const alreadyLogged = data.log.some(entry =>
    entry.kind === 'header' && entry.round === data.round && entry.phase === phase && entry.message.startsWith(title)
  );
  if (alreadyLogged) return;
  addLog(data, phase, detail ? `${title}. ${detail}` : `${title}.`, undefined, { kind: 'header' });
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** "Baron" or "Couple". */
export function nobleKind(noble: Pick<Aristocrat, 'side'>): string {
  return noble.side === 'couple' ? 'Couple' : 'Baron';
}

/** "25-year-old Baron". */
export function describeNoble(noble: Pick<Aristocrat, 'side' | 'age'>): string {
  return `${noble.age}-year-old ${nobleKind(noble)}`;
}

/** "Sapphire's 25-year-old Baron" or "their 25-year-old Baron" when the owner is the actor. */
export function ownedNoble(data: GameData, noble: Aristocrat, actor?: number): string {
  const owner = noble.player === actor ? 'their' : `${data.players[noble.player]?.name ?? 'Unknown'}'s`;
  return `${owner} ${describeNoble(noble)}`;
}

/** "their own" when the actor owns the knight, otherwise "Gold's". */
export function knightOwner(data: GameData, owner: number, actor: number): string {
  return owner === actor ? 'their own' : `${data.players[owner]?.name ?? 'Unknown'}'s`;
}

/** Joins names as "A", "A and B" or "A, B and C". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Explains why a player with the most power cannot fill an elector seat.
 */
export function noEligibleElectorReason(electorate: ElectorateState, player: number, data: GameData): string {
  const name = data.players[player].name;
  const ownNobles = electorate.aristocratSpaces.filter((piece): piece is Aristocrat =>
    piece !== null && 'side' in piece && piece.player === player
  );
  if (electorate.category === 'spiritual' && ownNobles.length > 0) {
    return `an archbishop must be an unmarried Baron and ${name} has only Couples there`;
  }
  return `${name} has no aristocrat there (only knights or cities)`;
}

/** Final or interim standings, best first, with shared ranks for ties. */
export function standings(data: GameData): string {
  const sorted = [...data.players].sort((a, b) => b.victoryPoints - a.victoryPoints || a.id - b.id);
  let rank = 0;
  let previous: number | undefined;
  return sorted.map((player, index) => {
    if (player.victoryPoints !== previous) rank = index + 1;
    previous = player.victoryPoints;
    return `${rank}. ${player.name} ${player.victoryPoints} VP`;
  }).join(', ');
}
