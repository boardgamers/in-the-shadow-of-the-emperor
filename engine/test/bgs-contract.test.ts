import { describe, it, expect } from 'vitest';
import { inspectEngine } from '@boardgamers/protocol/engine';
import * as engine from '../src/index.js';
import {
  init,
  move,
  moveAI,
  ended,
  cancelled,
  scores,
  round,
  currentPlayer,
  dropPlayer,
  logLength,
  logSlice,
  stripSecret,
  setPlayerMetaData,
  playerColors,
  replay,
  canUndoMove,
  canUndoInTurn,
  isLiveUpdate,
  timeIncrements,
  canLaunchAnalysisMode,
  createAnalysis,
  createAnalysisScenario,
  type GameData
} from '../src/index.js';

function playWithAI(
  playerCount: number,
  seed: string,
  options: Record<string, unknown> = {},
  maxSteps = 2000
): GameData {
  let data = init(playerCount, [], options, seed, 0, { now: 1_700_000_000_000 });
  let steps = 0;
  while (!ended(data) && steps < maxSteps) {
    const active = currentPlayer(data);
    expect(active).toBeDefined();
    const seat = Array.isArray(active) ? active[0] : active!;
    data = moveAI(data, seat, { now: 1_700_000_000_000 + (steps + 1) * 1000 });
    steps++;
  }
  return data;
}

function advanceToRound(data: GameData, targetRound: number, maxSteps = 500): GameData {
  let steps = 0;
  while (!ended(data) && round(data) < targetRound && steps < maxSteps) {
    const active = currentPlayer(data);
    if (active === undefined) break;
    const seat = Array.isArray(active) ? active[0] : active;
    data = moveAI(data, seat, { now: 1_700_000_000_000 + (steps + 1) * 1000 });
    steps++;
  }
  return data;
}

/** Creates a 4-player game state paused in Phase VI secret_vote where players 2 and 3 must vote. */
function makeSecretVoteState(seed: string): GameData {
  const data = init(4, [], {}, seed);
  // Advance to Phase IV, make seat 0 Emperor and seat 1 Rival, give seats 2 & 3 Electors so both vote
  data.emperorPlayer = 0;
  data.rivalPlayer = null;
  for (const e of Object.values(data.electorates)) {
    e.isClosed = false;
    e.elector = null;
    e.grayEminence = null;
    e.aristocratSpaces = e.aristocratSpaces.map(() => null);
    e.castleSpaces = e.castleSpaces.map(() => null);
    e.citySpaces = e.citySpaces.map(() => null);
  }
  data.electorates.trier.elector = { id: 'e-0', player: 0, side: 'baron', age: 25 };
  data.electorates.koln.elector = { id: 'e-1', player: 1, side: 'baron', age: 25 };
  data.electorates.rhein.elector = { id: 'e-2', player: 2, side: 'baron', age: 25 };
  data.electorates.saxony.elector = { id: 'e-3', player: 3, side: 'baron', age: 25 };

  data.activePlayerIndex = 0;
  for (const p of data.players) {
    p.hasPassedActionPhase = false;
    p.actionCardsInPlay = [];
    p.actionCardsUsedThisRound = [];
    p.vote = null;
  }

  // Seat 0 passes, seat 1 takes Rival (auto-passes), seat 2 passes, seat 3 passes -> enters Phase VI secret_vote
  move(data, { type: 'pass_action_phase' }, 0);
  move(data, { type: 'buy_action_card', cardId: 'rival' }, 1);
  move(data, { type: 'pass_action_phase' }, 2);
  move(data, { type: 'pass_action_phase' }, 3);

  expect(data.phase).toBe('phase_6_elect_emperor');
  expect(data.pendingDecision?.type).toBe('secret_vote');
  expect(data.pendingDecision?.activePlayers).toEqual([2, 3]);
  return data;
}

describe('BGS Protocol Contract (inspectEngine)', () => {
  it('passes inspectEngine with 100% required coverage and expected optional exports', () => {
    const report = inspectEngine(engine);

    expect(report.compatible).toBe(true);
    expect(report.required.percent).toBe(100);
    expect(report.required.missing).toEqual([]);
    expect(report.required.completed).toBe(report.required.total);

    const expectedOptional = [
      'moveAI',
      'setPlayerMetaData',
      'playerColors',
      'round',
      'cancelled',
      'stripSecret',
      'replay',
      'canLaunchAnalysisMode',
      'createAnalysis',
      'createAnalysisScenario'
    ] as const;
    for (const method of expectedOptional) {
      expect(report.optional.missing).not.toContain(method);
    }
    expect(report.optional.completed).toBeGreaterThanOrEqual(expectedOptional.length);
  });
});

describe('setPlayerMetaData and playerColors', () => {
  it('updates player names, initial setup logs, and preserves names on replay', () => {
    const data = init(3, [], {}, 'meta-seed', 0, { now: 1000 });
    setPlayerMetaData(data, 0, { name: 'Alice' });
    setPlayerMetaData(data, 1, { name: 'Bob' });
    setPlayerMetaData(data, 2, { name: '   ' }); // ignored

    expect(data.players[0].name).toBe('Alice');
    expect(data.players[1].name).toBe('Bob');
    expect(data.players[2].name.length).toBeGreaterThan(0);
    expect(data.initMeta?.playerNames).toEqual({ 0: 'Alice', 1: 'Bob' });

    const emperorName = data.players[data.emperorPlayer].name;
    expect(data.log[0].message).toContain(emperorName);

    const active = currentPlayer(data) as number;
    move(data, { type: 'pass_action_phase' }, active, { now: 2000 });

    const replayed = replay(data);
    expect(replayed.players.map(p => p.name)).toEqual(data.players.map(p => p.name));
    expect(JSON.stringify(replayed)).toBe(JSON.stringify(data));
  });

  it('returns valid hex colors in seat order matching player colors', () => {
    const data = init(4, [], {}, 'colors-seed');
    const colors = playerColors(data);
    expect(colors).toHaveLength(4);
    const validHex = new Set(['#c0392b', '#2980b9', '#d4ac0d', '#27ae60']);
    for (const hex of colors) {
      expect(validHex.has(hex)).toBe(true);
    }
    expect(new Set(colors).size).toBe(4);
  });
});

describe('cancelled and robust dropPlayer', () => {
  it('cancels the game when a player drops during manual_setup', () => {
    const data = init(3, [], { setupMode: 'manual' }, 'drop-manual');
    expect(data.phase).toBe('manual_setup');
    expect(cancelled(data)).toBe(false);

    dropPlayer(data, 1);

    expect(cancelled(data)).toBe(true);
    expect(ended(data)).toBe(true);
    expect(currentPlayer(data)).toBeUndefined();
    expect(data.pendingDecision).toBeNull();
    expect(data.players[1].dropped).toBe(true);
  });

  it('cancels the game when a player drops during Round 1', () => {
    const data = init(4, [], {}, 'drop-round-1');
    expect(round(data)).toBe(1);

    dropPlayer(data, 2);

    expect(cancelled(data)).toBe(true);
    expect(ended(data)).toBe(true);
    expect(currentPlayer(data)).toBeUndefined();
    expect(data.pendingDecision).toBeNull();
  });

  it('is idempotent on repeat drops and on ended/cancelled games', () => {
    const data = init(4, [], {}, 'drop-idempotent');
    dropPlayer(data, 0);
    const snapshot = JSON.stringify(data);
    const lenBefore = logLength(data);

    dropPlayer(data, 0);
    dropPlayer(data, 1);

    expect(logLength(data)).toBe(lenBefore);
    expect(JSON.stringify(data)).toBe(snapshot);
  });

  it('continues cleanly in Round 2+ when >= 2 active players remain and finishes without stalling', () => {
    let data = init(4, [], {}, 'drop-late-continue', 0, { now: 1000 });
    data = advanceToRound(data, 2);
    expect(round(data)).toBe(2);
    expect(ended(data)).toBe(false);

    const dropSeat = data.emperorPlayer;
    dropPlayer(data, dropSeat, { now: 500_000 });

    expect(cancelled(data)).toBe(false);
    expect(ended(data)).toBe(false);
    expect(data.players[dropSeat].dropped).toBe(true);
    expect(data.emperorPlayer).not.toBe(dropSeat);

    // Ensure dropped player never receives a turn and game finishes cleanly
    let steps = 0;
    while (!ended(data) && steps < 1500) {
      const active = currentPlayer(data);
      expect(active).toBeDefined();
      const activeList = Array.isArray(active) ? active : [active!];
      expect(activeList).not.toContain(dropSeat);
      data = moveAI(data, activeList[0], { now: 600_000 + steps * 1000 });
      steps++;
    }

    expect(ended(data)).toBe(true);
    expect(cancelled(data)).toBe(false);
    expect(round(data)).toBe(5);
    expect(currentPlayer(data)).toBeUndefined();

    // Replay matches the entire game including the late drop
    const replayed = replay(data);
    expect(JSON.stringify(replayed)).toBe(JSON.stringify(data));
  });

  it('cancels when drops in Round 2+ leave fewer than 2 active players', () => {
    let data = init(3, [], {}, 'drop-below-two');
    data = advanceToRound(data, 2);
    expect(round(data)).toBe(2);

    dropPlayer(data, 0);
    expect(cancelled(data)).toBe(false);
    expect(ended(data)).toBe(false);

    dropPlayer(data, 1);
    expect(cancelled(data)).toBe(true);
    expect(ended(data)).toBe(true);
    expect(currentPlayer(data)).toBeUndefined();
  });

  it('auto-declines a pending marriage offer if the respondent drops in Round 2+', () => {
    const data = init(3, [], {}, 'drop-marriage');
    data.round = 2;
    data.phase = 'phase_3_descendants';
    data.emperorPlayer = 0;
    data.activePlayerIndex = 0;
    const thalersBefore = data.players[0].thalers;
    data.pendingDecision = {
      type: 'marriage_offer',
      activePlayers: [1],
      data: {
        step: 'respond',
        proposingPlayer: 0,
        targetPlayer: 1,
        electorate: 'saxony',
        spaceIndex: 0
      }
    };

    dropPlayer(data, 1);

    expect(cancelled(data)).toBe(false);
    expect(ended(data)).toBe(false);
    expect(data.players[0].thalers).toBe(Math.min(12, thalersBefore + 1));
    expect(currentPlayer(data)).toBeDefined();
    expect(currentPlayer(data)).not.toBe(1);
  });

  it('replay preserves cancellation boundary accurately before and at the drop', () => {
    const data = init(3, [], {}, 'drop-replay-boundary');
    const first = currentPlayer(data) as number;
    move(data, { type: 'pass_action_phase' }, first);
    const second = currentPlayer(data) as number;
    move(data, { type: 'pass_action_phase' }, second);
    dropPlayer(data, first);

    expect(logLength(data)).toBe(3);
    expect(cancelled(data)).toBe(true);
    expect(ended(data)).toBe(true);

    const beforeDrop = replay(data, { to: 2 });
    expect(logLength(beforeDrop)).toBe(2);
    expect(cancelled(beforeDrop)).toBe(false);
    expect(ended(beforeDrop)).toBe(false);

    const atDrop = replay(data, { to: 3 });
    expect(logLength(atDrop)).toBe(3);
    expect(cancelled(atDrop)).toBe(true);
    expect(ended(atDrop)).toBe(true);
    expect(JSON.stringify(atDrop)).toBe(JSON.stringify(data));
  });
});

describe('replay, logLength, logSlice, and stripSecret', () => {
  it('replays deterministically at every step 0..N with logLength(pos) === to', () => {
    let data = init(3, [], {}, 'replay-every-step', 0, { now: 10_000 });
    setPlayerMetaData(data, 0, { name: 'EmperorA' });
    setPlayerMetaData(data, 1, { name: 'DukeB' });

    for (let i = 0; i < 20 && !ended(data); i++) {
      const active = currentPlayer(data);
      const seat = Array.isArray(active) ? active[0] : active!;
      data = moveAI(data, seat, { now: 10_000 + (i + 1) * 500 });
    }

    const total = logLength(data);
    expect(total).toBe(20);

    for (let to = 0; to <= total; to++) {
      const pos = replay(data, { to });
      expect(logLength(pos)).toBe(to);
    }

    const fullA = replay(data);
    const fullB = replay(data, { to: total });
    expect(JSON.stringify(fullA)).toBe(JSON.stringify(data));
    expect(JSON.stringify(fullB)).toBe(JSON.stringify(data));
  });

  it('logSlice uses inclusive end and stripSecret redacts unrevealed votes without changing length', () => {
    const data = makeSecretVoteState('secret-slice-seed');
    // Player 2 votes for rival; player 3 has not voted yet
    move(data, { type: 'cast_vote', vote: 'rival' }, 2);

    const total = logLength(data);
    expect(total).toBe(5);

    // Inclusive end: start=1, end=3 -> indices 1, 2, 3 (3 entries)
    const slice = logSlice(data, { player: 3, start: 1, end: 3 });
    expect(slice.log).toHaveLength(3);

    // Last entry is player 2's secret vote; player 3 must not see 'rival'
    const voteSlice = logSlice(data, { player: 3, start: total - 1, end: total - 1 });
    expect(voteSlice.log).toHaveLength(1);
    expect(voteSlice.log[0].text).toContain('secret ballot');
    expect(voteSlice.log[0].text.toLowerCase()).not.toContain('rival');

    // stripSecret for player 3 redacts player 2's vote & history entry without mutating original
    const strippedFor3 = stripSecret(data, 3);
    expect(strippedFor3.players[2].vote).toBeNull();
    expect(logLength(strippedFor3)).toBe(total);
    const lastEntry3 = strippedFor3.history![total - 1];
    expect(lastEntry3.kind).toBe('move');
    if (lastEntry3.kind === 'move') {
      expect((lastEntry3.move as any).vote).toBe('hidden');
      expect(lastEntry3.secret).toBe(true);
    }
    // Original state is untouched
    expect(data.players[2].vote).toBe('rival');

    // stripSecret for player 2 preserves player 2's own vote
    const strippedFor2 = stripSecret(data, 2);
    expect(strippedFor2.players[2].vote).toBe('rival');
    const lastEntry2 = strippedFor2.history![total - 1];
    if (lastEntry2.kind === 'move') {
      expect((lastEntry2.move as any).vote).toBe('rival');
    }

    // stripSecret for spectator (undefined) hides all votes
    const strippedSpectator = stripSecret(data);
    expect(strippedSpectator.players[2].vote).toBeNull();
  });
});

describe('Analysis Mode (canLaunchAnalysisMode, createAnalysis, createAnalysisScenario)', () => {
  it('enables analysis on active and finished games, disables on cancelled games', () => {
    const active = init(3, [], {}, 'analysis-active');
    expect(canLaunchAnalysisMode(active)).toBe(true);

    const finished = playWithAI(2, 'analysis-finished');
    expect(ended(finished)).toBe(true);
    expect(cancelled(finished)).toBe(false);
    expect(canLaunchAnalysisMode(finished)).toBe(true);

    const earlyDrop = init(3, [], {}, 'analysis-cancelled');
    dropPlayer(earlyDrop, 0);
    expect(cancelled(earlyDrop)).toBe(true);
    expect(canLaunchAnalysisMode(earlyDrop)).toBe(false);
    expect(() => createAnalysis(earlyDrop, { to: 0, sourceEnded: true })).toThrow();
    expect(() => createAnalysisScenario(earlyDrop, { player: 1, seed: 'new-seed' })).toThrow();
  });

  it('createAnalysis replays to exact move index and supports manual exploration', () => {
    const finished = playWithAI(3, 'analysis-replay');
    const mid = Math.floor(logLength(finished) / 2);

    const sandbox = createAnalysis(finished, { to: mid, sourceEnded: true });
    expect(logLength(sandbox)).toBe(mid);
    expect(ended(sandbox)).toBe(false);

    const active = currentPlayer(sandbox);
    const seat = Array.isArray(active) ? active[0] : active!;
    const afterMove = moveAI(sandbox, seat);
    expect(logLength(afterMove)).toBe(mid + 1);
  });

  it('createAnalysisScenario enforces strict privacy invariant for every seat and spectator', () => {
    // Build two games with DIFFERENT live seeds and DIFFERENT secret votes by player 2,
    // keeping everything visible to player 3 / spectator identical.
    const gameA = makeSecretVoteState('live-seed-alpha');
    const gameB = JSON.parse(JSON.stringify(gameA)) as GameData;
    gameB.seed = 'live-seed-beta';
    if (gameB.initMeta) gameB.initMeta.seed = 'live-seed-beta';

    // In gameA player 2 votes 'emperor'; in gameB player 2 votes 'rival'
    move(gameA, { type: 'cast_vote', vote: 'emperor' }, 2);
    move(gameB, { type: 'cast_vote', vote: 'rival' }, 2);

    const sourceASnapshot = JSON.stringify(gameA);

    // For seats 0, 1, 3 and spectator (undefined), scenarioA and scenarioB MUST be byte-for-byte identical!
    for (const viewerSeat of [0, 1, 3, undefined] as const) {
      const scenarioA = createAnalysisScenario(gameA, { player: viewerSeat, seed: 'analysis-seed-1' });
      const scenarioB = createAnalysisScenario(gameB, { player: viewerSeat, seed: 'analysis-seed-1' });

      expect(JSON.stringify(scenarioA)).toBe(JSON.stringify(scenarioB));
      expect(scenarioA.seed).toBe('analysis-seed-1');
      expect(scenarioA.initMeta?.seed).toBe('analysis-seed-1');
      expect(scenarioA.players[2].vote).toBeNull();
      expect(scenarioA.pendingDecision?.type).toBe('secret_vote');
      expect(scenarioA.pendingDecision?.activePlayers).toEqual([2, 3]);
      expect(logLength(scenarioA)).toBe(0);
    }

    // Source state must not have been mutated
    expect(JSON.stringify(gameA)).toBe(sourceASnapshot);

    // For player 2 themselves, their own cast vote IS visible
    const scenarioFor2A = createAnalysisScenario(gameA, { player: 2, seed: 'analysis-seed-1' });
    expect(scenarioFor2A.players[2].vote).toBe('emperor');
    expect(scenarioFor2A.pendingDecision?.activePlayers).toEqual([3]);

    // Manual moves work cleanly from the scenario, and replay works relative to scenarioBase
    const sandbox = createAnalysisScenario(gameA, { player: 3, seed: 'analysis-seed-play' });
    move(sandbox, { type: 'cast_vote', vote: 'rival' }, 2);
    expect(logLength(sandbox)).toBe(1);
    move(sandbox, { type: 'cast_vote', vote: 'rival' }, 3);
    expect(logLength(sandbox)).toBe(2);
    expect(sandbox.phase).not.toBe('phase_4_actions');

    const undone = replay(sandbox, { to: 1 });
    expect(logLength(undone)).toBe(1);
    expect(undone.players[2].vote).toBe('rival');
    expect(undone.players[3].vote).toBeNull();

    // Calling createAnalysisScenario again ("New scenario") on the saved starting scenario with a new seed
    const savedStart = createAnalysisScenario(gameA, { player: 3, seed: 'analysis-seed-first' });
    const reseeded = createAnalysisScenario(savedStart, { player: 3, seed: 'analysis-seed-second' });
    const directSecond = createAnalysisScenario(gameA, { player: 3, seed: 'analysis-seed-second' });
    expect(JSON.stringify(reseeded)).toBe(JSON.stringify(directSecond));
  });
});

describe('moveAI (deterministic full games)', () => {
  it.each([2, 3, 4])('plays a complete %i-player automatic-setup game to completion deterministically', playerCount => {
    const seed = `ai-auto-${playerCount}p`;
    const runA = playWithAI(playerCount, seed);
    const runB = playWithAI(playerCount, seed);

    expect(ended(runA)).toBe(true);
    expect(cancelled(runA)).toBe(false);
    expect(round(runA)).toBe(5);
    expect(currentPlayer(runA)).toBeUndefined();
    expect(scores(runA)).toHaveLength(playerCount);
    expect(JSON.stringify(runA)).toBe(JSON.stringify(runB));

    // Full replay matches final AI game state
    expect(JSON.stringify(replay(runA))).toBe(JSON.stringify(runA));
  });

  it.each([2, 3, 4])('plays a complete %i-player manual-setup game to completion deterministically', playerCount => {
    const seed = `ai-manual-${playerCount}p`;
    const runA = playWithAI(playerCount, seed, { setupMode: 'manual' });
    const runB = playWithAI(playerCount, seed, { setupMode: 'manual' });

    expect(ended(runA)).toBe(true);
    expect(cancelled(runA)).toBe(false);
    expect(round(runA)).toBe(5);
    expect(currentPlayer(runA)).toBeUndefined();
    expect(scores(runA)).toHaveLength(playerCount);
    expect(JSON.stringify(runA)).toBe(JSON.stringify(runB));

    // Full replay matches final manual-setup AI game state
    expect(JSON.stringify(replay(runA))).toBe(JSON.stringify(runA));
  });
});

describe('canUndoMove (BGS timed multiplayer handoff undo)', () => {
  it('allows undoing open-information moves and cleanly rewinds via replay', () => {
    const before = init(3, [], {}, 'undo-open-test');
    const actor = currentPlayer(before) as number;
    const beforeSnapshot = JSON.parse(JSON.stringify(before));
    const after = move(JSON.parse(JSON.stringify(before)), { type: 'pass_action_phase' }, actor);

    expect(canUndoMove(beforeSnapshot, after, actor)).toBe(true);
    expect(canUndoMove(beforeSnapshot, after, (actor + 1) % 3)).toBe(false);
    expect(canUndoMove(beforeSnapshot, beforeSnapshot, actor)).toBe(false);

    const rewound = replay(after, { to: logLength(beforeSnapshot) });
    expect(logLength(rewound)).toBe(logLength(beforeSnapshot));
    expect(JSON.stringify(rewound)).toBe(JSON.stringify(beforeSnapshot));
  });

  it('disallows undoing Phase VI secret ballots so revealed votes cannot be undone', () => {
    const game = init(4, [], {}, 'undo-secret-vote-test');
    let guard = 0;
    while (game.phase === 'phase_4_actions' && guard++ < 20) {
      const p = currentPlayer(game) as number;
      if (p !== game.emperorPlayer && game.rivalPlayer === null) {
        move(game, { type: 'buy_action_card', cardId: 'rival' }, p);
      } else {
        move(game, { type: 'pass_action_phase' }, p);
      }
    }
    while (game.phase === 'phase_5_new_electors' && guard++ < 40) {
      const cur = currentPlayer(game);
      const p = Array.isArray(cur) ? cur[0] : (cur as number);
      moveAI(game, p);
    }

    expect(game.phase).toBe('phase_6_elect_emperor');
    expect(game.pendingDecision?.type).toBe('secret_vote');

    const voters = [...game.pendingDecision!.activePlayers];
    expect(voters.length).toBeGreaterThan(0);

    for (const voter of voters) {
      const beforeVote = JSON.parse(JSON.stringify(game));
      move(game, { type: 'cast_vote', vote: 'emperor' }, voter);
      expect(canUndoMove(beforeVote, game, voter)).toBe(false);
    }
  });

  it('disallows undoing game-ending moves or cancelled states', () => {
    const game = init(3, [], {}, 'undo-ended-test');
    const beforeDrop = JSON.parse(JSON.stringify(game));
    const dropped = dropPlayer(JSON.parse(JSON.stringify(game)), 0);
    expect(canUndoMove(beforeDrop, dropped, 0)).toBe(false);

    const full = playWithAI(3, 'undo-full-game-test');
    const prev = replay(full, { to: logLength(full) - 1 });
    const lastEntry = full.history![full.history!.length - 1];
    expect(ended(full)).toBe(true);
    expect(canUndoMove(prev, full, lastEntry.player)).toBe(false);
  });
});

describe('same-seat consecutive undo, isLiveUpdate, and timeIncrements', () => {
  it('supports undoing consecutive same-seat moves with bounded history and monotonic timeIncrements', () => {
    const game = init(3, [], {}, 'same-seat-undo-test');
    const first = currentPlayer(game) as number;
    const second = (first + 1) % 3;
    const third = (first + 2) % 3;

    // First two players pass -> third player keeps the turn for multiple consecutive Phase IV actions
    move(game, { type: 'pass_action_phase' }, first);
    move(game, { type: 'pass_action_phase' }, second);

    expect(currentPlayer(game)).toBe(third);
    expect(isLiveUpdate(game)).toBe(false);
    expect(canUndoInTurn(game, third)).toBe(false);
    const committedBefore = logLength(game);
    const incrementsBefore = timeIncrements(game)[third];
    const thalersBefore = game.players[third].thalers;
    const vpBefore = game.players[third].victoryPoints;

    // Action 1 by third player (keeps turn -> live update, undoable, earns 1 increment)
    move(game, { type: 'buy_action_card', cardId: 'indulgence' }, third);
    expect(currentPlayer(game)).toBe(third);
    expect(isLiveUpdate(game)).toBe(true);
    expect(canUndoInTurn(game, third)).toBe(true);
    expect(logLength(game)).toBe(committedBefore);
    expect(timeIncrements(game)[third]).toBe(incrementsBefore + 1);
    expect(game.players[third].victoryPoints).toBe(vpBefore + 1);

    // stripSecret exposes _canUndoPlayer only to the active seat and strips heavy _undo snapshots
    const strippedSelf = stripSecret(game, third);
    const strippedOther = stripSecret(game, first);
    expect(strippedSelf._canUndoPlayer).toBe(third);
    expect(strippedSelf._undo).toBeUndefined();
    expect(strippedSelf._pendingMoves).toBeUndefined();
    expect(strippedOther._canUndoPlayer).toBeUndefined();

    // Repeated move -> undo cycles MUST NOT farm timeIncrements or grow history/snapshots
    for (let i = 0; i < 15; i++) {
      move(game, { type: 'undo' }, third);
      expect(isLiveUpdate(game)).toBe(true);
      expect(canUndoInTurn(game, third)).toBe(false);
      expect(game.players[third].thalers).toBe(thalersBefore);
      expect(game.players[third].victoryPoints).toBe(vpBefore);
      expect(logLength(game)).toBe(committedBefore);
      expect(timeIncrements(game)[third]).toBe(incrementsBefore + 1);

      move(game, { type: 'buy_action_card', cardId: 'indulgence' }, third);
      expect(canUndoInTurn(game, third)).toBe(true);
      expect(timeIncrements(game)[third]).toBe(incrementsBefore + 1);
      expect(game._undo?.length).toBe(1);
      expect(game._pendingMoves?.length).toBe(1);
    }

    // Second consecutive action (depth 2 -> earns 1 new increment)
    move(game, { type: 'buy_action_card', cardId: 'pope' }, third);
    expect(timeIncrements(game)[third]).toBe(incrementsBefore + 2);
    expect(game._undo?.length).toBe(2);

    // Undo one step back (keeps first action, reverts Pope)
    move(game, { type: 'undo' }, third);
    expect(canUndoInTurn(game, third)).toBe(true);
    expect(game.players[third].actionCardsUsedThisRound).toEqual(['indulgence']);
    expect(timeIncrements(game)[third]).toBe(incrementsBefore + 2);

    // Passing commits pending moves into history and clears liveUpdate / _undo
    const beforePass = JSON.parse(JSON.stringify(game));
    move(game, { type: 'pass_action_phase' }, third);
    expect(isLiveUpdate(game)).toBe(false);
    expect(canUndoInTurn(game, third)).toBe(false);
    expect(game._undo).toBeUndefined();
    expect(game._pendingMoves).toBeUndefined();
    expect(logLength(game)).toBe(committedBefore + 2);
    // Handoff undo is disallowed when committing a multi-move pending streak
    expect(canUndoMove(beforePass, game, third)).toBe(false);

    // Replay matches at every committed index 0..logLength(game)
    for (let to = 0; to <= logLength(game); to++) {
      const pos = replay(game, { to });
      expect(logLength(pos)).toBe(to);
    }
  });
});
