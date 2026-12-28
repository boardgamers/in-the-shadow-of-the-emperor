import { describe, it, expect } from 'vitest';
import { init, move, currentPlayer } from '../src/index.js';
import { executeIncomePhase } from '../src/phases/income.js';
import { executeAgingPhase } from '../src/phases/aging.js';
import { tallyPowerPoints } from '../src/phases/electors.js';
import type { Aristocrat, Knight, City } from '../src/types.js';

describe('Game Phases Unit Tests', () => {
  it('Phase I: Income calculation with cities and Saxony bonus', () => {
    const data = init(4, [], {}, 'test-income');
    // Set players to 0 thalers for clean testing
    for (const p of data.players) p.thalers = 0;

    // Give player 1 a city in Trier
    data.electorates.trier.citySpaces[0] = {
      id: 'city-1',
      player: 1
    };

    // Make player 0 the Elector of Trier (controls player 1's city)
    data.electorates.trier.elector = {
      id: 'elector-p0',
      player: 0,
      side: 'baron',
      age: 25
    };

    // Make player 2 the Elector of Saxony (+2 thalers bonus)
    data.electorates.saxony.elector = {
      id: 'elector-p2',
      player: 2,
      side: 'baron',
      age: 25
    };

    executeIncomePhase(data);

    // Player 0: 6 basic + 1 foreign city in Trier = 7
    expect(data.players[0].thalers).toBe(7);

    // Player 1: 6 basic + 1 own city = 7
    expect(data.players[1].thalers).toBe(7);

    // Player 2: 6 basic + 2 Saxony privilege = 8
    expect(data.players[2].thalers).toBe(8);

    // Player 3: 6 basic = 6
    expect(data.players[3].thalers).toBe(6);
  });

  it('Phase II: Aging rotates ages and kills aristocrats at 45', () => {
    const data = init(4, [], {}, 'test-aging');

    // Place nobles at different life stages in Trier
    // Ensure all other nobles of player 1 are young so only noble-45 dies
    for (const el of Object.values(data.electorates)) {
      if (el.elector && el.elector.player === 1) el.elector.age = 25;
      for (const space of el.aristocratSpaces) {
        if (space && 'side' in space && space.player === 1) space.age = 25;
      }
    }
    data.electorates.trier.aristocratSpaces[0] = {
      id: 'noble-15',
      player: 1,
      side: 'baron',
      age: 15
    };
    data.electorates.trier.aristocratSpaces[1] = {
      id: 'noble-25',
      player: 1,
      side: 'baron',
      age: 25
    };
    data.electorates.trier.aristocratSpaces[2] = {
      id: 'noble-35',
      player: 1,
      side: 'baron',
      age: 35
    };
    data.electorates.trier.aristocratSpaces[3] = {
      id: 'noble-45',
      player: 1,
      side: 'baron',
      age: 45
    };

    const initialSupply = data.players[1].baronsInSupply;

    executeAgingPhase(data);

    // 15 -> 25
    expect((data.electorates.trier.aristocratSpaces[0] as Aristocrat).age).toBe(25);
    // 25 -> 35
    expect((data.electorates.trier.aristocratSpaces[1] as Aristocrat).age).toBe(35);
    // 35 -> 45
    expect((data.electorates.trier.aristocratSpaces[2] as Aristocrat).age).toBe(45);
    // 45 dies and is removed
    expect(data.electorates.trier.aristocratSpaces[3]).toBeNull();
    // Supply increased by 1 for the dead noble
    expect(data.players[1].baronsInSupply).toBe(initialSupply + 1);
  });

  it('Phase V: Power Points calculation correctly weights pieces', () => {
    const data = init(4, [], {}, 'test-power');

    // Clear Trier
    data.electorates.trier.aristocratSpaces.fill(null);
    data.electorates.trier.citySpaces.fill(null);
    data.electorates.trier.castleSpaces.fill(null);
    data.electorates.trier.elector = null;

    // Player 0: 1 Couple (2 PP) + 1 Knight (1 PP) = 3 PP
    data.electorates.trier.aristocratSpaces[0] = {
      id: 'n-0',
      player: 0,
      side: 'couple',
      age: 25
    };
    data.electorates.trier.aristocratSpaces[1] = {
      id: 'k-0',
      player: 0
    } as any;

    // Player 1: 1 Baron (1 PP) + 1 City (1 PP) = 2 PP
    data.electorates.trier.aristocratSpaces[2] = {
      id: 'n-1',
      player: 1,
      side: 'baron',
      age: 25
    };
    data.electorates.trier.citySpaces[0] = {
      id: 'c-1',
      player: 1
    };

    const tallies = tallyPowerPoints(data.electorates.trier, data.emperorPlayer, 4);

    expect(tallies[0].player).toBe(0);
    expect(tallies[0].points).toBe(3);

    expect(tallies[1].player).toBe(1);
    expect(tallies[1].points).toBe(2);
  });

  it('Phase IV: Players can buy cards, place knights, and pass', () => {
    const data = init(4, [], {}, 'test-actions');

    // Ensure we are in Phase IV
    data.phase = 'phase_4_actions';
    data.activePlayerIndex = 0;

    // Player 0 buys Indulgence (+1 VP, costs 2 thalers)
    const initialVp = data.players[0].victoryPoints;
    const initialThalers = data.players[0].thalers;

    move(data, { type: 'buy_action_card', cardId: 'indulgence' }, 0);

    expect(data.players[0].victoryPoints).toBe(initialVp + 1);
    expect(data.players[0].thalers).toBe(initialThalers - 2);

    // Active player moves to next player (Player 1)
    expect(currentPlayer(data)).toBe(1);

    // Player 1 passes
    move(data, { type: 'pass_action_phase' }, 1);
    expect(data.players[1].hasPassedActionPhase).toBe(true);

    // Active player moves to Player 2
    expect(currentPlayer(data)).toBe(2);
  });

  it('Phase IV: Doctor card and Köln privilege restrictions on age 15 nobles', () => {
    const data = init(4, [], {}, 'test-doctor');
    data.phase = 'phase_4_actions';
    data.activePlayerIndex = 0;

    // Place an own 15-year-old noble in Trier
    data.electorates.trier.aristocratSpaces[0] = {
      id: 'baron-p0-15',
      player: 0,
      side: 'baron',
      age: 15
    };

    // Place an own 25-year-old noble in Trier
    data.electorates.trier.aristocratSpaces[1] = {
      id: 'baron-p0-25',
      player: 0,
      side: 'baron',
      age: 25
    };

    // Place an opponent (player 1) 15-year-old noble in Trier
    data.electorates.trier.aristocratSpaces[2] = {
      id: 'baron-p1-15',
      player: 1,
      side: 'baron',
      age: 15
    };

    const initialThalers = data.players[0].thalers;

    // 1. Attempting to use Doctor on own 15-year-old noble should throw error and NOT spend thalers
    expect(() => {
      move(data, {
        type: 'buy_action_card',
        cardId: 'doctor',
        targetData: {
          electorate: 'trier',
          spaceIndex: 0
        }
      }, 0);
    }).toThrow(/Cannot use Doctor on your own 15-year-old noble/);

    expect(data.players[0].thalers).toBe(initialThalers);
    expect((data.electorates.trier.aristocratSpaces[0] as Aristocrat).age).toBe(15);

    // 2. Doctor on opponent's 15-year-old noble should succeed and age them to 25
    move(data, {
      type: 'buy_action_card',
      cardId: 'doctor',
      targetData: {
        electorate: 'trier',
        spaceIndex: 2
      }
    }, 0);

    expect((data.electorates.trier.aristocratSpaces[2] as Aristocrat).age).toBe(25);
    expect(data.players[0].thalers).toBe(initialThalers - 1); // Doctor costs 1 Thaler

    // 3. Reset turn to player 0 to test healing own 25-year-old noble
    data.activePlayerIndex = 0;
    move(data, {
      type: 'buy_action_card',
      cardId: 'doctor',
      targetData: {
        electorate: 'trier',
        spaceIndex: 1
      }
    }, 0);

    expect((data.electorates.trier.aristocratSpaces[1] as Aristocrat).age).toBe(15);
  });

  it('Phase IV: Aristocrat can only push a knight if no empty space exists in the electorate', () => {
    const data = init(4, [], {}, 'test-push-knight');
    data.phase = 'phase_4_actions';
    data.activePlayerIndex = 0;

    // In Trier: space 0 is empty (null), space 1 has a knight belonging to player 1
    data.electorates.trier.aristocratSpaces[0] = null;
    data.electorates.trier.aristocratSpaces[1] = {
      id: 'knight-p1',
      player: 1
    };

    const initialKnightsP1 = data.players[1].knightsInSupply;

    // 1. Attempting to place Permit on space 1 (pushing knight) when space 0 is empty must FAIL
    expect(() => {
      move(data, {
        type: 'buy_action_card',
        cardId: 'permit',
        targetData: {
          electorate: 'trier',
          spaceIndex: 1,
          side: 'baron'
        }
      }, 0);
    }).toThrow(/An aristocrat can only push a knight if there is no empty space/);

    expect(data.players[1].knightsInSupply).toBe(initialKnightsP1);

    // 2. Now fill all other spaces in Trier with Aristocrats so there are NO empty spaces left in Trier
    data.electorates.trier.aristocratSpaces[0] = {
      id: 'baron-p2',
      player: 2,
      side: 'baron',
      age: 25
    };
    data.electorates.trier.aristocratSpaces[2] = {
      id: 'baron-p3',
      player: 3,
      side: 'baron',
      age: 25
    };
    data.electorates.trier.aristocratSpaces[3] = {
      id: 'baron-p2-b',
      player: 2,
      side: 'baron',
      age: 35
    };

    // 3. Now placing Permit on space 1 should succeed and push player 1's knight back to supply
    move(data, {
      type: 'buy_action_card',
      cardId: 'permit',
      targetData: {
        electorate: 'trier',
        spaceIndex: 1,
        side: 'baron'
      }
    }, 0);

    expect(data.players[1].knightsInSupply).toBe(initialKnightsP1 + 1);
    const newPiece = data.electorates.trier.aristocratSpaces[1] as Aristocrat;
    expect(newPiece.player).toBe(0);
    expect(newPiece.side).toBe('baron');
  });
});
