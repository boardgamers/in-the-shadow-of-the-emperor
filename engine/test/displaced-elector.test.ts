import { describe, it, expect } from 'vitest';
import { init } from '../src/index.js';
import { executeNewElectorsPhase } from '../src/phases/electors.js';
import type { GameData, LifeStage } from '../src/types.js';

const baron = (player: number, id: string, age: LifeStage = 25) => ({ id, player, side: 'baron' as const, age });
const couple = (player: number, id: string, age: LifeStage = 25) => ({ id, player, side: 'couple' as const, age });
const knight = (player: number, id: string) => ({ id, player });

/**
 * Phase V on an empty board except Trier (4 aristocrat spaces, spiritual).
 * Seats: 0 Sapphire, 1 Gold, 2 Ruby, 3 Emerald. Ruby is the sitting Trier Elector; Emerald is the
 * Emperor, with no presence there.
 */
function trierBoard(spaces: GameData['electorates']['trier']['aristocratSpaces']): GameData {
  const data = init(4, [], {}, 'test-displaced-elector') as GameData;
  for (const electorate of Object.values(data.electorates)) {
    electorate.elector = null;
    electorate.grayEminence = null;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
  }
  ['Sapphire', 'Gold', 'Ruby', 'Emerald'].forEach((name, seat) => { data.players[seat].name = name; });
  for (const player of data.players) player.actionCardsUsedThisRound = [];
  data.emperorPlayer = 3;
  data.phase = 'phase_5_new_electors';
  data.pendingDecision = null;
  const trier = data.electorates.trier;
  trier.isClosed = false;
  trier.elector = baron(2, 'ruby-elector', 35);
  trier.aristocratSpaces = spaces;
  return data;
}

const messages = (data: GameData) => data.log.map(entry => entry.message);

describe('Phase V: an Elector who loses the seat', () => {
  it('moves to an empty aristocrat space, and the log says so', () => {
    // Gold (1) leads 4 PP to Ruby's 1, but has only Couples: it cannot take a spiritual seat.
    const data = trierBoard([couple(1, 'g1'), couple(1, 'g2'), null, null]);
    executeNewElectorsPhase(data);

    const trier = data.electorates.trier;
    expect(trier.elector).toBeNull();
    expect(trier.aristocratSpaces.some(piece => piece?.id === 'ruby-elector')).toBe(true);
    expect(messages(data)).toContain(
      "Archdiocese of Trier: Gold has the most power (4 PP) but cannot take the seat: an archbishop must be an unmarried Baron and Gold has only Couples there. The Elector seat is left empty."
    );
    expect(messages(data)).toContain("Ruby's former Elector, a 35-year-old Baron, moves to an aristocrat space in Archdiocese of Trier.");
  });

  it('pushes away a knight when every space is taken, an opponent\'s before its own', () => {
    const data = trierBoard([couple(1, 'g1'), couple(1, 'g2'), knight(2, 'ruby-knight'), knight(1, 'gold-knight')]);
    const goldKnights = data.players[1].knightsInSupply;
    executeNewElectorsPhase(data);

    const spaces = data.electorates.trier.aristocratSpaces;
    expect(spaces[3]?.id).toBe('ruby-elector');
    expect(spaces[2]?.id).toBe('ruby-knight');
    expect(data.players[1].knightsInSupply).toBe(goldKnights + 1);
    expect(messages(data)).toContain(
      "Ruby's former Elector, a 35-year-old Baron, moves to an aristocrat space in Archdiocese of Trier, pushing Gold's knight back to supply."
    );
  });

  it('pushes its owner\'s own knight when that is the only knight', () => {
    const data = trierBoard([couple(1, 'g1'), couple(1, 'g2'), couple(0, 's1'), knight(2, 'ruby-knight')]);
    const rubyKnights = data.players[2].knightsInSupply;
    executeNewElectorsPhase(data);

    expect(data.electorates.trier.aristocratSpaces[3]?.id).toBe('ruby-elector');
    expect(data.players[2].knightsInSupply).toBe(rubyKnights + 1);
    expect(messages(data)).toContain(
      "Ruby's former Elector, a 35-year-old Baron, moves to an aristocrat space in Archdiocese of Trier, pushing their own knight back to supply."
    );
  });

  it('returns to supply when every space holds an aristocrat', () => {
    const data = trierBoard([couple(1, 'g1'), couple(1, 'g2'), couple(0, 's1'), couple(0, 's2')]);
    data.electorates.trier.aristocratSpaces[3] = couple(1, 'g3'); // Gold 6 PP, Sapphire 2 PP
    const rubyBarons = data.players[2].baronsInSupply;
    executeNewElectorsPhase(data);

    expect(data.electorates.trier.elector).toBeNull();
    expect(data.players[2].baronsInSupply).toBe(rubyBarons + 1);
    expect(messages(data)).toContain(
      "Ruby's former Elector, a 35-year-old Baron, returns to Ruby's supply: every aristocrat space in Archdiocese of Trier is taken by aristocrats."
    );
  });

  it('takes the space freed by the new Elector', () => {
    // Gold leads (3 PP) with one Baron, which takes the seat; the board is full, so Ruby's
    // Elector can only go to the space that Baron frees.
    const data = trierBoard([baron(1, 'g1', 15), couple(1, 'g2'), couple(0, 's1'), knight(2, 'ruby-knight')]);
    executeNewElectorsPhase(data);

    const trier = data.electorates.trier;
    expect(trier.elector?.player).toBe(1);
    expect(trier.aristocratSpaces[0]?.id).toBe('ruby-elector');
    expect(trier.aristocratSpaces[3]?.id).toBe('ruby-knight');
    const log = messages(data);
    const seated = log.findIndex(message => message.startsWith('Archdiocese of Trier: Gold has the most power'));
    expect(seated).toBeGreaterThanOrEqual(0);
    expect(log[seated + 1]).toBe("Ruby's former Elector, a 35-year-old Baron, moves to an aristocrat space in Archdiocese of Trier.");
  });
});
