import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { choosePhase3Move } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { ElectorateId, GameData, LifeStage } from '../../viewer/src/types.js';

const noble = (player: number, side: 'baron' | 'couple' = 'baron', age: LifeStage = 15) =>
  ({ id: `n-${Math.random()}`, player, side, age });

/** Player 1 offers a Daughter to player 0's Baron on space 0; player 3 is the Emperor. */
function offer(electorateId: ElectorateId, others: ReturnType<typeof noble>[] = []): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-marriage') as any;
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    electorate.elector = null;
    electorate.grayEminence = null;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
  }
  data.emperorPlayer = 3;
  [noble(0), ...others].forEach((piece, index) => { data.electorates[electorateId].aristocratSpaces[index] = piece; });
  data.phase = 'phase_3_descendants';
  data.pendingDecision = {
    type: 'marriage_offer', activePlayers: [0],
    data: { step: 'respond', proposingPlayer: 1, targetPlayer: 0, electorate: electorateId, spaceIndex: 0 }
  } as any;
  return data;
}
const reply = (data: GameData) => choosePhase3Move(data, 0);

describe('Bot: answering a marriage offer', () => {
  it('declines when its only unmarried Baron would have become archbishop', () => {
    expect(reply(offer('trier'))).toEqual({ type: 'respond_marriage', accept: false });
  });

  it('accepts in an Archdiocese when another Baron can still take the seat', () => {
    expect(reply(offer('trier', [noble(0)]))).toEqual({ type: 'respond_marriage', accept: true });
  });

  it('accepts in a secular electorate, where a Couple can be Elector', () => {
    expect(reply(offer('saxony'))).toEqual({ type: 'respond_marriage', accept: true });
    // Tied with player 1, the extra power point wins the seat.
    expect(reply(offer('saxony', [noble(1)]))).toEqual({ type: 'respond_marriage', accept: true });
  });
});

describe('Bot: offering a Daughter', () => {
  /** Player 0 has a Daughter; only player 1 has Barons. Money at the cap, so the bot always prefers a marriage. */
  function daughter(place: (data: GameData) => void): GameData {
    const data = offer('trier');
    data.electorates.trier.aristocratSpaces[0] = null;
    place(data);
    data.players[0].thalers = 12;
    data.pendingDecision = { type: 'marriage_offer', activePlayers: [0], data: {} } as any;
    return data;
  }
  const picks = (data: GameData) => Array.from({ length: 30 }, () => reply(data) as any);

  it('offers the marriage that will be accepted and helps the opponent least', () => {
    const data = daughter(d => {
      d.electorates.trier.aristocratSpaces[0] = noble(1);  // would refuse: their future archbishop
      d.electorates.saxony.aristocratSpaces[0] = noble(1); // tied with player 2: marriage wins them the seat
      d.electorates.saxony.aristocratSpaces[1] = noble(2, 'baron');
      d.electorates.rhein.aristocratSpaces[0] = noble(1);  // already winning: marriage changes nothing
      d.players[2].victoryPoints = 10;                     // the bot offers to the player with the fewest VP
      d.players[1].victoryPoints = 0;
    });
    expect(new Set(picks(data).map(m => `${m.type} ${m.electorate}`))).toEqual(new Set(['propose_marriage rhein']));
  });

  it('sends her to a convent when the only offer would be refused', () => {
    const data = daughter(d => { d.electorates.trier.aristocratSpaces[0] = noble(1); });
    expect(picks(data).every(m => m.type === 'send_to_convent')).toBe(true);
  });
});
