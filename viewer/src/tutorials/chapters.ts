import type { TutorialOptions } from '@boardgamers/protocol/tutorial';
import {
  chooseBotMove,
  commitPending,
  currentPlayer,
  ended,
  init,
  move as applyEngineMove,
  setPlayerMetaData
} from '../../../engine/src/index.js';
import type {
  ActionCardId,
  Aristocrat,
  AristocratSide,
  ElectorateId,
  GameData,
  GamePhase,
  LifeStage,
  Move
} from '../../../engine/src/types.js';
import { t } from '../i18n.js';
import { getTutorialChapterMeta, type TutorialChapterId } from './metadata.js';

const TUTORIAL_GAME_ID = 'in-the-shadow-of-the-emperor';

type OpponentScript = (state: GameData, player: number) => Move | undefined;

let idSeq = 0;

function noble(player: number, side: AristocratSide, age: LifeStage, tag?: string): Aristocrat {
  idSeq += 1;
  return {
    id: `tut-noble-${player}-${tag ?? idSeq}`,
    player,
    side,
    age
  };
}

function knight(player: number, tag?: string): { id: string; player: number } {
  idSeq += 1;
  return {
    id: `tut-knight-${player}-${tag ?? idSeq}`,
    player
  };
}

function city(player: number | 'empire', tag?: string): { id: string; player: number | 'empire' } {
  idSeq += 1;
  return {
    id: `tut-city-${player}-${tag ?? idSeq}`,
    player
  };
}

interface PreparedConfig {
  seed: string;
  round: number;
  phase: GamePhase;
  emperorPlayer: number;
  activePlayerIndex: number;
  thalers: [number, number, number];
  vp: [number, number, number];
  setup: (state: GameData) => void;
}

function recomputeSupplies(state: GameData): void {
  const noblesUsed = [0, 0, 0];
  const knightsUsed = [0, 0, 0];
  const citiesUsed = [0, 0, 0];
  let empireCitiesUsed = 0;

  if (state.emperorNoble) {
    noblesUsed[state.emperorNoble.player] += 1;
  }

  for (const electorate of Object.values(state.electorates)) {
    if (electorate.elector) {
      noblesUsed[electorate.elector.player] += 1;
    }
    if (electorate.grayEminence) {
      noblesUsed[electorate.grayEminence.player] += 1;
    }
    for (const piece of electorate.aristocratSpaces) {
      if (!piece) continue;
      if ('side' in piece) noblesUsed[piece.player] += 1;
      else knightsUsed[piece.player] += 1;
    }
    for (const k of electorate.castleSpaces) {
      if (k) knightsUsed[k.player] += 1;
    }
    for (const c of electorate.citySpaces) {
      if (!c) continue;
      if (c.player === 'empire') empireCitiesUsed += 1;
      else citiesUsed[c.player] += 1;
    }
  }

  for (let p = 0; p < state.players.length; p++) {
    state.players[p].baronsInSupply = 7 - noblesUsed[p];
    state.players[p].knightsInSupply = 3 - knightsUsed[p];
    state.players[p].citiesInSupply = 3 - citiesUsed[p];
    if (
      state.players[p].baronsInSupply < 0 ||
      state.players[p].knightsInSupply < 0 ||
      state.players[p].citiesInSupply < 0
    ) {
      throw new Error(`Tutorial supply invariant violated for player ${p}`);
    }
  }

  state.empireCitiesInSupply = 3 - empireCitiesUsed;
  if (state.empireCitiesInSupply < 0) {
    throw new Error('Tutorial empire city supply invariant violated');
  }
}

function createPreparedState(config: PreparedConfig): GameData {
  idSeq = 0;
  const state = init(3, [], {}, config.seed);
  setPlayerMetaData(state, 0, { name: t('tutorial.player.you') });
  setPlayerMetaData(state, 1, { name: 'Otto' });
  setPlayerMetaData(state, 2, { name: 'Clara' });

  state.round = config.round;
  state.phase = config.phase;
  state.emperorPlayer = config.emperorPlayer;
  state.activePlayerIndex = config.activePlayerIndex;
  state.emperorNoble = null;
  state.rivalPlayer = null;
  state.excommunicatedElectorate = null;
  state.churchInfluenceElectorate = null;
  state.pendingDecision = null;
  state.pieceCounter = 500;
  state.log = [];
  state.history = [];
  delete state.scenarioBase;

  for (let i = 0; i < 3; i++) {
    const p = state.players[i];
    p.thalers = config.thalers[i];
    p.victoryPoints = config.vp[i];
    p.actionCardsInPlay = [];
    p.actionCardsUsedThisRound = [];
    p.hasPassedActionPhase = false;
    p.vote = null;
    p.dropped = false;
  }

  for (const electorate of Object.values(state.electorates)) {
    electorate.isClosed = false;
    electorate.elector = null;
    electorate.grayEminence = null;
    electorate.privilegeUsed = false;
    delete (electorate as unknown as Record<string, unknown>).resolvedInPhase5;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
  }

  config.setup(state);
  recomputeSupplies(state);
  return state;
}

function runOpponents(state: GameData, script: OpponentScript): GameData {
  let next = state;
  for (let step = 0; step < 40; step++) {
    if (ended(next)) break;
    const cur = currentPlayer(next);
    if (cur === undefined) break;

    let opponent: number | undefined;
    if (typeof cur === 'number') {
      if (cur === 0) break;
      opponent = cur;
    } else {
      opponent = cur.find((p) => p !== 0);
      if (opponent === undefined) break;
    }

    const scriptedMove = script(next, opponent);
    const chosen: Move =
      scriptedMove ??
      (next.phase === 'phase_4_actions' && !next.pendingDecision
        ? { type: 'pass_action_phase' }
        : chooseBotMove(next, opponent));

    next = applyEngineMove(next, chosen, opponent);
  }
  return next;
}

function makeMoveRunner(script: OpponentScript): (state: GameData, playerMove: Move) => GameData {
  return (state: GameData, playerMove: Move) => {
    const cloned = structuredClone(state);
    const afterPlayer = commitPending(applyEngineMove(cloned, playerMove, 0));
    return commitPending(runOpponents(afterPlayer, script));
  };
}

function placeFirstEmptyEmpireCity(state: GameData, preferred: ElectorateId[]): Move {
  for (const eId of preferred) {
    const e = state.electorates[eId];
    const idx = e.citySpaces.findIndex((c) => c === null);
    if (!e.isClosed && idx >= 0) {
      return { type: 'emperor_place_city', electorate: eId, spaceIndex: idx };
    }
  }
  for (const e of Object.values(state.electorates)) {
    const idx = e.citySpaces.findIndex((c) => c === null);
    if (!e.isClosed && idx >= 0) {
      return { type: 'emperor_place_city', electorate: e.id, spaceIndex: idx };
    }
  }
  return chooseBotMove(state, state.emperorPlayer);
}

// ============================================================
// Chapter 1: Actions & Power Points
// ============================================================
function createActionsAndPowerChapter(): TutorialOptions<GameData, Move> {
  const meta = getTutorialChapterMeta('actions-and-power');

  const initialState = () =>
    createPreparedState({
      seed: 'itsote-tutorial-actions-and-power-v2',
      round: 1,
      phase: 'phase_4_actions',
      emperorPlayer: 0,
      activePlayerIndex: 0,
      thalers: [7, 7, 7],
      vp: [0, 0, 0],
      setup: (s) => {
        s.emperorNoble = noble(0, 'baron', 35, 'emp');

        // Rhein (Secular): You have 3 PP (Couple 2 + Baron 1) vs Otto's 4 PP (Couple 2 + Knight 1 + City 1).
        // Adding a Knight (+1 PP -> 4 vs 4) and an Ordinance City (+1 PP -> 5 vs 4) wins Rhein cleanly!
        s.electorates.rhein.aristocratSpaces[0] = noble(0, 'couple', 35, 'rh-c');
        s.electorates.rhein.aristocratSpaces[1] = noble(0, 'baron', 15, 'rh-b');
        s.electorates.rhein.aristocratSpaces[2] = noble(1, 'couple', 25, 'rh-o');
        s.electorates.rhein.aristocratSpaces[3] = knight(1, 'rh-ok');
        s.electorates.rhein.citySpaces[0] = city(1, 'rh-oc');

        // Saxony (Secular): Otto (Couple = 2 PP) and Clara (Couple = 2 PP) are tied!
        // Because You are Emperor, Phase V lets you break the tie right after Rhein resolves.
        s.electorates.saxony.aristocratSpaces[0] = noble(1, 'couple', 25, 'sa-o');
        s.electorates.saxony.aristocratSpaces[1] = noble(2, 'couple', 25, 'sa-c');

        // Other electorates have clear incumbents so Phase V only prompts you for Rhein and Saxony.
        s.electorates.trier.elector = noble(2, 'baron', 25, 'tr-e');
        s.electorates.trier.aristocratSpaces[0] = noble(2, 'baron', 35, 'tr-b');

        s.electorates.koln.elector = noble(1, 'baron', 35, 'ko-e');
        s.electorates.mainz.elector = noble(2, 'baron', 35, 'ma-e');

        s.electorates.brandenburg.elector = noble(0, 'baron', 25, 'br-e');
        s.electorates.brandenburg.aristocratSpaces[0] = knight(0, 'br-k');

        s.electorates.bohemia.elector = noble(2, 'couple', 15, 'bo-e');
        s.electorates.bohemia.citySpaces[0] = city('empire', 'bo-emp');

        s.log.push({
          round: 1,
          phase: 'phase_4_actions',
          message: 'Setup complete. All players start with 7 thalers. Round 1 begins.',
          kind: 'header',
          timestamp: 0
        });
      }
    });

  const opponentScript: OpponentScript = (state, player) => {
    if (state.phase === 'phase_4_actions') {
      return { type: 'pass_action_phase' };
    }
    if (state.phase === 'phase_7_emperor_action' && player === state.emperorPlayer) {
      return placeFirstEmptyEmpireCity(state, ['saxony', 'bohemia', 'trier']);
    }
    return undefined;
  };

  return {
    game: TUTORIAL_GAME_ID,
    id: meta.id,
    version: meta.version,
    initialState,
    move: makeMoveRunner(opponentScript),
    steps: [
      {
        id: 'welcome',
        title: t('tutorial.ch1.s1.title'),
        text: t('tutorial.ch1.s1.text'),
        target: 'board'
      },
      {
        id: 'deploy-knight',
        title: t('tutorial.ch1.s2.title'),
        text: t('tutorial.ch1.s2.text'),
        hint: t('tutorial.ch1.s2.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'place_or_move_knight' || m.from || m.to.electorate !== 'rhein') {
            return t('tutorial.ch1.s2.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.electorates.rhein.aristocratSpaces.some(
            (piece) => piece !== null && !('side' in piece) && piece.player === 0
          )
      },
      {
        id: 'build-city',
        title: t('tutorial.ch1.s3.title'),
        text: t('tutorial.ch1.s3.text'),
        hint: t('tutorial.ch1.s3.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (
            m.type !== 'buy_action_card' ||
            m.cardId !== 'ordinance' ||
            m.targetData?.electorate !== 'rhein'
          ) {
            return t('tutorial.ch1.s3.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.electorates.rhein.citySpaces.some((c) => c !== null && c.player === 0)
      },
      {
        id: 'pass-phase',
        title: t('tutorial.ch1.s4.title'),
        text: t('tutorial.ch1.s4.text'),
        hint: t('tutorial.ch1.s4.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'pass_action_phase') {
            return t('tutorial.ch1.s4.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.phase === 'phase_5_new_electors' &&
          state.pendingDecision?.type === 'elector_choice' &&
          state.pendingDecision.data?.electorate === 'rhein'
      },
      {
        id: 'choose-elector',
        title: t('tutorial.ch1.s5.title'),
        text: t('tutorial.ch1.s5.text'),
        hint: t('tutorial.ch1.s5.hint'),
        target: 'board',
        validateMove: (_state, m) => {
          if (m.type !== 'select_elector' || m.electorate !== 'rhein') {
            return t('tutorial.ch1.s5.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.electorates.rhein.elector?.player === 0 &&
          state.pendingDecision?.type === 'tie_break' &&
          state.pendingDecision.data?.electorate === 'saxony'
      },
      {
        id: 'break-tie',
        title: t('tutorial.ch1.s6.title'),
        text: t('tutorial.ch1.s6.text'),
        hint: t('tutorial.ch1.s6.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'tie_break_elector' || m.electorate !== 'saxony') {
            return t('tutorial.ch1.s6.err');
          }
          return undefined;
        },
        complete: (state) => state.electorates.saxony.elector !== null
      }
    ],
    completion: {
      title: t('tutorial.ch1.done.title'),
      text: t('tutorial.ch1.done.text')
    }
  };
}

// ============================================================
// Chapter 2: Knights, Castles & Privileges
// ============================================================
function createKnightsAndPrivilegesChapter(): TutorialOptions<GameData, Move> {
  const meta = getTutorialChapterMeta('knights-and-privileges');

  const initialState = () =>
    createPreparedState({
      seed: 'itsote-tutorial-knights-and-privileges-v1',
      round: 2,
      phase: 'phase_4_actions',
      emperorPlayer: 1,
      activePlayerIndex: 0,
      thalers: [7, 6, 6],
      vp: [2, 4, 2],
      setup: (s) => {
        s.emperorNoble = noble(1, 'baron', 35, 'emp');

        // You control Rhein & Brandenburg (both privileges available)
        s.electorates.rhein.elector = noble(0, 'baron', 25, 'rh-e');
        s.electorates.rhein.aristocratSpaces[0] = noble(0, 'couple', 15, 'rh-c');

        s.electorates.brandenburg.elector = noble(0, 'couple', 25, 'br-e');
        s.electorates.brandenburg.castleSpaces[0] = knight(0, 'br-ck');

        // Köln (Spiritual, 4 spaces): ALL 4 aristocrat spaces are full, space 0 has Otto's Knight!
        // Using Rhein's privilege pushes Otto's Knight out and puts your 15-yo Baron in.
        // Then placing a Knight in a Köln Castle gives you 4 PP vs Otto's 3 PP!
        s.electorates.koln.elector = noble(1, 'baron', 35, 'ko-e');
        s.electorates.koln.aristocratSpaces[0] = knight(1, 'ko-ok');
        s.electorates.koln.aristocratSpaces[1] = noble(2, 'couple', 25, 'ko-cc');
        s.electorates.koln.aristocratSpaces[2] = noble(1, 'couple', 25, 'ko-oc');
        s.electorates.koln.aristocratSpaces[3] = noble(0, 'couple', 15, 'ko-yc');

        // Saxony (Secular): Clara has Elector (1) + Baron (1) = 2 PP;
        // You have Knight (1) + City (1) = 2 PP.
        // Promoting your knight gives you an eligible Baron, and Gray Eminence in Phase V makes it 3 vs 2!
        s.electorates.saxony.elector = noble(2, 'baron', 35, 'sa-e');
        s.electorates.saxony.aristocratSpaces[0] = knight(0, 'sa-yk');
        s.electorates.saxony.aristocratSpaces[1] = noble(2, 'baron', 25, 'sa-cb');
        s.electorates.saxony.citySpaces[0] = city(0, 'sa-yc');

        s.electorates.trier.elector = noble(2, 'baron', 25, 'tr-e');
        s.electorates.mainz.elector = noble(1, 'baron', 25, 'ma-e');
        s.electorates.bohemia.elector = noble(1, 'couple', 25, 'bo-e');
        s.electorates.bohemia.citySpaces[0] = city('empire', 'bo-emp');

        s.log.push({
          round: 2,
          phase: 'phase_4_actions',
          message: 'Phase IV: Actions',
          kind: 'header',
          timestamp: 0
        });
      }
    });

  const opponentScript: OpponentScript = (state, player) => {
    if (state.phase === 'phase_4_actions') {
      return { type: 'pass_action_phase' };
    }
    if (state.phase === 'phase_7_emperor_action' && player === state.emperorPlayer) {
      return placeFirstEmptyEmpireCity(state, ['bohemia', 'mainz', 'trier']);
    }
    return undefined;
  };

  return {
    game: TUTORIAL_GAME_ID,
    id: meta.id,
    version: meta.version,
    initialState,
    move: makeMoveRunner(opponentScript),
    steps: [
      {
        id: 'intro',
        title: t('tutorial.ch2.s1.title'),
        text: t('tutorial.ch2.s1.text'),
        target: 'players'
      },
      {
        id: 'rhein-push',
        title: t('tutorial.ch2.s2.title'),
        text: t('tutorial.ch2.s2.text'),
        hint: t('tutorial.ch2.s2.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (
            m.type !== 'use_privilege' ||
            m.electorate !== 'rhein' ||
            m.targetData?.electorate !== 'koln'
          ) {
            return t('tutorial.ch2.s2.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.electorates.rhein.privilegeUsed &&
          state.electorates.koln.aristocratSpaces.some(
            (piece) => piece !== null && 'side' in piece && piece.player === 0 && piece.side === 'baron'
          )
      },
      {
        id: 'garrison-castle',
        title: t('tutorial.ch2.s3.title'),
        text: t('tutorial.ch2.s3.text'),
        hint: t('tutorial.ch2.s3.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (
            m.type !== 'place_or_move_knight' ||
            m.from ||
            m.to.electorate !== 'koln' ||
            m.to.spaceType !== 'castle'
          ) {
            return t('tutorial.ch2.s3.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.electorates.koln.castleSpaces.some((k) => k !== null && k.player === 0)
      },
      {
        id: 'promote-knight',
        title: t('tutorial.ch2.s4.title'),
        text: t('tutorial.ch2.s4.text'),
        hint: t('tutorial.ch2.s4.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (
            m.type !== 'buy_action_card' ||
            m.cardId !== 'promotion' ||
            m.targetData?.electorate !== 'saxony'
          ) {
            return t('tutorial.ch2.s4.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.electorates.saxony.aristocratSpaces.some(
            (piece) => piece !== null && 'side' in piece && piece.player === 0 && piece.side === 'baron'
          )
      },
      {
        id: 'brandenburg-privilege',
        title: t('tutorial.ch2.s5.title'),
        text: t('tutorial.ch2.s5.text'),
        hint: t('tutorial.ch2.s5.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'use_privilege' || m.electorate !== 'brandenburg') {
            return t('tutorial.ch2.s5.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.players[0].actionCardsUsedThisRound.includes('gray_eminence')
      },
      {
        id: 'pass-to-phase5',
        title: t('tutorial.ch2.s6.title'),
        text: t('tutorial.ch2.s6.text'),
        hint: t('tutorial.ch2.s6.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'pass_action_phase') {
            return t('tutorial.ch2.s6.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.phase === 'phase_5_new_electors' &&
          state.pendingDecision?.type === 'gray_eminence_choice'
      },
      {
        id: 'place-gray-eminence',
        title: t('tutorial.ch2.s7.title'),
        text: t('tutorial.ch2.s7.text'),
        hint: t('tutorial.ch2.s7.hint'),
        target: 'board',
        validateMove: (_state, m) => {
          if (m.type !== 'place_gray_eminence' || m.electorate !== 'saxony') {
            return t('tutorial.ch2.s7.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.electorates.saxony.grayEminence?.player === 0 ||
          state.electorates.saxony.elector?.player === 0
      }
    ],
    completion: {
      title: t('tutorial.ch2.done.title'),
      text: t('tutorial.ch2.done.text')
    }
  };
}

// ============================================================
// Chapter 3: Aging & the Doctor
// ============================================================
function createAgingAndDoctorChapter(): TutorialOptions<GameData, Move> {
  const meta = getTutorialChapterMeta('aging-and-doctor');

  const initialState = () =>
    createPreparedState({
      seed: 'itsote-tutorial-aging-and-doctor-v1',
      round: 2,
      phase: 'phase_4_actions',
      emperorPlayer: 1,
      activePlayerIndex: 0,
      thalers: [6, 5, 5],
      vp: [3, 4, 2],
      setup: (s) => {
        s.emperorNoble = noble(1, 'baron', 35, 'emp');

        // Your 45-yo Elector in Köln (free Köln Doctor privilege available!)
        s.electorates.koln.elector = noble(0, 'baron', 45, 'ko-e');

        // Otto's 45-yo Elector in Mainz (vulnerable to Doctor -> dies immediately!)
        s.electorates.mainz.elector = noble(1, 'baron', 45, 'ma-e');

        // Your 25-yo Baron in Trier ready to Move into Mainz!
        s.electorates.trier.elector = noble(2, 'baron', 25, 'tr-e');
        s.electorates.trier.aristocratSpaces[0] = noble(0, 'baron', 25, 'tr-yb');
        s.electorates.trier.aristocratSpaces[1] = noble(2, 'baron', 15, 'tr-cb');

        // Stable background electorates
        s.electorates.rhein.elector = noble(0, 'couple', 25, 'rh-e');
        s.electorates.saxony.elector = noble(1, 'couple', 25, 'sa-e');
        s.electorates.brandenburg.elector = noble(2, 'couple', 25, 'br-e');
        s.electorates.bohemia.elector = noble(1, 'couple', 15, 'bo-e');
        s.electorates.bohemia.citySpaces[0] = city('empire', 'bo-emp');

        s.log.push({
          round: 2,
          phase: 'phase_4_actions',
          message: 'Phase IV: Actions',
          kind: 'header',
          timestamp: 0
        });
      }
    });

  const opponentScript: OpponentScript = (state, player) => {
    if (state.phase === 'phase_4_actions') {
      return { type: 'pass_action_phase' };
    }
    if (state.phase === 'phase_7_emperor_action' && player === state.emperorPlayer) {
      return placeFirstEmptyEmpireCity(state, ['bohemia', 'saxony', 'rhein']);
    }
    if (state.phase === 'phase_3_descendants') {
      return chooseBotMove(state, player);
    }
    return undefined;
  };

  return {
    game: TUTORIAL_GAME_ID,
    id: meta.id,
    version: meta.version,
    initialState,
    move: makeMoveRunner(opponentScript),
    steps: [
      {
        id: 'intro',
        title: t('tutorial.ch3.s1.title'),
        text: t('tutorial.ch3.s1.text'),
        target: 'board'
      },
      {
        id: 'koln-save',
        title: t('tutorial.ch3.s2.title'),
        text: t('tutorial.ch3.s2.text'),
        hint: t('tutorial.ch3.s2.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (
            m.type !== 'use_privilege' ||
            m.electorate !== 'koln' ||
            m.targetData?.electorate !== 'koln' ||
            m.targetData?.isElectorSlot !== true
          ) {
            return t('tutorial.ch3.s2.err');
          }
          return undefined;
        },
        complete: (state) => state.electorates.koln.elector?.age === 35
      },
      {
        id: 'doctor-opponent',
        title: t('tutorial.ch3.s3.title'),
        text: t('tutorial.ch3.s3.text'),
        hint: t('tutorial.ch3.s3.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (
            m.type !== 'buy_action_card' ||
            m.cardId !== 'doctor' ||
            m.targetData?.electorate !== 'mainz' ||
            m.targetData?.isElectorSlot !== true
          ) {
            return t('tutorial.ch3.s3.err');
          }
          return undefined;
        },
        complete: (state) => state.electorates.mainz.elector === null
      },
      {
        id: 'move-to-mainz',
        title: t('tutorial.ch3.s4.title'),
        text: t('tutorial.ch3.s4.text'),
        hint: t('tutorial.ch3.s4.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (
            m.type !== 'buy_action_card' ||
            m.cardId !== 'move' ||
            m.targetData?.fromElectorate !== 'trier' ||
            m.targetData?.toElectorate !== 'mainz'
          ) {
            return t('tutorial.ch3.s4.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.electorates.mainz.aristocratSpaces.some(
            (piece) => piece !== null && 'side' in piece && piece.player === 0 && piece.side === 'baron'
          )
      },
      {
        id: 'pass-claim-mainz',
        title: t('tutorial.ch3.s5.title'),
        text: t('tutorial.ch3.s5.text'),
        hint: t('tutorial.ch3.s5.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'pass_action_phase') {
            return t('tutorial.ch3.s5.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.electorates.mainz.elector?.player === 0 && state.players[0].victoryPoints >= 6
      }
    ],
    completion: {
      title: t('tutorial.ch3.done.title'),
      text: t('tutorial.ch3.done.text')
    }
  };
}

// ============================================================
// Chapter 4: Sons, Daughters & Marriage
// ============================================================
function createDescendantsAndMarriageChapter(): TutorialOptions<GameData, Move> {
  const meta = getTutorialChapterMeta('descendants-and-marriage');

  const initialState = () =>
    createPreparedState({
      seed: 'itsote-tutorial-descendants-and-marriage-v1',
      round: 2,
      phase: 'phase_3_descendants',
      emperorPlayer: 2, // Clara is Emperor (had no cards); Phase III order: 2 -> 0 (You) -> 1 (Otto)
      activePlayerIndex: 0,
      thalers: [8, 7, 7],
      vp: [2, 2, 3],
      setup: (s) => {
        s.emperorNoble = noble(2, 'baron', 25, 'emp');

        // Previous-round cards driving Round 2 Phase III:
        // You: 2 Blue -> Son! Otto: 1 Pink -> Daughter! Clara: none.
        s.players[0].actionCardsInPlay = ['doctor', 'move'];
        s.players[1].actionCardsInPlay = ['permit'];
        s.players[2].actionCardsInPlay = [];

        // Pending decision right at your Son placement!
        s.pendingDecision = {
          type: 'place_son',
          activePlayers: [0]
        };

        // Trier (Spiritual): empty Elector seat, open spaces for your Son
        s.electorates.trier.elector = noble(0, 'baron', 25, 'tr-e');

        // Bohemia (Secular): Your 25-yo Baron on space 0 (Otto will propose marriage to him!)
        s.electorates.bohemia.elector = noble(0, 'couple', 15, 'bo-e');
        s.electorates.bohemia.aristocratSpaces[0] = noble(0, 'baron', 25, 'bo-yb');

        // Saxony (Secular): Your 25-yo Baron on space 0 (you'll upgrade him with Foreign Princess!)
        s.electorates.saxony.elector = noble(0, 'couple', 15, 'sa-e');
        s.electorates.saxony.aristocratSpaces[0] = noble(0, 'baron', 25, 'sa-yb');

        // Mainz (Spiritual): Otto's 25-yo unmarried Baron on space 0 (target for your Round 3 Daughter!)
        s.electorates.mainz.elector = noble(1, 'baron', 25, 'ma-e');
        s.electorates.mainz.aristocratSpaces[0] = noble(1, 'baron', 25, 'ma-ob');

        // Background electorates (kept young so no unexpected deaths/ties in Round 2 -> 3)
        s.electorates.koln.elector = noble(1, 'baron', 25, 'ko-e');
        s.electorates.rhein.elector = noble(2, 'couple', 15, 'rh-e');
        s.electorates.rhein.citySpaces[0] = city('empire', 'rh-emp');
        s.electorates.brandenburg.elector = noble(2, 'couple', 15, 'br-e');

        s.log.push({
          round: 2,
          phase: 'phase_3_descendants',
          message: 'Phase III: Descendants',
          kind: 'header',
          timestamp: 0
        });
      }
    });

  const opponentScript: OpponentScript = (state, player) => {
    if (state.phase === 'phase_3_descendants') {
      if (state.pendingDecision?.type === 'marriage_offer') {
        if (state.pendingDecision.data?.step === 'respond') {
          // Otto accepts your Round 3 marriage proposal!
          return { type: 'respond_marriage', accept: true };
        }
        // In Round 2, Otto proposes marriage to your Baron in Bohemia space 0!
        if (player === 1) {
          return {
            type: 'propose_marriage',
            targetPlayer: 0,
            electorate: 'bohemia',
            spaceIndex: 0
          };
        }
      }
      return chooseBotMove(state, player);
    }
    if (state.phase === 'phase_4_actions') {
      return { type: 'pass_action_phase' };
    }
    if (state.phase === 'phase_7_emperor_action' && player === state.emperorPlayer) {
      return placeFirstEmptyEmpireCity(state, ['rhein', 'brandenburg', 'trier']);
    }
    return undefined;
  };

  return {
    game: TUTORIAL_GAME_ID,
    id: meta.id,
    version: meta.version,
    initialState,
    move: makeMoveRunner(opponentScript),
    steps: [
      {
        id: 'intro',
        title: t('tutorial.ch4.s1.title'),
        text: t('tutorial.ch4.s1.text'),
        target: 'players'
      },
      {
        id: 'place-son',
        title: t('tutorial.ch4.s2.title'),
        text: t('tutorial.ch4.s2.text'),
        hint: t('tutorial.ch4.s2.hint'),
        target: 'board',
        validateMove: (_state, m) => {
          if (m.type !== 'place_son' || m.electorate !== 'trier') {
            return t('tutorial.ch4.s2.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.pendingDecision?.type === 'marriage_offer' &&
          state.pendingDecision.data?.step === 'respond' &&
          state.pendingDecision.activePlayers.includes(0)
      },
      {
        id: 'accept-marriage',
        title: t('tutorial.ch4.s3.title'),
        text: t('tutorial.ch4.s3.text'),
        hint: t('tutorial.ch4.s3.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'respond_marriage' || m.accept !== true) {
            return t('tutorial.ch4.s3.err');
          }
          return undefined;
        },
        complete: (state) => {
          const piece = state.electorates.bohemia.aristocratSpaces[0];
          return (
            state.phase === 'phase_4_actions' &&
            piece !== null &&
            'side' in piece &&
            piece.side === 'couple'
          );
        }
      },
      {
        id: 'foreign-princess',
        title: t('tutorial.ch4.s4.title'),
        text: t('tutorial.ch4.s4.text'),
        hint: t('tutorial.ch4.s4.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (
            m.type !== 'buy_action_card' ||
            m.cardId !== 'foreign_kings_daughter' ||
            m.targetData?.electorate !== 'saxony'
          ) {
            return t('tutorial.ch4.s4.err');
          }
          return undefined;
        },
        complete: (state) => {
          const piece = state.electorates.saxony.aristocratSpaces[0];
          return (
            piece !== null &&
            'side' in piece &&
            piece.side === 'couple' &&
            state.players[0].actionCardsUsedThisRound.includes('foreign_kings_daughter')
          );
        }
      },
      {
        id: 'pass-to-round3',
        title: t('tutorial.ch4.s5.title'),
        text: t('tutorial.ch4.s5.text'),
        hint: t('tutorial.ch4.s5.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'pass_action_phase') {
            return t('tutorial.ch4.s5.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.round === 3 &&
          state.phase === 'phase_3_descendants' &&
          state.pendingDecision?.type === 'marriage_offer' &&
          state.pendingDecision.data?.step === 'propose_or_convent'
      },
      {
        id: 'propose-marriage',
        title: t('tutorial.ch4.s6.title'),
        text: t('tutorial.ch4.s6.text'),
        hint: t('tutorial.ch4.s6.hint'),
        target: 'board',
        validateMove: (_state, m) => {
          if (
            m.type !== 'propose_marriage' ||
            m.electorate !== 'mainz' ||
            m.targetPlayer !== 1
          ) {
            return t('tutorial.ch4.s6.err');
          }
          return undefined;
        },
        complete: (state) => {
          const piece = state.electorates.mainz.aristocratSpaces[0];
          return (
            piece !== null &&
            'side' in piece &&
            piece.player === 1 &&
            piece.side === 'couple' &&
            state.players[0].victoryPoints >= 3
          );
        }
      }
    ],
    completion: {
      title: t('tutorial.ch4.done.title'),
      text: t('tutorial.ch4.done.text')
    }
  };
}

// ============================================================
// Chapter 5: The Imperial Election
// ============================================================
function createImperialElectionChapter(): TutorialOptions<GameData, Move> {
  const meta = getTutorialChapterMeta('imperial-election');

  const initialState = () =>
    createPreparedState({
      seed: 'itsote-tutorial-imperial-election-v1',
      round: 2,
      phase: 'phase_4_actions',
      emperorPlayer: 1, // Otto is Emperor
      activePlayerIndex: 0,
      thalers: [6, 5, 5],
      vp: [4, 6, 3],
      setup: (s) => {
        s.emperorNoble = noble(1, 'baron', 35, 'emp');

        // Elector votes before cards:
        // Otto (Emperor): Bohemia (2 votes!) + Saxony (1) + Köln (1) = 4 votes
        // You (Rival): Trier (1) = 1 vote (+ Pope = +1 vote)
        // Clara (votes Rival!): Mainz (1) = 1 vote
        // Excommunicating Bohemia strips 2 votes from Otto -> 2 vs 3 -> YOU WIN!
        s.electorates.trier.elector = noble(0, 'baron', 25, 'tr-e');
        s.electorates.trier.aristocratSpaces[0] = noble(0, 'baron', 15, 'tr-yb');

        s.electorates.rhein.aristocratSpaces[0] = noble(0, 'couple', 25, 'rh-yc');
        s.electorates.rhein.elector = noble(0, 'couple', 15, 'rh-e'); // Wait: let's keep Rhein empty or Otto? No, keep You at Trier (1) so every card is decisive!
        // Let's put your extra noble in Rhein without holding Rhein's Elector seat:
        s.electorates.rhein.elector = null;
        s.electorates.rhein.aristocratSpaces[0] = noble(0, 'baron', 25, 'rh-yb');
        s.electorates.rhein.aristocratSpaces[1] = noble(2, 'couple', 25, 'rh-cc'); // Clara 2 PP > You 1 PP -> wait, don't give Clara an extra seat!
        // Cleaner: put your throne candidate noble in Trier (space 0) and Brandenburg (no Elector, Otto has nothing, Wait -> empty Brandenburg would give you Elector in Phase V!).
        // Put your extra noble in Saxony where Otto already dominates (Elector Couple 2 + Couple 2 = 4 PP vs your 1 PP Baron),
        // AND keep Trier's space 0 as your 15-yo Baron! Both are non-elector nobles eligible for the throne!
        s.electorates.rhein.aristocratSpaces[0] = null;
        s.electorates.rhein.aristocratSpaces[1] = null;

        s.electorates.koln.elector = noble(1, 'baron', 35, 'ko-e');
        s.electorates.mainz.elector = noble(2, 'baron', 25, 'ma-e');

        s.electorates.saxony.elector = noble(1, 'couple', 25, 'sa-e');
        s.electorates.saxony.aristocratSpaces[0] = noble(1, 'couple', 15, 'sa-oc');
        s.electorates.saxony.aristocratSpaces[1] = noble(0, 'baron', 25, 'sa-yb');

        s.electorates.bohemia.elector = noble(1, 'couple', 25, 'bo-e');
        s.electorates.bohemia.citySpaces[0] = city('empire', 'bo-emp');

        s.log.push({
          round: 2,
          phase: 'phase_4_actions',
          message: 'Phase IV: Actions',
          kind: 'header',
          timestamp: 0
        });
      }
    });

  const opponentScript: OpponentScript = (state, player) => {
    if (state.phase === 'phase_4_actions') {
      return { type: 'pass_action_phase' };
    }
    if (state.phase === 'phase_6_elect_emperor') {
      if (state.pendingDecision?.type === 'secret_vote') {
        // Clara (player 2) backs You (the Rival) — scoring +1 VP when you win!
        return { type: 'cast_vote', vote: player === 1 ? 'emperor' : 'rival' };
      }
      if (state.pendingDecision?.type === 'dethroned_emperor_choice' && player === 1) {
        return { type: 'place_dethroned_emperor', electorate: 'bohemia', spaceIndex: 0 };
      }
    }
    return undefined;
  };

  return {
    game: TUTORIAL_GAME_ID,
    id: meta.id,
    version: meta.version,
    initialState,
    move: makeMoveRunner(opponentScript),
    steps: [
      {
        id: 'intro',
        title: t('tutorial.ch5.s1.title'),
        text: t('tutorial.ch5.s1.text'),
        target: 'header'
      },
      {
        id: 'how-voting-works',
        title: t('tutorial.ch5.s1b.title'),
        text: t('tutorial.ch5.s1b.text'),
        target: 'board'
      },
      {
        id: 'buy-excommunication',
        title: t('tutorial.ch5.s2.title'),
        text: t('tutorial.ch5.s2.text'),
        hint: t('tutorial.ch5.s2.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'buy_action_card' || m.cardId !== 'excommunication') {
            return t('tutorial.ch5.s2.err');
          }
          return undefined;
        },
        complete: (state) => state.players[0].actionCardsUsedThisRound.includes('excommunication')
      },
      {
        id: 'buy-pope',
        title: t('tutorial.ch5.s3.title'),
        text: t('tutorial.ch5.s3.text'),
        hint: t('tutorial.ch5.s3.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'buy_action_card' || m.cardId !== 'pope') {
            return t('tutorial.ch5.s3.err');
          }
          return undefined;
        },
        complete: (state) => state.players[0].actionCardsUsedThisRound.includes('pope')
      },
      {
        id: 'take-rival',
        title: t('tutorial.ch5.s4.title'),
        text: t('tutorial.ch5.s4.text'),
        hint: t('tutorial.ch5.s4.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'buy_action_card' || m.cardId !== 'rival') {
            return t('tutorial.ch5.s4.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.phase === 'phase_6_elect_emperor' &&
          state.pendingDecision?.type === 'election_card_choice'
      },
      {
        id: 'excommunicate-bohemia',
        title: t('tutorial.ch5.s5.title'),
        text: t('tutorial.ch5.s5.text'),
        hint: t('tutorial.ch5.s5.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'select_election_card_target' || m.electorate !== 'bohemia') {
            return t('tutorial.ch5.s5.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.emperorPlayer === 0 && state.pendingDecision?.type === 'emperor_noble_choice'
      },
      {
        id: 'ascend-throne',
        title: t('tutorial.ch5.s6.title'),
        text: t('tutorial.ch5.s6.text'),
        hint: t('tutorial.ch5.s6.hint'),
        target: 'board',
        validateMove: (_state, m) => {
          if (m.type !== 'select_new_emperor_noble') {
            return t('tutorial.ch5.s6.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.phase === 'phase_7_emperor_action' &&
          state.emperorNoble?.player === 0 &&
          state.pendingDecision?.type === 'emperor_city_choice'
      },
      {
        id: 'place-empire-city',
        title: t('tutorial.ch5.s7.title'),
        text: t('tutorial.ch5.s7.text'),
        hint: t('tutorial.ch5.s7.hint'),
        target: 'board',
        validateMove: (_state, m) => {
          if (m.type !== 'emperor_place_city') {
            return t('tutorial.ch5.s7.err');
          }
          return undefined;
        },
        complete: (state) => state.empireCitiesInSupply === 1
      }
    ],
    completion: {
      title: t('tutorial.ch5.done.title'),
      text: t('tutorial.ch5.done.text')
    }
  };
}

// ============================================================
// Chapter 6: Cities, Income & Taxes
// ============================================================
function createCitiesAndIncomeChapter(): TutorialOptions<GameData, Move> {
  const meta = getTutorialChapterMeta('cities-and-income');

  const initialState = () =>
    createPreparedState({
      seed: 'itsote-tutorial-cities-and-income-v1',
      round: 2,
      phase: 'phase_4_actions',
      emperorPlayer: 1,
      activePlayerIndex: 0,
      thalers: [4, 5, 5],
      vp: [4, 5, 3],
      setup: (s) => {
        s.emperorNoble = noble(1, 'baron', 25, 'emp');

        // Saxony (Secular): You hold Saxony (+2 thalers privilege!) + your 1st city + Otto's foreign city (+1 tax!).
        // City space 2 is empty for your 3rd (last) city (+2 VP!).
        s.electorates.saxony.elector = noble(0, 'couple', 25, 'sa-e');
        s.electorates.saxony.citySpaces[0] = city(0, 'sa-yc1');
        s.electorates.saxony.citySpaces[1] = city(1, 'sa-oc');

        // Rhein (Secular): You hold Rhein + your 2nd city (leaving 1 city in supply!).
        s.electorates.rhein.elector = noble(0, 'couple', 25, 'rh-e');
        s.electorates.rhein.citySpaces[0] = city(0, 'rh-yc2');

        // Clean background electorates (no opponent unmarried Barons on aristocrat spaces,
        // so Round 3 Phase III resolves smoothly straight into Round 3 Phase IV with $12!).
        s.electorates.trier.elector = noble(2, 'baron', 25, 'tr-e');
        s.electorates.koln.elector = noble(1, 'baron', 25, 'ko-e');
        s.electorates.mainz.elector = noble(2, 'baron', 25, 'ma-e');
        s.electorates.brandenburg.elector = noble(2, 'couple', 25, 'br-e');

        s.electorates.bohemia.elector = noble(1, 'couple', 25, 'bo-e');
        s.electorates.bohemia.citySpaces[0] = city('empire', 'bo-emp');

        s.log.push({
          round: 2,
          phase: 'phase_4_actions',
          message: 'Phase IV: Actions',
          kind: 'header',
          timestamp: 0
        });
      }
    });

  const opponentScript: OpponentScript = (state, player) => {
    if (state.phase === 'phase_4_actions') {
      return { type: 'pass_action_phase' };
    }
    if (state.phase === 'phase_7_emperor_action' && player === state.emperorPlayer) {
      return placeFirstEmptyEmpireCity(state, ['bohemia', 'trier', 'mainz']);
    }
    return undefined;
  };

  return {
    game: TUTORIAL_GAME_ID,
    id: meta.id,
    version: meta.version,
    initialState,
    move: makeMoveRunner(opponentScript),
    steps: [
      {
        id: 'intro',
        title: t('tutorial.ch6.s1.title'),
        text: t('tutorial.ch6.s1.text'),
        target: 'players'
      },
      {
        id: 'build-third-city',
        title: t('tutorial.ch6.s2.title'),
        text: t('tutorial.ch6.s2.text'),
        hint: t('tutorial.ch6.s2.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (
            m.type !== 'buy_action_card' ||
            m.cardId !== 'ordinance' ||
            m.targetData?.electorate !== 'saxony'
          ) {
            return t('tutorial.ch6.s2.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.players[0].citiesInSupply === 0 && state.players[0].victoryPoints >= 6
      },
      {
        id: 'pass-for-income',
        title: t('tutorial.ch6.s3.title'),
        text: t('tutorial.ch6.s3.text'),
        hint: t('tutorial.ch6.s3.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (m.type !== 'pass_action_phase') {
            return t('tutorial.ch6.s3.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.round === 3 &&
          state.phase === 'phase_4_actions' &&
          state.players[0].thalers === 12
      },
      {
        id: 'spend-income',
        title: t('tutorial.ch6.s4.title'),
        text: t('tutorial.ch6.s4.text'),
        hint: t('tutorial.ch6.s4.hint'),
        target: 'actions',
        validateMove: (_state, m) => {
          if (
            m.type !== 'buy_action_card' ||
            m.cardId !== 'permit' ||
            m.targetData?.side !== 'couple' ||
            m.targetData?.electorate !== 'bohemia'
          ) {
            return t('tutorial.ch6.s4.err');
          }
          return undefined;
        },
        complete: (state) =>
          state.electorates.bohemia.aristocratSpaces.some(
            (piece) => piece !== null && 'side' in piece && piece.player === 0 && piece.side === 'couple'
          )
      }
    ],
    completion: {
      title: t('tutorial.ch6.done.title'),
      text: t('tutorial.ch6.done.text')
    }
  };
}

export function createChapterOptions(chapterId: TutorialChapterId): TutorialOptions<GameData, Move> {
  switch (chapterId) {
    case 'actions-and-power':
      return createActionsAndPowerChapter();
    case 'knights-and-privileges':
      return createKnightsAndPrivilegesChapter();
    case 'cities-and-income':
      return createCitiesAndIncomeChapter();
    case 'aging-and-doctor':
      return createAgingAndDoctorChapter();
    case 'descendants-and-marriage':
      return createDescendantsAndMarriageChapter();
    case 'imperial-election':
      return createImperialElectionChapter();
  }
}

export type { ActionCardId };
