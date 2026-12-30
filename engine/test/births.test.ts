import { beforeEach, describe, expect, it, vi } from 'vitest';
import { childrenPerBirth, type ChildGender } from '../src/births.js';
import { currentPlayer, dropPlayer, init, move, moveAI } from '../src/index.js';
import { getValidTargetsForMode } from '../src/targets.js';
import { executeDescendantsPhase } from '../src/phases/descendants.js';
import type { ActionCardId, GameData, Knight } from '../src/types.js';
import { ACTION_CARDS } from '../src/constants.js';

// No power changes the birth size yet, so these tests give player 0 twins.
vi.mock('../src/births.js', async importOriginal => {
  const original = await importOriginal<typeof import('../src/births.js')>();
  return { ...original, childrenPerBirth: vi.fn(original.childrenPerBirth) };
});

const card = (color: 'blue' | 'pink') =>
  (Object.keys(ACTION_CARDS) as ActionCardId[]).find(id => ACTION_CARDS[id].color === color)!;

/** Round 2, Phase III, player 0 first with a birth due, and no pieces on aristocrat spaces. */
function birth(color: 'blue' | 'pink'): GameData {
  const data = init(3, [], {}, 'births');
  data.round = 2;
  data.phase = 'phase_3_descendants';
  data.emperorPlayer = 0;
  data.activePlayerIndex = 0;
  data.pendingDecision = null;
  for (const player of data.players) player.actionCardsInPlay = [];
  data.players[0].actionCardsInPlay = [card(color)];
  data.players[0].thalers = 0;
  for (const electorate of Object.values(data.electorates)) electorate.aristocratSpaces.fill(null);
  return data;
}

function addBarons(data: GameData): void {
  data.electorates.saxony.aristocratSpaces[0] = { id: 'b0', player: 1, side: 'baron', age: 25 };
  data.electorates.saxony.aristocratSpaces[1] = { id: 'b1', player: 2, side: 'baron', age: 25 };
}

const twins = (only?: ChildGender) => vi.mocked(childrenPerBirth)
  .mockImplementation((player, gender) => (player.id === 0 && (!only || gender === only) ? 2 : 1));

describe('children per birth', () => {
  beforeEach(() => {
    vi.mocked(childrenPerBirth).mockReset().mockReturnValue(1);
  });

  it('defaults to one child for every player', async () => {
    const original = await vi.importActual<typeof import('../src/births.js')>('../src/births.js');
    for (const gender of ['son', 'daughter'] as const) {
      expect(birth('blue').players.map(player => original.childrenPerBirth(player, gender))).toEqual([1, 1, 1]);
    }
  });

  it('by default, moves on after one Son and stores no progress', () => {
    const data = birth('blue');
    executeDescendantsPhase(data);
    move(data, { type: 'place_son', electorate: 'saxony', spaceIndex: 0 }, 0);
    expect(data.phase).toBe('phase_4_actions');
    expect('childrenResolved' in data).toBe(false);
  });

  it('places two Sons one after the other', () => {
    twins();
    const data = birth('blue');
    const supply = data.players[0].baronsInSupply;
    executeDescendantsPhase(data);
    move(data, { type: 'place_son', electorate: 'saxony', spaceIndex: 0 }, 0);
    expect(data.pendingDecision).toMatchObject({ type: 'place_son', activePlayers: [0] });
    move(data, { type: 'place_son', electorate: 'saxony', spaceIndex: 1 }, 0);
    expect(data.players[0].baronsInSupply).toBe(supply - 2);
    expect(data.phase).toBe('phase_4_actions');
    expect('childrenResolved' in data).toBe(false);
  });

  it.each([
    { only: 'son', sons: 2, daughters: 1 },
    { only: 'daughter', sons: 1, daughters: 2 }
  ] as const)('can double only one gender ($only)', ({ only, sons, daughters }) => {
    twins(only);
    const boys = birth('blue');
    const supply = boys.players[0].baronsInSupply;
    executeDescendantsPhase(boys);
    for (let i = 0; i < sons; i++) {
      expect(boys.phase).toBe('phase_3_descendants');
      move(boys, { type: 'place_son', electorate: 'saxony', spaceIndex: i }, 0);
    }
    expect(boys.phase).toBe('phase_4_actions');
    expect(boys.players[0].baronsInSupply).toBe(supply - sons);

    const girls = birth('pink');
    addBarons(girls);
    executeDescendantsPhase(girls);
    for (let i = 0; i < daughters; i++) {
      expect(girls.phase).toBe('phase_3_descendants');
      move(girls, { type: 'send_to_convent' }, 0);
    }
    expect(girls.phase).toBe('phase_4_actions');
    expect(girls.players[0].thalers).toBe(daughters);

    const automatic = birth('pink');
    executeDescendantsPhase(automatic);
    expect(automatic.players[0].thalers).toBe(daughters);
  });

  it('skips the second Son when the supply is empty', () => {
    twins();
    const data = birth('blue');
    data.players[0].baronsInSupply = 1;
    executeDescendantsPhase(data);
    move(data, { type: 'place_son', electorate: 'saxony', spaceIndex: 0 }, 0);
    expect(data.phase).toBe('phase_4_actions');
    expect(data.log.some(entry => entry.message.includes('no Barons left in supply'))).toBe(true);
    expect('childrenResolved' in data).toBe(false);
  });

  it('skips the second Son when the first took the last space', () => {
    twins();
    const data = birth('blue');
    for (const electorate of Object.values(data.electorates)) {
      electorate.aristocratSpaces = electorate.aristocratSpaces.map((_, i) => ({ id: `${electorate.id}${i}`, player: 1, side: 'couple', age: 25 }));
    }
    const knight: Knight = { id: 'k', player: 1 };
    data.electorates.saxony.aristocratSpaces[0] = knight;
    executeDescendantsPhase(data);
    move(data, { type: 'place_son', electorate: 'saxony', spaceIndex: 0 }, 0);
    expect(data.phase).toBe('phase_4_actions');
    expect(data.log.some(entry => entry.message.includes('no free aristocrat space'))).toBe(true);
  });

  it('sends both Daughters to a convent when no Baron is eligible', () => {
    twins();
    const data = birth('pink');
    executeDescendantsPhase(data);
    expect(data.players[0].thalers).toBe(2);
    expect(data.phase).toBe('phase_4_actions');
  });

  it('lets each Daughter be married or sent to a convent separately', () => {
    twins();
    const data = birth('pink');
    addBarons(data);
    const vp = data.players[0].victoryPoints;
    executeDescendantsPhase(data);
    move(data, { type: 'propose_marriage', targetPlayer: 1, electorate: 'saxony', spaceIndex: 0 }, 0);
    move(data, { type: 'respond_marriage', accept: true }, 1);
    expect(data.pendingDecision).toMatchObject({ activePlayers: [0], data: { step: 'propose_or_convent' } });
    move(data, { type: 'send_to_convent' }, 0);
    expect(data.players[0].victoryPoints).toBe(vp + 1);
    expect(data.players[0].thalers).toBe(1);
    expect(data.phase).toBe('phase_4_actions');
  });

  it('does not let the second Daughter be offered to the Baron who declined the first', () => {
    twins();
    const data = birth('pink');
    addBarons(data);
    executeDescendantsPhase(data);
    move(data, { type: 'propose_marriage', targetPlayer: 1, electorate: 'saxony', spaceIndex: 0 }, 0);
    move(data, { type: 'respond_marriage', accept: false }, 1);
    expect(getValidTargetsForMode(data, 'opponent_baron', 0).map(target => target.spaceIndex)).toEqual([1]);
    expect(() => move(data, { type: 'propose_marriage', targetPlayer: 1, electorate: 'saxony', spaceIndex: 0 }, 0))
      .toThrow('already declined');
    move(data, { type: 'propose_marriage', targetPlayer: 2, electorate: 'saxony', spaceIndex: 1 }, 0);
    move(data, { type: 'respond_marriage', accept: true }, 2);
    expect(data.phase).toBe('phase_4_actions');
    expect('declinedBarons' in data).toBe(false);
  });

  it('still allows another Baron of the player who declined', () => {
    twins();
    const data = birth('pink');
    addBarons(data);
    data.electorates.saxony.aristocratSpaces[2] = { id: 'b2', player: 1, side: 'baron', age: 25 };
    executeDescendantsPhase(data);
    move(data, { type: 'propose_marriage', targetPlayer: 1, electorate: 'saxony', spaceIndex: 0 }, 0);
    move(data, { type: 'respond_marriage', accept: false }, 1);
    move(data, { type: 'propose_marriage', targetPlayer: 1, electorate: 'saxony', spaceIndex: 2 }, 0);
    expect(data.pendingDecision).toMatchObject({ activePlayers: [1], data: { step: 'respond', spaceIndex: 2 } });
  });

  it('sends the second Daughter to a convent when the only Baron declined the first', () => {
    twins();
    const data = birth('pink');
    addBarons(data);
    data.electorates.saxony.aristocratSpaces[1] = null;
    executeDescendantsPhase(data);
    move(data, { type: 'propose_marriage', targetPlayer: 1, electorate: 'saxony', spaceIndex: 0 }, 0);
    move(data, { type: 'respond_marriage', accept: false }, 1);
    expect(data.players[0].thalers).toBe(2);
    expect(data.phase).toBe('phase_4_actions');
  });

  it('keeps the second Daughter when the first respondent drops', () => {
    twins();
    const data = birth('pink');
    addBarons(data);
    executeDescendantsPhase(data);
    move(data, { type: 'propose_marriage', targetPlayer: 1, electorate: 'saxony', spaceIndex: 0 }, 0);
    dropPlayer(data, 1);
    expect(data.players[0].thalers).toBe(1);
    expect(data.pendingDecision).toMatchObject({ activePlayers: [0], data: { step: 'propose_or_convent' } });
  });

  it('does not carry progress to the next player when the parent drops between children', () => {
    twins();
    const data = birth('blue');
    data.emperorPlayer = 2; // not the player who drops; player 0 is first in turn order after them
    data.players[1].actionCardsInPlay = [card('blue')];
    executeDescendantsPhase(data);
    move(data, { type: 'place_son', electorate: 'saxony', spaceIndex: 0 }, 0);
    dropPlayer(data, 0);
    expect('childrenResolved' in data).toBe(false);
    expect(data.pendingDecision).toMatchObject({ type: 'place_son', activePlayers: [1] });
  });

  it.each([false, true])('gives the others their descendants when the Emperor drops in Phase III (after acting: %s)', acted => {
    const data = birth('blue');
    for (const player of data.players) player.actionCardsInPlay = [card('blue')];
    executeDescendantsPhase(data);
    if (acted) move(data, { type: 'place_son', electorate: 'saxony', spaceIndex: 0 }, 0);
    dropPlayer(data, 0);
    expect(data.emperorPlayer).toBe(1);
    expect(data.pendingDecision).toMatchObject({ type: 'place_son', activePlayers: [1] });
    move(data, { type: 'place_son', electorate: 'saxony', spaceIndex: 1 }, 1);
    expect(data.pendingDecision).toMatchObject({ type: 'place_son', activePlayers: [2] });
    move(data, { type: 'place_son', electorate: 'saxony', spaceIndex: 2 }, 2);
    expect(data.phase).toBe('phase_4_actions');
    expect(data.activePlayerIndex).toBe(1);
    expect('descendantsEndSeat' in data).toBe(false);
  });

  it('still finishes Phase III when the Emperor and then their successor drop', () => {
    const data = init(4, [], {}, 'births-drops');
    Object.assign(data, { round: 2, phase: 'phase_3_descendants', emperorPlayer: 0, activePlayerIndex: 0, pendingDecision: null });
    for (const electorate of Object.values(data.electorates)) electorate.aristocratSpaces.fill(null);
    for (const player of data.players) player.actionCardsInPlay = [card('blue')];
    executeDescendantsPhase(data);
    dropPlayer(data, 0);
    dropPlayer(data, 1);
    expect(data.pendingDecision).toMatchObject({ type: 'place_son', activePlayers: [2] });
    move(data, { type: 'place_son', electorate: 'saxony', spaceIndex: 0 }, 2);
    move(data, { type: 'place_son', electorate: 'saxony', spaceIndex: 1 }, 3);
    expect(data.phase).toBe('phase_4_actions');
    expect(data.activePlayerIndex).toBe(2);
  });

  it.each(['blue', 'pink'] as const)('bots resolve every child (%s)', color => {
    twins();
    const data = birth(color);
    if (color === 'pink') addBarons(data);
    executeDescendantsPhase(data);
    let moves = 0;
    while (data.phase === 'phase_3_descendants' && moves < 10) {
      moveAI(data, [currentPlayer(data)].flat()[0]!);
      moves++;
    }
    expect(data.phase).toBe('phase_4_actions');
    expect(moves).toBeGreaterThanOrEqual(2);
  });
});
