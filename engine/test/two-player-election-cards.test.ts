import { describe, it, expect } from 'vitest';
import { currentPlayer, init, move } from '../src/index.js';
import type { ElectorateId, GameData } from '../src/types.js';

/**
 * 2-player game: the Emperor passes, the other player buys Church Influence and the
 * Rival card. Electors sit alone in their electorates so Phase V keeps them in place.
 */
function play(
  spiritualElectors: (data: GameData, E: number, R: number) => Partial<Record<ElectorateId, number>>,
  cardId: 'church_influence' | 'excommunication' = 'church_influence',
  players = 2
) {
  const data = init(players, [], {}, 'test-2p-church-influence');
  const E = data.emperorPlayer;
  const R = (E + 1) % players;
  const holders = spiritualElectors(data, E, R);
  for (const electorate of Object.values(data.electorates)) {
    electorate.grayEminence = null;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    const holder = holders[electorate.id];
    electorate.elector = holder === undefined || electorate.isClosed ? null : { id: `e-${electorate.id}`, player: holder, side: 'baron', age: 25 };
  }
  move(data, { type: 'pass_action_phase' }, E);
  move(data, { type: 'buy_action_card', cardId }, R);
  // The buyer then takes the Rival card on their next turn; everyone else passes.
  while (data.phase === 'phase_4_actions' && !data.pendingDecision) {
    const active = currentPlayer(data);
    const seat = Array.isArray(active) ? active[0] : active!;
    move(data, seat === R ? { type: 'buy_action_card', cardId: 'rival' } : { type: 'pass_action_phase' }, seat);
  }
  // Resolve any Phase V decision by taking the first option.
  while (data.phase === 'phase_5_new_electors' && data.pendingDecision) {
    const decision = data.pendingDecision;
    const electorate = decision.data?.electorate as ElectorateId;
    if (decision.type === 'tie_break') {
      const tied = decision.data?.tiedPlayers as number[];
      move(data, { type: 'tie_break_elector', electorate, chosenPlayer: tied[0] }, decision.activePlayers[0]);
    } else if (decision.type === 'elector_choice') {
      const eligible = decision.data?.eligibleNobles as number[];
      move(data, { type: 'select_elector', electorate, spaceIndex: eligible[0] }, decision.activePlayers[0]);
    } else break;
  }
  return { data, E, R };
}

const openSecular = (data: GameData) =>
  (['rhein', 'saxony', 'brandenburg', 'bohemia'] as ElectorateId[]).filter(id => !data.electorates[id].isClosed);

const openSpiritual = (data: GameData) =>
  (['trier', 'koln', 'mainz'] as ElectorateId[]).filter(id => !data.electorates[id].isClosed);

describe('2-player rule: Church Influence is never played against its buyer', () => {
  it('goes unused when every spiritual Elector belongs to the opponent', () => {
    const { data, R } = play((d, E) => Object.fromEntries(openSpiritual(d).map(id => [id, E])));
    expect(data.pendingDecision?.type).not.toBe('election_card_choice');
    expect(data.churchInfluenceElectorate ?? null).toBeNull();
    expect(data.log.map(l => l.message)).toContain(
      `${data.players[R].name} does not use the Church Influence card: every spiritual Elector belongs to ${data.players[1 - R].name}, and with 2 players a card need not be used.`
    );
  });

  it("offers only the buyer's own or empty seats, never the opponent's", () => {
    const { data, R } = play((d, E, R) => {
      const [first, second] = openSpiritual(d);
      return { [first]: R, [second]: E };
    });
    const [first, second] = openSpiritual(data);
    expect(data.pendingDecision?.type).toBe('election_card_choice');
    const choices = data.pendingDecision?.data?.choices as { electorateIds: ElectorateId[] }[];
    expect(choices[0].electorateIds).toEqual([first]);
    expect(() => move(data, { type: 'select_election_card_target', electorate: second }, R)).toThrow();
  });
});

const choiceIds = (data: GameData) =>
  (data.pendingDecision?.data?.choices as { electorateIds: ElectorateId[] }[])[0].electorateIds;

describe('Excommunication follows the rulebook: any secular electorate', () => {
  it('with 4 players, offers every open secular electorate, empty seats and the buyer\'s own included', () => {
    const { data, R } = play((_d, E, R) => ({ rhein: R, saxony: E }), 'excommunication', 4);
    expect(data.pendingDecision?.type).toBe('election_card_choice');
    expect(choiceIds(data).sort()).toEqual(['bohemia', 'brandenburg', 'rhein', 'saxony']);
    // An empty seat is a legal target, with no effect.
    move(data, { type: 'select_election_card_target', electorate: 'brandenburg' }, R);
    expect(data.log.map(l => l.message)).toContain(
      `${data.players[R].name} used Excommunication on Marquessate of Brandenburg, which has no Elector, so the card has no effect.`
    );
  });

  it('with 4 players, the buyer may exclude their own Elector', () => {
    const { data, R } = play((_d, _E, R) => ({ rhein: R }), 'excommunication', 4);
    move(data, { type: 'select_election_card_target', electorate: 'rhein' }, R);
    expect(data.log.map(l => l.message)).toContain(
      `${data.players[R].name} used Excommunication on County Palatine of Rhein: their own Elector there cannot vote in this election.`
    );
  });

  it("with 2 players, never offers the buyer's own Elector", () => {
    const { data, R } = play((d, E, R) => {
      const [first, second] = openSecular(d);
      return { [first]: R, [second]: E };
    }, 'excommunication');
    const [first] = openSecular(data);
    expect(choiceIds(data)).not.toContain(first);
    expect(() => move(data, { type: 'select_election_card_target', electorate: first }, R)).toThrow();
  });

  it('with 2 players, goes unused when every secular Elector is the buyer\'s own', () => {
    const { data, R } = play((d, _E, R) => Object.fromEntries(openSecular(d).map(id => [id, R])), 'excommunication');
    expect(data.pendingDecision?.type).not.toBe('election_card_choice');
    expect(data.log.map(l => l.message)).toContain(
      `${data.players[R].name} does not use the Excommunication card: every secular Elector is their own, and with 2 players a card need not be used.`
    );
  });
});
