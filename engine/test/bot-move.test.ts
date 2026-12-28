import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { scoreMoveCandidate, choosePhase4Move } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { GameData, Move } from '../../viewer/src/types.js';

describe('Bot Move Card Strategic Targeting', () => {
  it('penalizes moves that destroy bot lead in fromElectorate', () => {
    const data: GameData = init(4, [], {}, 'test-move-scoring') as any;
    const botPlayer = 1;

    // In Saxony, bot has 1 Baron (1 PP), opponents have 0 PP. Bot is winning.
    data.electorates.saxony.isClosed = false;
    data.electorates.saxony.aristocratSpaces = [
      { id: 'b1', player: botPlayer, side: 'baron', age: 25 },
      null, null, null, null
    ];
    data.electorates.saxony.citySpaces = [];
    data.electorates.saxony.castleSpaces = [];
    data.electorates.saxony.elector = null;
    data.electorates.saxony.grayEminence = null;

    // In Bohemia, opponent 0 has 5 PP. Bot has 0 PP.
    // Moving from Saxony to Bohemia would lose the lead in Saxony and still leave bot trailing in Bohemia.
    data.electorates.bohemia.isClosed = false;
    data.electorates.bohemia.aristocratSpaces = [
      { id: 'b2', player: 0, side: 'couple', age: 35 },
      { id: 'b3', player: 0, side: 'couple', age: 35 },
      { id: 'b4', player: 0, side: 'baron', age: 25 },
      null, null
    ];
    data.electorates.bohemia.citySpaces = [];
    data.electorates.bohemia.castleSpaces = [];
    data.electorates.bohemia.elector = null;
    data.electorates.bohemia.grayEminence = null;

    const score = scoreMoveCandidate(data, botPlayer, 'saxony', 0, 'bohemia', 3);
    // Score should be heavily negative because it ruins Saxony lead for no gain in Bohemia
    expect(score).toBeLessThan(0);
  });

  it('rewards moves that evacuate a lost electorate to take the lead in another', () => {
    const data: GameData = init(4, [], {}, 'test-move-scoring-good') as any;
    const botPlayer = 1;

    // In Saxony, opponent has 4 PP, bot has 1 Baron (hopelessly losing)
    data.electorates.saxony.isClosed = false;
    data.electorates.saxony.aristocratSpaces = [
      { id: 'b1', player: botPlayer, side: 'baron', age: 25 },
      { id: 'b2', player: 0, side: 'couple', age: 35 },
      { id: 'b3', player: 0, side: 'couple', age: 35 },
      null, null
    ];
    data.electorates.saxony.citySpaces = [];
    data.electorates.saxony.castleSpaces = [];
    data.electorates.saxony.elector = null;
    data.electorates.saxony.grayEminence = null;

    // In Bohemia, opponent has 1 Baron, bot has 1 Baron (tied at 1 PP).
    // Moving bot Baron from Saxony to Bohemia gives bot 2 PP vs 1 PP (takes outright lead!)
    data.electorates.bohemia.isClosed = false;
    data.electorates.bohemia.aristocratSpaces = [
      { id: 'b4', player: 0, side: 'baron', age: 25 },
      { id: 'b5', player: botPlayer, side: 'baron', age: 25 },
      null, null, null
    ];
    data.electorates.bohemia.citySpaces = [];
    data.electorates.bohemia.castleSpaces = [];
    data.electorates.bohemia.elector = null;
    data.electorates.bohemia.grayEminence = null;

    const score = scoreMoveCandidate(data, botPlayer, 'saxony', 0, 'bohemia', 2);
    // Score should be positive because it takes the lead in Bohemia without hurting Saxony
    expect(score).toBeGreaterThan(0);
  });

  it('skips buying Move card when all possible moves are bad targets', () => {
    const data: GameData = init(4, [], {}, 'test-move-no-good-targets') as any;
    const botPlayer = 1;

    data.players[botPlayer].thalers = 6;
    data.players[botPlayer].baronsInSupply = 5;

    // Set Move and Permit in supply
    data.cardSupply = {
      move: 5,
      permit: 5,
      doctor: 0,
      rival: 0,
      pope: 0,
      church_influence: 0,
      excommunication: 0,
      ordinance: 0,
      promotion: 0,
      foreign_kings_daughter: 0,
      indulgence: 0,
      knight: 0,
      gray_eminence: 0
    };
    data.players[botPlayer].knightsInSupply = 0;

    // Close all except Saxony and Bohemia
    for (const [id, e] of Object.entries(data.electorates)) {
      if (id === 'saxony' || id === 'bohemia') {
        e.isClosed = false;
        e.citySpaces = [];
        e.castleSpaces = [];
        e.elector = null;
        e.grayEminence = null;
      } else {
        e.isClosed = true;
      }
    }

    // In Saxony, bot has 1 Baron (sole leader, 1-0). Moving it away loses Saxony lead.
    data.electorates.saxony.aristocratSpaces = [
      { id: 'b1', player: botPlayer, side: 'baron', age: 25 },
      null, null, null, null
    ];

    // In Bohemia, opponent 0 has 5 PP. Bot moving there is still losing 1 to 5.
    data.electorates.bohemia.aristocratSpaces = [
      { id: 'b2', player: 0, side: 'couple', age: 35 },
      { id: 'b3', player: 0, side: 'couple', age: 35 },
      { id: 'b4', player: 0, side: 'baron', age: 25 },
      null, null
    ];

    // The only legal Move destination for the bot's only noble is Saxony -> Bohemia.
    // But that move has negative score.
    // Therefore the bot must NOT choose 'move'; it should pick 'permit' instead!
    for (let i = 0; i < 20; i++) {
      const move = choosePhase4Move(data, botPlayer);
      expect(move.type).toBe('buy_action_card');
      if (move.type === 'buy_action_card') {
        expect(move.cardId).not.toBe('move');
        expect(move.cardId).toBe('permit');
      }
    }
  });

  it('prefers Doctor card over other 1-cost cards due to higher base priority of 20', () => {
    const data: GameData = init(4, [], {}, 'test-doctor-priority') as any;
    const botPlayer = 1;

    data.players[botPlayer].thalers = 5;
    data.players[botPlayer].baronsInSupply = 0; // no barons so permit isn't considered
    data.players[botPlayer].knightsInSupply = 0; // no knights so knight isn't considered
    for (const e of Object.values(data.electorates)) {
      e.castleSpaces = [];
      e.aristocratSpaces = e.aristocratSpaces.map(p => (p && !('side' in p) ? null : p));
    }

    // Only Doctor and Pope (both cost 1 thaler)
    // Pope: base priority 10 (cardCost 1 * 10) + random (1..25) = 11..35
    // Doctor: base priority 20 + random (1..25) = 21..45
    data.cardSupply = {
      doctor: 5,
      pope: 5,
      indulgence: 0,
      permit: 0,
      move: 0,
      rival: 0,
      church_influence: 0,
      excommunication: 0,
      ordinance: 0,
      promotion: 0,
      foreign_kings_daughter: 0,
      knight: 0,
      gray_eminence: 0
    };

    // Close other electorates to ensure only Saxony is active
    for (const [id, e] of Object.entries(data.electorates)) {
      if (id !== 'saxony') e.isClosed = true;
    }
    data.electorates.saxony.isClosed = false;
    data.electorates.saxony.aristocratSpaces = [
      { id: 'b1', player: 0, side: 'couple', age: 35 },
      null, null, null, null
    ];

    // Ensure all privileges are marked used so only cards are chosen
    for (const e of Object.values(data.electorates)) {
      e.privilegeUsed = true;
    }

    let doctorChosen = 0;
    let popeChosen = 0;
    for (let i = 0; i < 200; i++) {
      const move = choosePhase4Move(data, botPlayer);
      if (move.type === 'buy_action_card') {
        if (move.cardId === 'doctor') doctorChosen++;
        else if (move.cardId === 'pope') popeChosen++;
      }
    }

    // Since Doctor has a base of 20 vs Pope's base of 10, Doctor should be chosen significantly more often (~80% vs ~20%)
    expect(doctorChosen).toBeGreaterThan(popeChosen * 2);
  });
});
