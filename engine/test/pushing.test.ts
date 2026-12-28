import { describe, expect, it } from 'vitest';
import { init, move } from '../src/index.js';
import { canBePushed, canEnterSpace, canPush, pushOutKnight } from '../src/pushing.js';
import type { Aristocrat, GameData, Knight, Move } from '../src/types.js';

const baron: Aristocrat = { id: 'b', player: 1, side: 'baron', age: 25 };
const knight: Knight = { id: 'k', player: 1 };

/** Saxony full: player 1's knight on space 0, their Barons elsewhere. */
function fullSaxony(): GameData {
  const data = init(4, [], {}, 'pushing') as GameData;
  const saxony = data.electorates.saxony;
  saxony.aristocratSpaces = saxony.aristocratSpaces.map((_, i) => (i === 0 ? { ...knight } : { ...baron, id: `b${i}` }));
  return data;
}

describe('pushing rules', () => {
  it('lets aristocrats push and knights be pushed, not the reverse', () => {
    const data = fullSaxony();
    expect(canPush(data, baron)).toBe(true);
    expect(canBePushed(data, baron)).toBe(false);
    expect(canPush(data, knight)).toBe(false);
    expect(canBePushed(data, knight)).toBe(true);
  });

  it('in a full electorate, only an aristocrat can enter, and only on a knight', () => {
    const data = fullSaxony();
    const saxony = data.electorates.saxony;
    expect(canEnterSpace(data, saxony, 0, { player: 0, side: 'baron' })).toBe(true);
    expect(canEnterSpace(data, saxony, 1, { player: 0, side: 'baron' })).toBe(false);
    expect(canEnterSpace(data, saxony, 0, { player: 0 })).toBe(false);
    expect(canEnterSpace(data, saxony, 99, { player: 0, side: 'baron' })).toBe(false);
  });

  it('with an empty space, only that space can be entered', () => {
    const data = fullSaxony();
    const saxony = data.electorates.saxony;
    saxony.aristocratSpaces[1] = null;
    expect(canEnterSpace(data, saxony, 0, { player: 0, side: 'baron' })).toBe(false);
    expect(canEnterSpace(data, saxony, 1, { player: 0, side: 'baron' })).toBe(true);
    expect(canEnterSpace(data, saxony, 1, { player: 0 })).toBe(true);
  });

  it('returns a pushed knight to its owner', () => {
    const data = fullSaxony();
    const before = data.players[1].knightsInSupply;
    expect(pushOutKnight(data, data.electorates.saxony, 0)?.player).toBe(1);
    expect(data.players[1].knightsInSupply).toBe(before + 1);
    expect(data.electorates.saxony.aristocratSpaces[0]).toBeNull();
  });

  it('rejects a knight placed on an occupied space', () => {
    const data = fullSaxony();
    data.phase = 'phase_4_actions';
    data.pendingDecision = null;
    data.activePlayerIndex = 0;
    const place: Move = { type: 'place_or_move_knight', to: { electorate: 'saxony', spaceType: 'aristocrat', spaceIndex: 0 } };
    expect(() => move(data, place, 0)).toThrow(/occupied/);
  });
});
