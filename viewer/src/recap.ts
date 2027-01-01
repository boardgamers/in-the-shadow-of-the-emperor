/**
 * Board state diffing, live-move callout descriptions, and "Since my last turn"
 * play-by-play frame builder for In the Shadow of the Emperor.
 */

import { replay } from '../../engine/src/index.js';
import type { SoundCue } from './audio.js';
import { getPhaseTitle } from './constants.js';
import { localizeChronicleMessage, t } from './i18n.js';
import type { Aristocrat, ElectorateId, GameData, GameLogItem, GamePhase } from './types.js';

export interface FloatingBadge {
  regionId: string;
  text: string;
  tone: 'gold' | 'green' | 'red' | 'pink';
}

export interface MovedPieceDiff {
  pieceId: string;
  fromRegionId: string;
  toRegionId: string;
}

export interface AgedPieceDiff {
  regionId: string;
  delta: number; // +10 (aged) or -10 (rejuvenated)
}

export interface BoardStateDiff {
  changedRegions: string[];
  addedRegions: string[];
  movedPieces: MovedPieceDiff[];
  agedPieces: AgedPieceDiff[];
  marriedRegions: string[];
  floatingBadges: FloatingBadge[];
}

export interface RecapFrame {
  id: string;
  moveIndex: number;
  round: number;
  phase: GamePhase;
  player?: number;
  icon: string;
  title: string;
  lines: string[];
  state: GameData;
  diff: BoardStateDiff;
  sound: SoundCue;
  /** True for automated multi-phase summaries (Elections, Electors, Aging, Income). */
  isPhaseEvent: boolean;
}

export interface LiveTransitionSummary {
  icon: string;
  player?: number;
  title: string;
  lines: string[];
  diff: BoardStateDiff;
  sound: SoundCue;
}

interface PieceLocation {
  id: string;
  regionId: string;
  kind: 'aristocrat' | 'knight' | 'city';
  player: number | 'empire';
  side?: 'baron' | 'couple';
  age?: number;
}

const ELECTORATE_IDS: ElectorateId[] = [
  'trier',
  'koln',
  'mainz',
  'rhein',
  'saxony',
  'brandenburg',
  'bohemia'
];

function collectPieces(data: GameData): Map<string, PieceLocation> {
  const byRegion = new Map<string, PieceLocation>();

  if (data.emperorNoble) {
    byRegion.set('throne', {
      id: data.emperorNoble.id,
      regionId: 'throne',
      kind: 'aristocrat',
      player: data.emperorNoble.player,
      side: data.emperorNoble.side,
      age: data.emperorNoble.age
    });
  }

  for (const eId of ELECTORATE_IDS) {
    const e = data.electorates[eId];
    if (!e || e.isClosed) continue;

    if (e.elector) {
      byRegion.set(`${eId}-elector`, {
        id: e.elector.id,
        regionId: `${eId}-elector`,
        kind: 'aristocrat',
        player: e.elector.player,
        side: e.elector.side,
        age: e.elector.age
      });
    }
    if (e.grayEminence) {
      byRegion.set(`${eId}-privilege`, {
        id: e.grayEminence.id,
        regionId: `${eId}-privilege`,
        kind: 'aristocrat',
        player: e.grayEminence.player,
        side: e.grayEminence.side,
        age: e.grayEminence.age
      });
    }
    e.aristocratSpaces.forEach((piece, idx) => {
      if (!piece) return;
      const regionId = `${eId}-aristocrat-${idx + 1}`;
      if ('side' in piece) {
        const noble = piece as Aristocrat;
        byRegion.set(regionId, {
          id: noble.id,
          regionId,
          kind: 'aristocrat',
          player: noble.player,
          side: noble.side,
          age: noble.age
        });
      } else {
        byRegion.set(regionId, {
          id: piece.id,
          regionId,
          kind: 'knight',
          player: piece.player
        });
      }
    });
    e.citySpaces.forEach((c, idx) => {
      if (!c) return;
      const regionId = `${eId}-city-${idx + 1}`;
      byRegion.set(regionId, {
        id: c.id,
        regionId,
        kind: 'city',
        player: c.player
      });
    });
    e.castleSpaces.forEach((k, idx) => {
      if (!k) return;
      const regionId = `${eId}-castle-${idx + 1}`;
      byRegion.set(regionId, {
        id: k.id,
        regionId,
        kind: 'knight',
        player: k.player
      });
    });
  }

  return byRegion;
}

export function diffBoardStates(before: GameData, after: GameData): BoardStateDiff {
  const beforeByRegion = collectPieces(before);
  const afterByRegion = collectPieces(after);

  const beforeById = new Map<string, PieceLocation>();
  for (const loc of beforeByRegion.values()) beforeById.set(loc.id, loc);

  const afterById = new Map<string, PieceLocation>();
  for (const loc of afterByRegion.values()) afterById.set(loc.id, loc);

  const changedSet = new Set<string>();
  const addedRegions: string[] = [];
  const movedPieces: MovedPieceDiff[] = [];
  const agedPieces: AgedPieceDiff[] = [];
  const marriedRegions: string[] = [];
  const floatingBadges: FloatingBadge[] = [];

  for (const [regionId, afterLoc] of afterByRegion.entries()) {
    const prevAtRegion = beforeByRegion.get(regionId);
    const prevById = beforeById.get(afterLoc.id);

    if (!prevById) {
      // Newly spawned piece from supply
      changedSet.add(regionId);
      addedRegions.push(regionId);
      if (afterLoc.kind === 'city') {
        floatingBadges.push({ regionId, text: '🏰', tone: 'gold' });
      }
    } else if (prevById.regionId !== regionId) {
      // Piece moved from another space
      changedSet.add(regionId);
      changedSet.add(prevById.regionId);
      movedPieces.push({
        pieceId: afterLoc.id,
        fromRegionId: prevById.regionId,
        toRegionId: regionId
      });
      if (regionId.endsWith('-elector')) {
        const isMainz = regionId.startsWith('mainz-');
        floatingBadges.push({
          regionId,
          text: isMainz ? `👑 +3` : `👑 +2`,
          tone: 'gold'
        });
      } else if (regionId === 'throne') {
        floatingBadges.push({ regionId, text: '👑', tone: 'gold' });
      }
    } else if (prevAtRegion && prevAtRegion.id === afterLoc.id) {
      // Same piece in same space: check age / marriage flip
      if (afterLoc.age !== undefined && prevAtRegion.age !== undefined && afterLoc.age !== prevAtRegion.age) {
        changedSet.add(regionId);
        const delta = afterLoc.age - prevAtRegion.age;
        agedPieces.push({ regionId, delta });
        floatingBadges.push({
          regionId,
          text: delta > 0 ? `+${delta}` : `${delta}`,
          tone: delta > 0 ? 'red' : 'green'
        });
      }
      if (afterLoc.side === 'couple' && prevAtRegion.side === 'baron') {
        changedSet.add(regionId);
        marriedRegions.push(regionId);
        floatingBadges.push({ regionId, text: '💍', tone: 'pink' });
      }
    }
  }

  // Pieces that vanished (died at 45, Doctor kill, or knight pushed to supply)
  for (const [regionId, beforeLoc] of beforeByRegion.entries()) {
    if (!afterById.has(beforeLoc.id)) {
      changedSet.add(regionId);
      if (beforeLoc.kind === 'aristocrat') {
        floatingBadges.push({ regionId, text: '☠', tone: 'red' });
      } else if (beforeLoc.kind === 'knight') {
        floatingBadges.push({ regionId, text: '↩', tone: 'red' });
      }
    }
  }

  return {
    changedRegions: Array.from(changedSet),
    addedRegions,
    movedPieces,
    agedPieces,
    marriedRegions,
    floatingBadges
  };
}

export function emptyDiff(): BoardStateDiff {
  return {
    changedRegions: [],
    addedRegions: [],
    movedPieces: [],
    agedPieces: [],
    marriedRegions: [],
    floatingBadges: []
  };
}

/** Whether these logs include a noble killed by the Doctor (card, Köln privilege or Trier replay). */
function hasDoctorKill(logs: GameLogItem[]): boolean {
  return logs.some((l) => /used Doctor\b.*already 45 and died/.test(l.message));
}

export function inferSoundCue(logs: GameLogItem[], diff: BoardStateDiff, phase: GamePhase): SoundCue {
  if (hasDoctorKill(logs)) return 'scream';
  const joined = logs.map((l) => l.message.toLowerCase()).join(' ');
  if (phase === 'phase_6_elect_emperor') {
    if (joined.includes('wins the election') || joined.includes('keeps the throne') || joined.includes('remained emperor')) {
      return 'election';
    }
    if (joined.includes('secret ballot')) return 'vote';
    return 'election';
  }
  if (phase === 'phase_2_aging' || joined.includes('died of old age')) {
    return 'aging';
  }
  if (phase === 'phase_5_new_electors' || joined.includes('becomes elector') || joined.includes('elector seat')) {
    return 'elector';
  }
  if (phase === 'phase_1_income' || joined.includes('received') && joined.includes('thalers') || joined.includes('convent')) {
    return 'coin';
  }
  if (joined.includes('married') || joined.includes('accepted:') || joined.includes('offered her in marriage')) {
    return 'marriage';
  }
  if (joined.includes('doctor') && diff.floatingBadges.some((b) => b.tone === 'green')) {
    return 'heal';
  }
  if (joined.includes('doctor')) return 'aging';
  if (joined.includes('city') || joined.includes('ordinance')) return 'city';
  if (joined.includes('knight') || joined.includes('pushed')) return 'knight';
  if (joined.includes('passed')) return 'pass';
  return 'place';
}

function phaseIcon(phase: GamePhase): string {
  return getPhaseTitle(phase).icon;
}

function regionsMentionedInLogs(logs: GameLogItem[]): string[] {
  const found = new Set<string>();
  const nameToId: [RegExp, ElectorateId][] = [
    [/\bTrier\b/i, 'trier'],
    [/\bK[öo]ln\b/i, 'koln'],
    [/\bMainz\b/i, 'mainz'],
    [/\bRhein\b/i, 'rhein'],
    [/\bSaxony\b/i, 'saxony'],
    [/\bBrandenburg\b/i, 'brandenburg'],
    [/\bBohemia\b/i, 'bohemia']
  ];
  for (const item of logs) {
    if (item.electorateId) {
      found.add(`${item.electorateId}-elector`);
    }
    if (/\b(Emperor|Throne|election|Votes:)\b/i.test(item.message)) {
      found.add('throne');
    }
    for (const [re, id] of nameToId) {
      if (re.test(item.message)) {
        found.add(`${id}-elector`);
      }
    }
  }
  return Array.from(found);
}

/**
 * Produces a concise live callout + board diff + sound cue for an incoming live state transition.
 */
export function describeLiveTransition(before: GameData, after: GameData): LiveTransitionSummary | null {
  const newLogs = after.log.slice(before.log.length).filter((item) => item.kind !== 'header');
  const diff = diffBoardStates(before, after);
  if (newLogs.length === 0 && diff.changedRegions.length === 0) return null;

  // Prefer the most dramatic phase if multiple phases resolved automatically
  const priorityPhases: GamePhase[] = [
    'phase_6_elect_emperor',
    'phase_2_aging',
    'phase_5_new_electors',
    'phase_7_emperor_action',
    'phase_3_descendants',
    'phase_4_actions',
    'phase_1_income',
    'manual_setup'
  ];

  const phasesPresent = new Set(newLogs.map((l) => l.phase));
  const primaryPhase =
    priorityPhases.find((p) => phasesPresent.has(p)) ?? newLogs[newLogs.length - 1]?.phase ?? after.phase;

  const phaseLogs = newLogs.filter((l) => l.phase === primaryPhase);
  const relevantLogs = phaseLogs.length > 0 ? phaseLogs : newLogs;
  const lines = relevantLogs.slice(0, 3).map((l) => localizeChronicleMessage(l.message));
  const actor = relevantLogs[0]?.player;

  return {
    icon: phaseIcon(primaryPhase),
    player: actor,
    title: getPhaseTitle(primaryPhase).title,
    lines,
    diff,
    // A Doctor kill may also end the round, making a later phase the primary one
    sound: hasDoctorKill(newLogs) ? 'scream' : inferSoundCue(relevantLogs, diff, primaryPhase)
  };
}

/**
 * Finds the move index range `[startIndex, endIndex]` representing events since
 * `viewerSeat`'s last move (or the most recent round / up to 10 moves for spectators).
 */
export function findSinceLastTurnRange(
  data: GameData,
  viewerSeat?: number
): { startIndex: number; endIndex: number } | null {
  const history = data.history;
  if (!Array.isArray(history) || history.length === 0) return null;
  if (!data.initMeta && !data.scenarioBase) return null;

  const endIndex = history.length;

  if (viewerSeat !== undefined) {
    let lastOwnIdx = -1;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].kind === 'move' && history[i].player === viewerSeat) {
        lastOwnIdx = i;
        break;
      }
    }
    if (lastOwnIdx >= 0) {
      // If viewer was the very last mover AND triggered automatic phase transitions
      // (e.g. passed and triggered Phase V/VI/Aging), still allow replaying that last move!
      const startIndex = lastOwnIdx < endIndex - 1 ? lastOwnIdx + 1 : lastOwnIdx;
      if (startIndex < endIndex) {
        // Avoid offering recap for a single trivial own action with no subsequent events
        if (lastOwnIdx === endIndex - 1) {
          const entry = history[lastOwnIdx];
          const isPassOrVote =
            entry.kind === 'move' &&
            (entry.move.type === 'pass_action_phase' || entry.move.type === 'cast_vote');
          if (!isPassOrVote) return null;
        }
        return { startIndex, endIndex };
      }
      return null;
    }
  }

  // Spectator or player who hasn't moved yet: replay up to the last 10 moves
  const startIndex = Math.max(0, endIndex - 10);
  return startIndex < endIndex ? { startIndex, endIndex } : null;
}

/**
 * Builds step-by-step Play-by-Play Recap frames across move range `[startIndex, endIndex]`.
 * Automatically splits multi-phase automatic resolutions (New Electors, Imperial Election,
 * Emperor's Reward, Income, Aging) into their own readable play-by-play frames!
 */
export function buildRecapFrames(
  liveState: GameData,
  startIndex: number,
  endIndex: number
): RecapFrame[] {
  const history = liveState.history;
  if (!Array.isArray(history) || (!liveState.initMeta && !liveState.scenarioBase)) {
    return [];
  }

  const safeStart = Math.max(0, Math.min(history.length, startIndex));
  const safeEnd = Math.max(safeStart, Math.min(history.length, endIndex));
  if (safeStart >= safeEnd) return [];

  const frames: RecapFrame[] = [];
  let prevState: GameData;
  try {
    prevState = replay(liveState, { to: safeStart });
  } catch {
    return [];
  }

  for (let i = safeStart; i < safeEnd; i++) {
    const entry = history[i];
    // Never leak hidden votes during ongoing Phase VI
    if (
      entry.kind === 'move' &&
      entry.move.type === 'cast_vote' &&
      (entry.move.vote as string) === 'hidden'
    ) {
      break;
    }

    let nextState: GameData;
    try {
      nextState = replay(liveState, { to: i + 1 });
    } catch {
      break;
    }

    const rawNewLogs = nextState.log.slice(prevState.log.length);
    const nonHeaderLogs = rawNewLogs.filter((l) => l.kind !== 'header');
    const fullDiff = diffBoardStates(prevState, nextState);

    // Group contiguous non-header logs by phase to detect automatic multi-phase chains
    const phaseBlocks: { phase: GamePhase; round: number; logs: GameLogItem[] }[] = [];
    for (const item of nonHeaderLogs) {
      const last = phaseBlocks[phaseBlocks.length - 1];
      if (last && last.phase === item.phase && last.round === item.round) {
        last.logs.push(item);
      } else {
        phaseBlocks.push({ phase: item.phase, round: item.round, logs: [item] });
      }
    }

    const multiPhase = phaseBlocks.length > 1;
    if (!multiPhase) {
      const phase = phaseBlocks[0]?.phase ?? entry.phase;
      const round = phaseBlocks[0]?.round ?? entry.round;
      const lines =
        nonHeaderLogs.length > 0
          ? nonHeaderLogs.map((l) => localizeChronicleMessage(l.message))
          : [localizeChronicleMessage(entry.summary)];

      frames.push({
        id: `m-${i + 1}`,
        moveIndex: i + 1,
        round,
        phase,
        player: entry.player,
        icon: phaseIcon(phase),
        title: `${t('recap.roundShort', { round })} · ${getPhaseTitle(phase).title}`,
        lines,
        state: nextState,
        diff: fullDiff,
        sound: inferSoundCue(nonHeaderLogs, fullDiff, phase),
        isPhaseEvent: false
      });
    } else {
      // Multi-phase automatic chain! Emit dedicated play-by-play frames for each phase block.
      phaseBlocks.forEach((block, blockIdx) => {
        const isLastBlock = blockIdx === phaseBlocks.length - 1;
        const isAutomatedPhase =
          block.phase === 'phase_5_new_electors' ||
          block.phase === 'phase_6_elect_emperor' ||
          block.phase === 'phase_7_emperor_action' ||
          block.phase === 'phase_1_income' ||
          block.phase === 'phase_2_aging';

        // Skip trivial "passed." opening line when immediately followed by dramatic Phase V/VI/Aging frames
        if (
          blockIdx === 0 &&
          block.phase === 'phase_4_actions' &&
          block.logs.length === 1 &&
          block.logs[0].message.endsWith('passed.')
        ) {
          return;
        }

        const mentioned = regionsMentionedInLogs(block.logs);
        const blockDiff: BoardStateDiff = isLastBlock
          ? fullDiff
          : {
              changedRegions: mentioned.length > 0 ? mentioned : fullDiff.changedRegions,
              addedRegions: [],
              movedPieces: [],
              agedPieces: block.phase === 'phase_2_aging' ? fullDiff.agedPieces : [],
              marriedRegions: [],
              floatingBadges:
                block.phase === 'phase_2_aging'
                  ? fullDiff.floatingBadges.filter((b) => b.text === '☠' || b.text.startsWith('+'))
                  : block.phase === 'phase_5_new_electors'
                    ? fullDiff.floatingBadges.filter((b) => b.text.startsWith('👑'))
                    : []
            };

        frames.push({
          id: `m-${i + 1}-b-${blockIdx}`,
          moveIndex: i + 1,
          round: block.round,
          phase: block.phase,
          player: block.logs.length === 1 ? block.logs[0].player : undefined,
          icon: phaseIcon(block.phase),
          title: `${t('recap.roundShort', { round: block.round })} · ${getPhaseTitle(block.phase).title}`,
          lines: block.logs.map((l) => localizeChronicleMessage(l.message)),
          state: isLastBlock || isAutomatedPhase ? nextState : prevState,
          diff: blockDiff,
          sound: inferSoundCue(block.logs, blockDiff, block.phase),
          isPhaseEvent: isAutomatedPhase
        });
      });
    }

    prevState = nextState;
  }

  return frames;
}
