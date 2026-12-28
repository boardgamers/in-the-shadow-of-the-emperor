import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { choosePhase3Move, choosePhase4Move } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { GameData } from '../../viewer/src/types.js';

function emptyBoard(players: number, seed: string): GameData {
  const data: GameData = init(players, [], {}, seed) as any;
  for (const electorate of Object.values(data.electorates)) {
    electorate.grayEminence = null;
    electorate.elector = null;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
  }
  return data;
}

describe('Bot: Son placement never gets stuck', () => {
  it('places the Son where it holds the Elector when no other space is free', () => {
    const data = emptyBoard(2, 'test-son-fallback');
    for (const electorate of Object.values(data.electorates)) {
      electorate.aristocratSpaces = electorate.aristocratSpaces.map((_, i) => ({ id: `a-${electorate.id}-${i}`, player: 1, side: 'baron', age: 25 }));
    }
    // The only free space is in Saxony, where player 0 holds the Elector.
    data.electorates.saxony.isClosed = false;
    data.electorates.saxony.elector = { id: 'e', player: 0, side: 'baron', age: 25 };
    data.electorates.saxony.aristocratSpaces[0] = null;
    data.phase = 'phase_3_descendants';
    data.pendingDecision = { type: 'place_son', player: 0 } as any;

    const move = choosePhase3Move(data, 0);
    expect(move).toMatchObject({ type: 'place_son', electorate: 'saxony', spaceIndex: 0 });
  });
});

describe('Bot: 2-player Rival', () => {
  function actionPhase(players: number): GameData {
    const data = emptyBoard(players, 'test-two-player-rival');
    data.phase = 'phase_4_actions';
    data.emperorPlayer = 0;
    data.rivalPlayer = null;
    for (const player of data.players) {
      player.thalers = 0;
      player.knightsInSupply = 0;
      player.baronsInSupply = 0;
      player.actionCardsInPlay = [];
      player.actionCardsUsedThisRound = [];
    }
    // The Emperor holds every seat: the challenger cannot win the vote.
    for (const electorate of Object.values(data.electorates)) {
      if (!electorate.isClosed) electorate.elector = { id: `e-${electorate.id}`, player: 0, side: 'couple', age: 15 };
    }
    return data;
  }

  it('with 2 players, the non-Emperor challenges instead of passing', () => {
    expect(choosePhase4Move(actionPhase(2), 1)).toEqual({ type: 'buy_action_card', cardId: 'rival' });
  });

  it('the Emperor still passes', () => {
    const data = actionPhase(2);
    for (const electorate of Object.values(data.electorates)) electorate.elector = null;
    expect(choosePhase4Move(data, 0)).toEqual({ type: 'pass_action_phase' });
  });

  it('with 4 players, a hopeless challenger still passes', () => {
    expect(choosePhase4Move(actionPhase(4), 1)).toEqual({ type: 'pass_action_phase' });
  });
});

describe('Bot: 2-player Doctor priority', () => {
  /** The bot (the Emperor) can afford only the Doctor or Indulgence; every other stack is empty. */
  function choice(players: number): GameData {
    const data = emptyBoard(players, 'test-two-player-doctor');
    data.phase = 'phase_4_actions';
    data.round = 1;
    data.emperorPlayer = 0;
    data.rivalPlayer = null;
    for (const player of data.players) {
      player.thalers = 2;
      player.knightsInSupply = 0;
      player.actionCardsInPlay = [];
      player.actionCardsUsedThisRound = [];
    }
    for (const cardId of Object.keys(data.cardSupply)) {
      if (cardId !== 'doctor' && cardId !== 'indulgence') (data.cardSupply as any)[cardId] = 0;
    }
    // A 35-year-old opponent Baron: a Doctor now makes him 45, so he dies in Round 2.
    const open = Object.values(data.electorates).find(e => !e.isClosed)!;
    open.aristocratSpaces[0] = { id: 'target', player: 1, side: 'baron', age: 35 };
    return data;
  }

  it('with 2 players, always takes a useful Doctor over Indulgence', () => {
    for (let i = 0; i < 30; i++) {
      expect(choosePhase4Move(choice(2), 0)).toMatchObject({ type: 'buy_action_card', cardId: 'doctor' });
    }
  });

  it('with 4 players, the Doctor keeps its lower priority (sometimes Indulgence)', () => {
    const picks = new Set(Array.from({ length: 60 }, () => (choosePhase4Move(choice(4), 0) as any).cardId));
    expect(picks).toEqual(new Set(['doctor', 'indulgence']));
  });
});
