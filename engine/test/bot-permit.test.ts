import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { hasBaronInElectorate, countBaronsInElectorate, choosePhase4Move, choosePermitElectorates, isBotWinningInElectorate } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { ElectorateState, GameData, Move } from '../../viewer/src/types.js';

describe('Bot Permit Spiritual Electorate', () => {
  it('correctly counts barons and identifies when bot has no baron in electorate', () => {
    const mockElectorate: ElectorateState = {
      id: 'koln',
      name: 'Köln',
      category: 'spiritual',
      isClosed: false,
      elector: null,
      privilegeUsed: false,
      aristocratSpaces: [
        { id: 'n1', player: 0, side: 'couple', age: 25 },
        null,
        null,
        null
      ],
      citySpaces: [],
      castleSpaces: []
    };

    expect(countBaronsInElectorate(mockElectorate, 0)).toBe(0);
    expect(hasBaronInElectorate(mockElectorate, 0)).toBe(false);

    // If a baron is placed in aristocrat space
    mockElectorate.aristocratSpaces[1] = { id: 'n2', player: 0, side: 'baron', age: 15 };
    expect(countBaronsInElectorate(mockElectorate, 0)).toBe(1);
    expect(hasBaronInElectorate(mockElectorate, 0)).toBe(true);

    // If elector is bot's baron
    mockElectorate.aristocratSpaces[1] = null;
    mockElectorate.elector = { id: 'e1', player: 0, side: 'baron', age: 45 };
    expect(countBaronsInElectorate(mockElectorate, 0)).toBe(1);
    expect(hasBaronInElectorate(mockElectorate, 0)).toBe(true);

    // If gray eminence is bot's baron
    mockElectorate.elector = null;
    mockElectorate.grayEminence = { id: 'g1', player: 0, side: 'baron', age: 45 };
    expect(countBaronsInElectorate(mockElectorate, 0)).toBe(1);
    expect(hasBaronInElectorate(mockElectorate, 0)).toBe(true);
  });

  it('adds a Baron (not a Couple) when bot uses Permit on a Spiritual Electorate without a Baron from the bot', () => {
    const data: GameData = init(4, [], {}, 'test-permit-spiritual') as any;
    const botPlayer = 1;

    // Give bot plenty of thalers to afford either Baron (3) or Couple (5)
    data.players[botPlayer].thalers = 10;
    data.players[botPlayer].baronsInSupply = 5;

    // Only allow Permit card in supply
    data.cardSupply = {
      permit: 5,
      doctor: 0,
      rival: 0,
      pope: 0,
      church_influence: 0,
      excommunication: 0,
      ordinance: 0,
      promotion: 0,
      foreign_kings_daughter: 0,
      move: 0,
      indulgence: 0,
      knight: 0,
      gray_eminence: 0
    };
    data.players[botPlayer].knightsInSupply = 0;

    // Set up Köln (spiritual) as the only open electorate with space
    for (const [id, e] of Object.entries(data.electorates)) {
      if (id === 'koln') {
        e.isClosed = false;
        e.category = 'spiritual';
        e.elector = null;
        e.grayEminence = null;
        e.aristocratSpaces = [null, null, null, null];
      } else {
        e.isClosed = true;
      }
    }

    // Ensure bot has NO baron on Köln
    expect(hasBaronInElectorate(data.electorates.koln, botPlayer)).toBe(false);

    // Test multiple times to ensure randomized selection never chooses 'couple'
    for (let i = 0; i < 30; i++) {
      const move = choosePhase4Move(data, botPlayer);
      expect(move.type).toBe('buy_action_card');
      if (move.type === 'buy_action_card') {
        expect(move.cardId).toBe('permit');
        expect(move.targetData?.side).toBe('baron');
      }
    }
  });

  it('allows adding a Couple when bot uses Permit on a Spiritual Electorate that already has a Baron from the bot', () => {
    const data: GameData = init(4, [], {}, 'test-permit-spiritual-with-baron') as any;
    const botPlayer = 1;

    data.players[botPlayer].thalers = 10;
    data.players[botPlayer].baronsInSupply = 5;
    data.cardSupply = {
      permit: 5,
      doctor: 0,
      rival: 0,
      pope: 0,
      church_influence: 0,
      excommunication: 0,
      ordinance: 0,
      promotion: 0,
      foreign_kings_daughter: 0,
      move: 0,
      indulgence: 0,
      knight: 0,
      gray_eminence: 0
    };
    data.players[botPlayer].knightsInSupply = 0;

    for (const [id, e] of Object.entries(data.electorates)) {
      if (id === 'koln') {
        e.isClosed = false;
        e.category = 'spiritual';
        // Bot already has a Baron in aristocrat space 0, and player 0 has a Baron in space 1 (tied)
        e.aristocratSpaces = [
          { id: 'b0', player: botPlayer, side: 'baron', age: 15 },
          { id: 'opp', player: 0, side: 'baron', age: 15 },
          null,
          null
        ];
        e.elector = null;
        e.grayEminence = null;
      } else {
        e.isClosed = true;
      }
    }

    expect(hasBaronInElectorate(data.electorates.koln, botPlayer)).toBe(true);

    const chosenSides = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const move = choosePhase4Move(data, botPlayer);
      if (move.type === 'buy_action_card' && move.cardId === 'permit') {
        chosenSides.add(move.targetData?.side as string);
      }
    }

    // Because the bot already has a Baron, it can add either Baron or Couple
    expect(chosenSides.has('couple')).toBe(true);
  });

  it('allows adding a Couple on Secular Electorates even without a Baron from the bot', () => {
    const data: GameData = init(4, [], {}, 'test-permit-secular') as any;
    const botPlayer = 1;

    data.players[botPlayer].thalers = 10;
    data.players[botPlayer].baronsInSupply = 5;
    data.cardSupply = {
      permit: 5,
      doctor: 0,
      rival: 0,
      pope: 0,
      church_influence: 0,
      excommunication: 0,
      ordinance: 0,
      promotion: 0,
      foreign_kings_daughter: 0,
      move: 0,
      indulgence: 0,
      knight: 0,
      gray_eminence: 0
    };
    data.players[botPlayer].knightsInSupply = 0;

    // Set up Bohemia (secular) as the only open electorate
    for (const [id, e] of Object.entries(data.electorates)) {
      if (id === 'bohemia') {
        e.isClosed = false;
        e.category = 'secular';
        e.aristocratSpaces = [null, null, null, null, null];
        e.elector = null;
        e.grayEminence = null;
      } else {
        e.isClosed = true;
      }
    }

    expect(hasBaronInElectorate(data.electorates.bohemia, botPlayer)).toBe(false);

    const chosenSides = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const move = choosePhase4Move(data, botPlayer);
      if (move.type === 'buy_action_card' && move.cardId === 'permit') {
        chosenSides.add(move.targetData?.side as string);
      }
    }

    // On secular electorates, Couple is allowed even without a Baron
    expect(chosenSides.has('couple')).toBe(true);
  });

  describe('Permit and Rhein Privilege Target Logic Priorities', () => {
    it('Priority 0: Hard Exclusion skips any electorate where the bot is winning', () => {
      const data: GameData = init(4, [], {}, 'test-priority-0') as any;
      const botPlayer = 1;

      // Close all electorates except Koln and Bohemia
      for (const [id, e] of Object.entries(data.electorates)) {
        if (id === 'koln' || id === 'bohemia') {
          e.isClosed = false;
          e.elector = null;
          e.grayEminence = null;
          e.aristocratSpaces = [null, null, null, null];
        } else {
          e.isClosed = true;
        }
      }

      // In Koln, bot has 2 PP and opponents have 0 -> bot is winning
      data.electorates.koln.aristocratSpaces[0] = { id: 'c1', player: botPlayer, side: 'couple', age: 25 };
      expect(isBotWinningInElectorate(data, 'koln', botPlayer)).toBe(true);

      // In Bohemia, opponent has 1 PP, bot has 0 PP -> bot is not winning
      data.electorates.bohemia.aristocratSpaces[0] = { id: 'b1', player: 0, side: 'baron', age: 15 };
      expect(isBotWinningInElectorate(data, 'bohemia', botPlayer)).toBe(false);

      const targets = [
        { electorateId: 'koln', spaceIndex: 1, spaceType: 'aristocrat' },
        { electorateId: 'bohemia', spaceIndex: 1, spaceType: 'aristocrat' }
      ] as any;

      const chosen = choosePermitElectorates(data, botPlayer, targets);
      expect(chosen).toEqual(['bohemia']);
      expect(chosen).not.toContain('koln');
    });

    it('Priority 0: returns empty array if bot is winning in all legal electorates', () => {
      const data: GameData = init(4, [], {}, 'test-priority-0-all-winning') as any;
      const botPlayer = 1;

      for (const [id, e] of Object.entries(data.electorates)) {
        if (id === 'koln') {
          e.isClosed = false;
          e.elector = null;
          e.grayEminence = null;
          e.aristocratSpaces = [
            { id: 'b1', player: botPlayer, side: 'baron', age: 15 },
            null,
            null,
            null
          ];
        } else {
          e.isClosed = true;
        }
      }

      expect(isBotWinningInElectorate(data, 'koln', botPlayer)).toBe(true);
      const targets = [{ electorateId: 'koln', spaceIndex: 1, spaceType: 'aristocrat' }] as any;
      const chosen = choosePermitElectorates(data, botPlayer, targets);
      expect(chosen).toEqual([]);
    });

    it('Priority 1: prefers open or single-opponent electorates over crowded ones', () => {
      const data: GameData = init(4, [], {}, 'test-priority-1') as any;
      const botPlayer = 1;

      for (const [id, e] of Object.entries(data.electorates)) {
        if (id === 'koln' || id === 'bohemia') {
          e.isClosed = false;
          e.elector = null;
          e.grayEminence = null;
          e.aristocratSpaces = [null, null, null, null];
        } else {
          e.isClosed = true;
        }
      }

      // Koln has 2 opponents
      data.electorates.koln.aristocratSpaces[0] = { id: 'p0', player: 0, side: 'baron', age: 15 };
      data.electorates.koln.aristocratSpaces[1] = { id: 'p2', player: 2, side: 'baron', age: 15 };

      // Bohemia has 1 opponent (single opponent)
      data.electorates.bohemia.aristocratSpaces[0] = { id: 'p3', player: 3, side: 'baron', age: 15 };

      const targets = [
        { electorateId: 'koln', spaceIndex: 2, spaceType: 'aristocrat' },
        { electorateId: 'bohemia', spaceIndex: 1, spaceType: 'aristocrat' }
      ] as any;

      const chosen = choosePermitElectorates(data, botPlayer, targets);
      expect(chosen).toEqual(['bohemia']);
    });

    it('Priority 2: targets tied for first, then losing by one', () => {
      const data: GameData = init(4, [], {}, 'test-priority-2') as any;
      const botPlayer = 1;

      for (const [id, e] of Object.entries(data.electorates)) {
        if (id === 'koln' || id === 'bohemia') {
          e.isClosed = false;
          e.elector = null;
          e.grayEminence = null;
          e.aristocratSpaces = [null, null, null, null, null];
        } else {
          e.isClosed = true;
        }
      }

      // Both have >= 2 pieces, so Priority 1 does not apply.
      // Koln: Bot has 1, Player 0 has 1, Player 2 has 1 -> Tied for first
      data.electorates.koln.aristocratSpaces[0] = { id: 'b', player: botPlayer, side: 'baron', age: 15 };
      data.electorates.koln.aristocratSpaces[1] = { id: 'p0', player: 0, side: 'baron', age: 15 };
      data.electorates.koln.aristocratSpaces[2] = { id: 'p2', player: 2, side: 'baron', age: 15 };

      // Bohemia: Bot has 0, Player 0 has 2, Player 2 has 1 -> Losing by 2
      data.electorates.bohemia.aristocratSpaces[0] = { id: 'p0b', player: 0, side: 'couple', age: 25 };
      data.electorates.bohemia.aristocratSpaces[1] = { id: 'p2b', player: 2, side: 'baron', age: 15 };

      const targets = [
        { electorateId: 'koln', spaceIndex: 3, spaceType: 'aristocrat' },
        { electorateId: 'bohemia', spaceIndex: 2, spaceType: 'aristocrat' }
      ] as any;

      const chosen = choosePermitElectorates(data, botPlayer, targets);
      expect(chosen).toEqual(['koln']);
    });

    it('Priority 3: tries any electorate at random with at most 2 other players and never with > 2 other players', () => {
      const data: GameData = init(4, [], {}, 'test-priority-3') as any;
      const botPlayer = 1;

      for (const [id, e] of Object.entries(data.electorates)) {
        if (id === 'koln' || id === 'bohemia') {
          e.isClosed = false;
          e.elector = null;
          e.grayEminence = null;
          e.aristocratSpaces = [null, null, null, null, null];
        } else {
          e.isClosed = true;
        }
      }

      // Neither is open/single-opponent (P1), neither is tied or losing by 1 (P2).
      // Koln has 3 other players (players 0, 2, 3):
      data.electorates.koln.aristocratSpaces[0] = { id: 'p0', player: 0, side: 'couple', age: 25 };
      data.electorates.koln.aristocratSpaces[1] = { id: 'p2', player: 2, side: 'baron', age: 15 };
      data.electorates.koln.aristocratSpaces[2] = { id: 'p3', player: 3, side: 'baron', age: 15 };

      // Bohemia has 2 other players (players 0, 2) and bot has 0 (losing by 2):
      data.electorates.bohemia.aristocratSpaces[0] = { id: 'p0b', player: 0, side: 'couple', age: 25 };
      data.electorates.bohemia.aristocratSpaces[1] = { id: 'p2b', player: 2, side: 'baron', age: 15 };

      const targets = [
        { electorateId: 'koln', spaceIndex: 3, spaceType: 'aristocrat' },
        { electorateId: 'bohemia', spaceIndex: 2, spaceType: 'aristocrat' }
      ] as any;

      const chosen = choosePermitElectorates(data, botPlayer, targets);
      // Koln must NOT be chosen because it has 3 other players (> 2)
      expect(chosen).toEqual(['bohemia']);
    });

    it('Rhein privilege uses the same target electorate logic as Permit', () => {
      const data: GameData = init(4, [], {}, 'test-rhein-privilege') as any;
      const botPlayer = 1;

      data.players[botPlayer].thalers = 0; // cannot buy any action cards
      data.players[botPlayer].baronsInSupply = 3;
      data.cardSupply = {
        permit: 0, doctor: 0, rival: 0, pope: 0, church_influence: 0,
        excommunication: 0, ordinance: 0, promotion: 0,
        foreign_kings_daughter: 0, move: 0, indulgence: 0,
        knight: 0,
        gray_eminence: 0
      };
      data.players[botPlayer].knightsInSupply = 0;

      // Close all electorates except Rhein and Bohemia
      for (const [id, e] of Object.entries(data.electorates)) {
        if (id === 'rhein') {
          e.isClosed = false;
          // Bot is the elector of Rhein and has unused privilege
          e.elector = { id: 'e_rhein', player: botPlayer, side: 'baron', age: 25 };
          e.privilegeUsed = false;
          e.aristocratSpaces = [null, null, null, null];
        } else if (id === 'bohemia') {
          e.isClosed = false;
          e.elector = null;
          e.privilegeUsed = false;
          e.aristocratSpaces = [null, null, null, null];
        } else {
          e.isClosed = true;
        }
      }

      // Rhein: bot is elector (2 PP), opponents 0 PP -> bot is winning Rhein (Priority 0 exclusion!)
      expect(isBotWinningInElectorate(data, 'rhein', botPlayer)).toBe(true);

      // Bohemia: open electorate (Priority 1)
      expect(isBotWinningInElectorate(data, 'bohemia', botPlayer)).toBe(false);

      const move = choosePhase4Move(data, botPlayer);
      expect(move.type).toBe('use_privilege');
      if (move.type === 'use_privilege') {
        expect(move.electorate).toBe('rhein');
        // Target electorate must be Bohemia, NOT Rhein (which is excluded by Priority 0)!
        expect(move.targetData?.electorate).toBe('bohemia');
      }
    });
  });
});
