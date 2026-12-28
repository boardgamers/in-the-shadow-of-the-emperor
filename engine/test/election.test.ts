import { describe, it, expect } from 'vitest';
import { init, move, currentPlayer } from '../src/index.js';
import { ROUND_TRACK_REWARDS } from '../src/constants.js';
import { executeEmperorElection, getPendingVoters } from '../src/phases/emperor-election.js';
import type { Aristocrat, GameData } from '../src/types.js';

/**
 * The starting Emperor comes from the seed, and turn order runs clockwise from them.
 * E = Emperor, R = next seat (buys the Rival card), O = the remaining player.
 */
function seats(data: GameData) {
  const E = data.emperorPlayer;
  return { E, R: (E + 1) % 3, O: (E + 2) % 3 };
}

/** Resolve every Phase V decision (tie-breaks and elector choices) by taking the first option. */
function resolveNewElectors(data: GameData): void {
  while (data.pendingDecision) {
    const decision = data.pendingDecision;
    const eId = decision.data?.electorate as any;
    if (decision.type === 'tie_break') {
      const tied = decision.data?.tiedPlayers as number[];
      move(data, { type: 'tie_break_elector', electorate: eId, chosenPlayer: tied[0] }, decision.activePlayers[0]);
    } else if (decision.type === 'elector_choice') {
      const eligible = decision.data?.eligibleNobles as number[];
      move(data, { type: 'select_elector', electorate: eId, spaceIndex: eligible[0] }, decision.activePlayers[0]);
    } else {
      break;
    }
  }
}

describe('Phase VI: Emperor Election Tests', () => {
  it('triggers election when Rival is bought and allows all players to cast secret votes', () => {
    // 3-player game
    const data = init(3, [], {}, 'test-election-3p');

    expect(data.round).toBe(1);
    expect(data.phase).toBe('phase_4_actions');
    const { E, R, O } = seats(data);
    expect(currentPlayer(data)).toBe(E);

    // Emperor passes
    move(data, { type: 'pass_action_phase' }, E);

    // Next player buys the Rival card
    move(data, { type: 'buy_action_card', cardId: 'rival' }, R);
    expect(data.rivalPlayer).toBe(R);
    expect(data.players[R].hasPassedActionPhase).toBe(true);

    // Last player passes -> All players have passed!
    move(data, { type: 'pass_action_phase' }, O);

    // Phase IV ends -> Phase V (Electors) runs. Resolve its decisions if present:
    resolveNewElectors(data);

    // Now Phase VI (Election) is entered!
    expect(data.phase).toBe('phase_6_elect_emperor');

    // Emperor and Rival automatically vote for themselves
    expect(data.players[E].vote).toBe('emperor');
    expect(data.players[R].vote).toBe('rival');

    // The remaining player must vote!
    expect(data.pendingDecision).not.toBeNull();
    expect(data.pendingDecision?.type).toBe('secret_vote');
    expect(data.pendingDecision?.activePlayers).toEqual([O]);

    const active = currentPlayer(data);
    expect(active).toBe(O);

    // Give the Rival an elector in Bohemia so the Rival has more votes
    data.electorates.bohemia.elector = {
      id: 'noble-rival',
      player: R,
      side: 'baron',
      age: 25
    };

    // Remaining player votes for the Rival
    const vpBeforeVote = data.players[O].victoryPoints;
    move(data, { type: 'cast_vote', vote: 'rival' }, O);

    // Election should be resolved! The Rival won!
    expect(data.emperorPlayer).toBe(R);

    // The voter gains 1 VP for supporting the victorious Rival
    expect(data.players[O].victoryPoints).toBe(vpBeforeVote + 1);

    // Since new Emperor has a noble on board (in Bohemia or elsewhere),
    // they must select a noble to sit on the throne
    expect(data.pendingDecision?.type).toBe('emperor_noble_choice');
    expect(data.pendingDecision?.activePlayers).toEqual([R]);

    // Find an aristocrat space belonging to the new Emperor
    let nobleSpace: { electorate: any; spaceIndex: number } | null = null;
    for (const el of Object.values(data.electorates)) {
      if (el.isClosed) continue;
      const idx = el.aristocratSpaces.findIndex(s => s && 'side' in s && (s as Aristocrat).player === R);
      if (idx !== -1) {
        nobleSpace = { electorate: el.id, spaceIndex: idx };
        break;
      }
    }

    expect(nobleSpace).not.toBeNull();
    move(
      data,
      {
        type: 'select_new_emperor_noble',
        electorate: nobleSpace!.electorate,
        spaceIndex: nobleSpace!.spaceIndex
      },
      R
    );

    // Throne should now be occupied by the new Emperor
    expect(data.emperorNoble?.player).toBe(R);

    // The dethroned Emperor moves their former throne noble back onto an empty aristocrat space
    expect(data.pendingDecision?.type).toBe('dethroned_emperor_choice');
    expect(data.pendingDecision?.activePlayers).toEqual([E]);
    const destination = Object.values(data.electorates)
      .filter(el => !el.isClosed)
      .map(el => ({ electorate: el.id, spaceIndex: el.aristocratSpaces.findIndex(s => s === null) }))
      .find(target => target.spaceIndex !== -1);
    expect(destination).toBeDefined();
    move(data, { type: 'place_dethroned_emperor', electorate: destination!.electorate, spaceIndex: destination!.spaceIndex }, E);

    // Progressed to Phase VII (Emperor Action)!
    expect(data.phase).toBe('phase_7_emperor_action');
  });

  it('keeps current Emperor if Emperor wins the election', () => {
    // 3-player game
    const data = init(3, [], {}, 'test-election-defend');
    const { E, R, O } = seats(data);

    // Emperor passes
    move(data, { type: 'pass_action_phase' }, E);
    // Next player buys Rival
    move(data, { type: 'buy_action_card', cardId: 'rival' }, R);
    // Last player passes
    move(data, { type: 'pass_action_phase' }, O);

    // Resolve Phase V decisions
    resolveNewElectors(data);

    expect(data.phase).toBe('phase_6_elect_emperor');

    // Give the Emperor the Bohemia elector (+2 votes)
    data.electorates.bohemia.elector = {
      id: 'noble-emperor',
      player: E,
      side: 'baron',
      age: 25
    };

    // Remaining player votes for the Emperor
    const vpBeforeVote = data.players[O].victoryPoints;
    move(data, { type: 'cast_vote', vote: 'emperor' }, O);

    // Emperor should retain the throne
    expect(data.emperorPlayer).toBe(E);
    // The voter gains 1 VP for supporting the Emperor
    expect(data.players[O].victoryPoints).toBe(vpBeforeVote + 1);

    // Advance to Phase VII
    expect(data.phase).toBe('phase_7_emperor_action');
  });

  it.each([
    { winner: 'rival' as const, seed: 'test-election-vp-rival' },
    { winner: 'emperor' as const, seed: 'test-election-vp-emperor' }
  ])('only supporters of the winner score 1 VP; the victor scores nothing ($winner wins)', ({ winner, seed }) => {
    const data = init(3, [], {}, seed);
    const { E, R, O } = seats(data);

    move(data, { type: 'pass_action_phase' }, E);
    move(data, { type: 'buy_action_card', cardId: 'rival' }, R);
    move(data, { type: 'pass_action_phase' }, O);
    resolveNewElectors(data);
    expect(data.phase).toBe('phase_6_elect_emperor');

    // Hand the Bohemia elector (2 votes) to the side that should win.
    data.electorates.bohemia.elector = {
      id: 'noble-winner',
      player: winner === 'rival' ? R : E,
      side: 'baron',
      age: 25
    };

    const vpBefore = data.players.map(p => p.victoryPoints);
    move(data, { type: 'cast_vote', vote: winner }, O);

    const victor = winner === 'rival' ? R : E;
    const loser = winner === 'rival' ? E : R;
    expect(data.emperorPlayer).toBe(victor);

    // A defending Emperor goes straight on to Phase VII and collects the round reward;
    // a new Emperor first has to choose a throne noble. Leave that reward out.
    const phase7Vp = data.phase === 'phase_7_emperor_action' ? ROUND_TRACK_REWARDS[data.round].vp : 0;
    expect(data.players[O].victoryPoints).toBe(vpBefore[O] + 1); // backed the winner
    expect(data.players[victor].victoryPoints - phase7Vp).toBe(vpBefore[victor]); // the victor takes no VP
    expect(data.players[loser].victoryPoints).toBe(vpBefore[loser]); // backed the loser

    // The election itself awarded exactly one VP, to the supporter.
    const electionVpLines = data.log.filter(l => l.phase === 'phase_6_elect_emperor' && /gains 1 VP for voting/.test(l.message));
    expect(electionVpLines.map(l => l.player)).toEqual([O]);
  });
});

describe('Phase VI: players without votes', () => {
  /** Reach the secret ballot of round 1, then take every elector seat away from O. */
  function ballotWithoutVotesFor(seed: string) {
    const data = init(3, [], {}, seed);
    const { E, R, O } = seats(data);
    move(data, { type: 'pass_action_phase' }, E);
    move(data, { type: 'buy_action_card', cardId: 'rival' }, R);
    move(data, { type: 'pass_action_phase' }, O);
    resolveNewElectors(data);
    expect(data.phase).toBe('phase_6_elect_emperor');

    for (const electorate of Object.values(data.electorates)) {
      if (electorate.elector?.player === O) electorate.elector = { ...electorate.elector, player: E };
    }
    data.players[O].actionCardsInPlay = data.players[O].actionCardsInPlay.filter(id => id !== 'pope');
    data.players[O].actionCardsUsedThisRound = data.players[O].actionCardsUsedThisRound.filter(id => id !== 'pope');
    return { data, E, R, O };
  }

  it('does not ask a player with no votes to cast a ballot', () => {
    const { data, O } = ballotWithoutVotesFor('test-election-no-votes');
    expect(getPendingVoters(data)).not.toContain(O);
    // A ballot from them is refused as well.
    data.pendingDecision = { type: 'secret_vote', activePlayers: [O] };
    expect(() => move(data, { type: 'cast_vote', vote: 'emperor' }, O)).toThrow(/without votes/);
  });

  it('a player with the Pope card as their only vote still takes part', () => {
    const { data, O } = ballotWithoutVotesFor('test-election-pope-only');
    data.players[O].actionCardsUsedThisRound.push('pope');
    expect(getPendingVoters(data)).toContain(O);
  });

  it('gives no VP to a player with no votes, even if their vote is set', () => {
    const { data, E, O } = ballotWithoutVotesFor('test-election-no-votes-vp');
    // Force a ballot from O to prove the VP rule itself checks for votes.
    data.players[O].vote = 'emperor';
    data.pendingDecision = null;
    const vpBefore = data.players[O].victoryPoints;
    executeEmperorElection(data);

    expect(data.emperorPlayer).toBe(E);
    expect(data.players[O].victoryPoints).toBe(vpBefore);
    expect(data.log.some(l => l.player === O && /gains 1 VP for voting/.test(l.message))).toBe(false);
    expect(data.log.some(l => /had no votes and did not take part/.test(l.message))).toBe(true);
  });
});

describe('Phase VI: new Emperor with no aristocrat on the board', () => {
  it('lets the former Emperor place their noble, then moves on to Phase VII', () => {
    const data = init(3, [], {}, 'test-election-rival-no-nobles');
    const { E, R, O } = seats(data);
    move(data, { type: 'pass_action_phase' }, E);
    move(data, { type: 'buy_action_card', cardId: 'rival' }, R);
    move(data, { type: 'pass_action_phase' }, O);
    resolveNewElectors(data);
    expect(data.phase).toBe('phase_6_elect_emperor');
    expect(data.emperorNoble?.player).toBe(E);

    // The Rival wins (Bohemia elector, 2 votes) but has no aristocrat on any aristocrat space,
    // so a Baron from their supply takes the throne and the old Emperor's noble needs a new home.
    data.electorates.bohemia.elector = { id: 'noble-rival', player: R, side: 'baron', age: 25 };
    for (const electorate of Object.values(data.electorates)) {
      electorate.aristocratSpaces = electorate.aristocratSpaces.map(piece =>
        piece && 'side' in piece && piece.player === R ? null : piece
      );
      if (electorate.grayEminence?.player === R) electorate.grayEminence = null;
    }
    move(data, { type: 'cast_vote', vote: 'rival' }, O);

    expect(data.emperorPlayer).toBe(R);
    expect(data.pendingDecision?.type).toBe('dethroned_emperor_choice');
    expect(data.phase).toBe('phase_6_elect_emperor');
    expect(currentPlayer(data)).toBe(E);

    const target = Object.values(data.electorates).find(e => !e.isClosed && e.aristocratSpaces.includes(null))!;
    move(data, { type: 'place_dethroned_emperor', electorate: target.id, spaceIndex: target.aristocratSpaces.indexOf(null) }, E);

    expect(data.log.some(l => /Former Emperor .* left the throne for/.test(l.message))).toBe(true);
    // Round 1's Emperor reward includes placing an Empire City, so the new Emperor is now up in Phase VII.
    expect(data.phase).toBe('phase_7_emperor_action');
    expect(data.pendingDecision?.type).toBe('emperor_city_choice');
    expect(currentPlayer(data)).toBe(R);
  });
});
