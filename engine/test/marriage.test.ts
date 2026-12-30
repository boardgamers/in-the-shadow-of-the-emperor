import { beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptsMarriage, chooseBotMove } from '../src/bot.js';
import { childrenPerBirth } from '../src/births.js';
import { currentPlayer, init, logLength, move } from '../src/index.js';
import { canBeDeclined } from '../src/marriage.js';
import { executeDescendantsPhase } from '../src/phases/descendants.js';
import type { Aristocrat, GameData, Move } from '../src/types.js';

// No power forces marriages or gives twins yet, so these tests switch them on for player 0.
vi.mock('../src/marriage.js', async importOriginal => {
  const original = await importOriginal<typeof import('../src/marriage.js')>();
  return { ...original, canBeDeclined: vi.fn(original.canBeDeclined) };
});
vi.mock('../src/births.js', async importOriginal => {
  const original = await importOriginal<typeof import('../src/births.js')>();
  return { ...original, childrenPerBirth: vi.fn(original.childrenPerBirth) };
});

/** Round 2, Phase III: player 0 has a Daughter; players 1 and 2 each have a Baron in Saxony. */
function daughter(): GameData {
  const data = init(3, [], {}, 'marriage');
  Object.assign(data, { round: 2, phase: 'phase_3_descendants', emperorPlayer: 0, activePlayerIndex: 0, pendingDecision: null });
  for (const player of data.players) player.actionCardsInPlay = [];
  data.players[0].actionCardsInPlay = ['foreign_kings_daughter'];
  data.players[0].thalers = 12; // at the cap, bots always prefer marriage
  for (const electorate of Object.values(data.electorates)) electorate.aristocratSpaces.fill(null);
  data.electorates.saxony.aristocratSpaces[0] = { id: 'b0', player: 1, side: 'baron', age: 25 };
  data.electorates.saxony.aristocratSpaces[1] = { id: 'b1', player: 2, side: 'baron', age: 35 };
  executeDescendantsPhase(data);
  return data;
}

const offer = (targetPlayer: number, spaceIndex: number): Move =>
  ({ type: 'propose_marriage', targetPlayer, electorate: 'saxony', spaceIndex });
const side = (data: GameData, spaceIndex: number) =>
  (data.electorates.saxony.aristocratSpaces[spaceIndex] as Aristocrat).side;
const force = () => vi.mocked(canBeDeclined).mockImplementation(player => player.id !== 0);

describe('declining marriages', () => {
  beforeEach(() => {
    vi.mocked(canBeDeclined).mockReset().mockReturnValue(true);
    vi.mocked(childrenPerBirth).mockReset().mockReturnValue(1);
  });

  it('is allowed by default for every proposer', async () => {
    const original = await vi.importActual<typeof import('../src/marriage.js')>('../src/marriage.js');
    const data = daughter();
    expect(data.players.map(original.canBeDeclined)).toEqual([true, true, true]);
    move(data, offer(1, 0), 0);
    expect(currentPlayer(data)).toBe(1);
    expect(side(data, 0)).toBe('baron');
  });

  it('marries at once, without asking, when the offer cannot be declined', () => {
    force();
    const data = daughter();
    const vp = data.players[0].victoryPoints;
    const length = logLength(data);
    move(data, offer(1, 0), 0);
    expect(side(data, 0)).toBe('couple');
    expect(data.players[0].victoryPoints).toBe(vp + 1);
    expect(data.pendingDecision).toBeNull();
    expect(data.phase).toBe('phase_4_actions');
    expect(logLength(data)).toBe(length + 1);
    expect(data.log.some(entry => entry.message.includes('could not decline'))).toBe(true);
  });

  it('still allows the convent', () => {
    force();
    const data = daughter();
    data.players[0].thalers = 3;
    move(data, { type: 'send_to_convent' }, 0);
    expect(data.players[0].thalers).toBe(4);
    expect(side(data, 0)).toBe('baron');
  });

  it('works for each of two Daughters', () => {
    force();
    vi.mocked(childrenPerBirth).mockReturnValue(2);
    const data = daughter();
    const vp = data.players[0].victoryPoints;
    move(data, offer(1, 0), 0);
    expect(data.pendingDecision).toMatchObject({ activePlayers: [0], data: { step: 'propose_or_convent' } });
    expect(() => move(data, offer(1, 0), 0)).toThrow();
    move(data, offer(2, 1), 0);
    expect(data.players[0].victoryPoints).toBe(vp + 2);
    expect(data.phase).toBe('phase_4_actions');
  });

  it('lets bots offer to a Baron whose owner would refuse only when they cannot', () => {
    const data = daughter();
    // Trier is spiritual: marrying off player 1's leading Baron there costs them the seat.
    for (const electorate of Object.values(data.electorates)) {
      electorate.elector = null;
      electorate.aristocratSpaces.fill(null);
      electorate.castleSpaces.fill(null);
      electorate.citySpaces.fill(null);
    }
    data.electorates.trier.aristocratSpaces[0] = { id: 'b0', player: 1, side: 'baron', age: 25 };
    expect(acceptsMarriage(data, 1, 'trier', 0)).toBe(false);
    expect(chooseBotMove(data, 0)).toEqual({ type: 'send_to_convent' });
    force();
    expect(chooseBotMove(data, 0)).toMatchObject({ type: 'propose_marriage', electorate: 'trier', spaceIndex: 0 });
  });
});
