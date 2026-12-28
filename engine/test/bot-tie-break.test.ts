import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { choosePhase5Move } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { GameData } from '../../viewer/src/types.js';

/** Emperor (3) must break a tie in Trier between players 1 and 2. */
function trierTie(): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-tie-break') as any;
  const trier = data.electorates.trier;
  trier.isClosed = false;
  trier.elector = null;
  trier.grayEminence = null;
  trier.aristocratSpaces = trier.aristocratSpaces.map(() => null);
  trier.aristocratSpaces[0] = { id: 'a', player: 1, side: 'baron', age: 15 };
  trier.aristocratSpaces[1] = { id: 'b', player: 2, side: 'baron', age: 15 };
  data.emperorPlayer = 3;
  data.rivalPlayer = null;
  data.players.forEach(p => { p.victoryPoints = 10; });
  data.phase = 'phase_5_new_electors';
  data.pendingDecision = {
    type: 'tie_break',
    activePlayers: [3],
    data: { electorate: 'trier', tiedPlayers: [1, 2], tiedScore: 1 }
  };
  return data;
}

describe('Bot: Emperor tie-breaks leave the seat empty when possible', () => {
  it('picks the tied player who cannot take the seat, even when they have more VP', () => {
    const data = trierTie();
    data.electorates.trier.aristocratSpaces[1] = { id: 'b', player: 2, side: 'couple', age: 15 }; // archbishops must be unmarried
    data.players[2].victoryPoints = 20;
    expect(choosePhase5Move(data, 3)).toEqual({ type: 'tie_break_elector', electorate: 'trier', chosenPlayer: 2 });
  });

  it('falls back to the weakest player when every tied player can take the seat', () => {
    const data = trierTie();
    data.players[1].victoryPoints = 5;
    expect(choosePhase5Move(data, 3)).toEqual({ type: 'tie_break_elector', electorate: 'trier', chosenPlayer: 1 });
  });

  it('still takes the seat itself when the Emperor is tied and eligible', () => {
    const data = trierTie();
    data.electorates.trier.aristocratSpaces[1] = { id: 'b', player: 3, side: 'baron', age: 15 };
    data.pendingDecision!.data!.tiedPlayers = [1, 3];
    data.electorates.trier.aristocratSpaces[2] = { id: 'c', player: 1, side: 'couple', age: 15 };
    expect(choosePhase5Move(data, 3)).toEqual({ type: 'tie_break_elector', electorate: 'trier', chosenPlayer: 3 });
  });
});
