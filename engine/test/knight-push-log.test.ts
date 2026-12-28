import { describe, it, expect } from 'vitest';
import { init, move } from '../src/index.js';
import type { GameData, Move } from '../src/types.js';

/** Phase IV, player 0 to act, Saxony's aristocrat spaces full: a knight of `knightOwner` on space 0, other players' Barons elsewhere. */
function setup(knightOwner: number): GameData {
  const data = init(4, [], {}, 'test-knight-push-log') as GameData;
  data.phase = 'phase_4_actions';
  data.pendingDecision = null;
  data.activePlayerIndex = 0;
  data.players[0].thalers = 12;
  data.players[0].baronsInSupply = 5;
  const saxony = data.electorates.saxony;
  saxony.isClosed = false;
  saxony.aristocratSpaces = saxony.aristocratSpaces.map((_, i) =>
    i === 0 ? { id: 'k', player: knightOwner } : { id: `b${i}`, player: 2, side: 'baron', age: 25 }
  );
  return data;
}

function lastTwo(data: GameData): string[] {
  return data.log.slice(-2).map(entry => entry.message);
}

describe('Log: a knight pushed by an aristocrat is logged after the action', () => {
  it('Permit', () => {
    const data = setup(1);
    move(data, { type: 'buy_action_card', cardId: 'permit', targetData: { electorate: 'saxony', spaceIndex: 0, side: 'baron' } } as Move, 0);
    const [action, push] = lastTwo(data);
    expect(action).toMatch(/used Permit to place a 15-year-old Baron in Duchy of Saxony/);
    expect(push).toMatch(/pushed .*'s knight in Duchy of Saxony back to supply/);
  });

  it('Move, pushing their own knight', () => {
    const data = setup(0);
    const from = Object.values(data.electorates).find(e => e.id !== 'saxony' && !e.isClosed)!;
    from.aristocratSpaces[0] = { id: 'mine', player: 0, side: 'baron', age: 25 };
    move(data, {
      type: 'buy_action_card',
      cardId: 'move',
      targetData: { fromElectorate: from.id, fromSpaceIndex: 0, toElectorate: 'saxony', toSpaceIndex: 0 }
    } as Move, 0);
    const [action, push] = lastTwo(data);
    expect(action).toMatch(/used Move to move their 25-year-old Baron from .* to Duchy of Saxony/);
    expect(push).toMatch(/pushed their own knight in Duchy of Saxony back to supply/);
  });

  it('Rhein privilege', () => {
    const data = setup(1);
    const rhein = data.electorates.rhein;
    rhein.isClosed = false;
    rhein.privilegeUsed = false;
    rhein.elector = { id: 'el', player: 0, side: 'baron', age: 25 };
    move(data, { type: 'use_privilege', electorate: 'rhein', targetData: { electorate: 'saxony', spaceIndex: 0 } } as Move, 0);
    const [action, push] = lastTwo(data);
    expect(action).toMatch(/used the Rhein privilege to place a free 15-year-old Baron in Duchy of Saxony/);
    expect(push).toMatch(/pushed .*'s knight in Duchy of Saxony back to supply/);
  });
});
