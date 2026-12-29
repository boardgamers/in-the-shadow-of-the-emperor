import { describe, it, expect } from 'vitest';
import {
  init,
  move,
  scores,
  ended,
  round,
  currentPlayer,
  dropPlayer,
  logLength,
  logSlice,
  stripSecret
} from '../src/index.js';

describe('Full Game & BGS Contract Integration Test', () => {
  it('implements the full BGS contract and completes a full 5-round game', () => {
    // 1. Initialize 3-player game
    const data = init(3, [], {}, 'seed-full-game');

    expect(data.players.length).toBe(3);
    expect(round(data)).toBe(1);
    expect(ended(data)).toBe(false);
    expect(logLength(data)).toBe(0);
    expect(data.log.length).toBeGreaterThan(0);

    // Test logSlice
    const slice = logSlice(data, { player: 0, start: 0, end: 3 }) as { log: any[] };
    expect(slice.log.length).toBeLessThanOrEqual(4);

    // Test stripSecret
    const stripped = stripSecret(data, 0) as typeof data;
    expect(stripped.players.length).toBe(3);

    // Play through all 5 rounds
    for (let r = 1; r <= 5; r++) {
      expect(round(data)).toBe(r);

      let roundGuard = 0;
      while (!ended(data) && round(data) === r && roundGuard < 100) {
        roundGuard++;
        const active = currentPlayer(data);
        if (active === undefined) break;

        const activePlayer = Array.isArray(active) ? active[0] : active;

        if (data.phase === 'phase_4_actions') {
          // Player 0 occasionally buys an Indulgence (+1 VP) if they can afford it
          if (activePlayer === 0 && data.players[0].thalers >= 2 && data.cardSupply.indulgence > 0 && r % 2 === 1) {
            move(data, { type: 'buy_action_card', cardId: 'indulgence' }, activePlayer);
          } else {
            // Pass
            move(data, { type: 'pass_action_phase' }, activePlayer);
          }
        } else if (data.phase === 'phase_7_emperor_action') {
          // Emperor places empire city if needed
          if (data.pendingDecision?.data?.action === 'place_empire_city') {
            // Find an open city space
            let placed = false;
            for (const el of Object.values(data.electorates)) {
              if (el.isClosed) continue;
              const emptyIdx = el.citySpaces.findIndex(s => s === null);
              if (emptyIdx !== -1) {
                move(data, { type: 'emperor_place_city', electorate: el.id, spaceIndex: emptyIdx }, data.emperorPlayer);
                placed = true;
                break;
              }
            }
            if (!placed) break;
          } else if (data.pendingDecision?.data?.action === 'move_empire_city') {
            // Find empire city and empty city space
            let fromEl: any = null, fromIdx = -1;
            let toEl: any = null, toIdx = -1;

            for (const el of Object.values(data.electorates)) {
              if (el.isClosed) continue;
              const eIdx = el.citySpaces.findIndex(c => c && c.player === 'empire');
              if (eIdx !== -1 && !fromEl) {
                fromEl = el.id;
                fromIdx = eIdx;
              }
              const emptyIdx = el.citySpaces.findIndex(c => c === null);
              if (emptyIdx !== -1 && !toEl) {
                toEl = el.id;
                toIdx = emptyIdx;
              }
            }

            if (fromEl && toEl) {
              move(
                data,
                {
                  type: 'emperor_move_city',
                  from: { electorate: fromEl, spaceIndex: fromIdx },
                  to: { electorate: toEl, spaceIndex: toIdx }
                },
                data.emperorPlayer
              );
            } else {
              break;
            }
          }
        } else if (data.phase === 'phase_3_descendants') {
          if (data.pendingDecision?.type === 'place_son') {
            // Find empty space
            let placed = false;
            for (const el of Object.values(data.electorates)) {
              if (el.isClosed) continue;
              const idx = el.aristocratSpaces.findIndex(s => s === null);
              if (idx !== -1) {
                move(data, { type: 'place_son', electorate: el.id, spaceIndex: idx }, activePlayer);
                placed = true;
                break;
              }
            }
            if (!placed) break;
          } else if (data.pendingDecision?.type === 'marriage_offer') {
            move(data, { type: 'send_to_convent' }, activePlayer);
          }
        } else if (data.phase === 'phase_5_new_electors') {
          if (data.pendingDecision?.type === 'tie_break') {
            const tied = data.pendingDecision.data?.tiedPlayers as number[];
            const elId = data.pendingDecision.data?.electorate as any;
            move(data, { type: 'tie_break_elector', electorate: elId, chosenPlayer: tied[0] }, data.emperorPlayer);
          } else if (data.pendingDecision?.type === 'elector_choice') {
            // The winner picks which of their eligible aristocrats becomes Elector: take the first.
            const eligible = data.pendingDecision.data?.eligibleNobles as number[];
            const elId = data.pendingDecision.data?.electorate as any;
            move(data, { type: 'select_elector', electorate: elId, spaceIndex: eligible[0] }, activePlayer);
          }
        } else {
          break;
        }
      }
    }

    // After 5 rounds, game should be ended
    expect(ended(data)).toBe(true);
    expect(currentPlayer(data)).toBeUndefined();
    expect(scores(data).length).toBe(3);

    // Total log should have recorded all round events
    expect(logLength(data)).toBeGreaterThan(20);
  });

  it('dropPlayer correctly removes a player pieces and handles emperor succession', () => {
    const data = init(4, [], {}, 'seed-drop');

    // The starting Emperor comes from the seed
    const emperor = data.emperorPlayer;

    // Drop the Emperor
    dropPlayer(data, emperor);

    // Emperor should transition to the next seat
    expect(data.emperorPlayer).toBe((emperor + 1) % 4);
  });
});
