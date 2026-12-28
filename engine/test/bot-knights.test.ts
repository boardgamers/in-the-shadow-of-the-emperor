import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { choosePhase4Move, knightMoveGain } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { GameData, Move } from '../../viewer/src/types.js';

/**
 * An empty board in Phase IV with player 0 (the bot) to act. With 1 thaler and
 * every card stack empty, knights are its only possible action besides passing.
 * Player 3 is the Emperor, so ties are decided by someone else.
 */
function knightTurn(round: number): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-knights') as any;
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    electorate.elector = null;
    electorate.grayEminence = null;
    electorate.privilegeUsed = false;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
  }
  for (const cardId of Object.keys(data.cardSupply) as (keyof typeof data.cardSupply)[]) data.cardSupply[cardId] = 0;
  data.round = round;
  data.phase = 'phase_4_actions';
  data.pendingDecision = null;
  data.emperorPlayer = 3;
  data.rivalPlayer = null;
  data.activePlayerIndex = 0;
  data.players[0].thalers = 1;
  data.players[0].knightsInSupply = 1;
  return data;
}

function sample(data: GameData, times = 100): Move[] {
  return Array.from({ length: times }, () => choosePhase4Move(structuredClone(data), 0));
}

describe('Bot: knights only when they change a Phase V result', () => {
  it('places a knight where it turns a tie into a lead', () => {
    const data = knightTurn(5);
    data.electorates.saxony.aristocratSpaces[0] = { id: 'bot', player: 0, side: 'baron', age: 25 };
    data.electorates.saxony.aristocratSpaces[1] = { id: 'opp', player: 1, side: 'baron', age: 25 };

    const moves = sample(data);
    expect(moves.every(move => move.type === 'place_or_move_knight' && move.to.electorate === 'saxony')).toBe(true);
  });

  it('passes in round 5 when no knight changes a result', () => {
    const data = knightTurn(5);
    data.electorates.saxony.aristocratSpaces[0] = { id: 'bot', player: 0, side: 'baron', age: 25 }; // already leads alone

    expect(sample(data).every(move => move.type === 'pass_action_phase')).toBe(true);
  });

  it('in rounds 1-4, places a knight only to start presence where it has nothing', () => {
    const data = knightTurn(3);
    data.electorates.saxony.aristocratSpaces[0] = { id: 'bot', player: 0, side: 'baron', age: 25 };

    const moves = sample(data);
    expect(moves.every(move => move.type === 'place_or_move_knight' && !move.from && move.to.electorate !== 'saxony')).toBe(true);
  });

  it('does not move a knight when it only trades one lead for another', () => {
    const data = knightTurn(5);
    data.players[0].knightsInSupply = 0;
    // Saxony: bot Baron + knight (2) vs opponent Baron (1). Bohemia: 1-1 tie.
    data.electorates.saxony.aristocratSpaces[0] = { id: 'bot-s', player: 0, side: 'baron', age: 25 };
    data.electorates.saxony.aristocratSpaces[1] = { id: 'opp-s', player: 1, side: 'baron', age: 25 };
    data.electorates.saxony.castleSpaces[0] = { id: 'bot-k', player: 0 };
    data.electorates.bohemia.aristocratSpaces[0] = { id: 'bot-b', player: 0, side: 'baron', age: 25 };
    data.electorates.bohemia.aristocratSpaces[1] = { id: 'opp-b', player: 1, side: 'baron', age: 25 };

    const swap: Move = {
      type: 'place_or_move_knight',
      from: { electorate: 'saxony', spaceType: 'castle', spaceIndex: 0 },
      to: { electorate: 'bohemia', spaceType: 'castle', spaceIndex: 0 }
    };
    expect(knightMoveGain(data, 0, swap)).toBe(0);
    expect(sample(data).every(move => move.type === 'pass_action_phase')).toBe(true);
  });

  it('never makes a knight move that breaks its own lead', () => {
    const data = knightTurn(5);
    data.players[0].knightsInSupply = 0;
    data.electorates.saxony.aristocratSpaces[0] = { id: 'bot-s', player: 0, side: 'baron', age: 25 };
    data.electorates.saxony.aristocratSpaces[1] = { id: 'opp-s', player: 1, side: 'baron', age: 25 };
    data.electorates.saxony.castleSpaces[0] = { id: 'bot-k', player: 0 };

    const leaveSaxony: Move = {
      type: 'place_or_move_knight',
      from: { electorate: 'saxony', spaceType: 'castle', spaceIndex: 0 },
      to: { electorate: 'mainz', spaceType: 'castle', spaceIndex: 0 }
    };
    expect(knightMoveGain(data, 0, leaveSaxony)).toBeLessThan(0);
    expect(sample(data).some(move => move.type === 'place_or_move_knight')).toBe(false);
  });
});
