import { ACTION_CARDS } from './constants.js';
import { getEligibleElectorChoices, tallyPowerPoints } from './phases/electors.js';
import { churchInfluenceVotes, votesBreakdown } from './phases/emperor-election.js';
import { describeNoble, type ClockContext } from './log.js';
import { canBeDeclined, canOfferMarriage } from './marriage.js';
import { canEnterSpace } from './pushing.js';
import { thalerCap } from './thalers.js';
import type { ActionCardId, ElectorateId, ElectorateState, GameData, Move } from './types.js';
import { getValidTargetsForMode, type SpaceSelectionTarget } from './targets.js';
import { commitPending, move } from './index.js';

function createBotRng(data: GameData, player: number): () => number {
  const key = `${data.seed}|${data.log.length}|${player}|${data.round}`;
  let state = 2166136261;
  for (let i = 0; i < key.length; i++) {
    state ^= key.charCodeAt(i);
    state = Math.imul(state, 16777619);
  }
  state >>>= 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

function randomItem<T>(items: T[], rng: () => number): T {
  return items[Math.floor(rng() * items.length)];
}

function countLowOccupancyElectorates(data: GameData, player: number): number {
  return Object.values(data.electorates).filter(electorate => {
    const pieces = [
      ...electorate.aristocratSpaces,
      ...electorate.castleSpaces,
      ...electorate.citySpaces,
      ...(electorate.elector ? [electorate.elector] : []),
      ...(electorate.grayEminence ? [electorate.grayEminence] : [])
    ].filter((piece): piece is NonNullable<typeof piece> => piece !== null);
    return pieces.length === 0 || (pieces.length === 1 && pieces[0].player !== player);
  }).length;
}

function lowOccupancyBonus(data: GameData, player: number, cardId: ActionCardId): number {
  // Knights are valued by knightMoveGain() instead: by the Phase V result they change.
  const bonusByCard: Partial<Record<ActionCardId, number>> = { permit: 50, move: 25 };
  const bonus = bonusByCard[cardId] ?? 0;

  return countLowOccupancyElectorates(data, player) * bonus;
}

/**
 * The electorate as Phase V may find it: when an opponent of `player` holds the
 * Gray Eminence card (and a Baron to place), they will add a 45-year-old Baron,
 * +1 PP and eligible to become Elector, in an electorate of their choice. The
 * bot cannot know which, so it plans as if that Baron could land in any open
 * electorate without one. Its own card stays out: it will place that itself.
 */
export function forecastElectorate(data: GameData, electorate: ElectorateState, player: number): ElectorateState {
  if (electorate.isClosed || electorate.grayEminence) return electorate;
  const holder = data.players.find(candidate => candidate.id !== player
    && candidate.actionCardsUsedThisRound.includes('gray_eminence')
    && candidate.baronsInSupply > 0);
  if (!holder) return electorate;
  return { ...electorate, grayEminence: { id: 'forecast-gray-eminence', player: holder.id, side: 'baron', age: 45 } };
}

/**
 * Votes Church Influence would add for the player in this spiritual electorate
 * once Phase V has run, or 0 if they are not expected to hold its Elector seat.
 * Mirrors the engine's Phase V rules on the current board: the player must have
 * the most power (or be the Emperor in a tie, who breaks ties in their own
 * favour) and either keep an eligible Elector or have an unmarried Baron to seat.
 */
export function projectedChurchInfluenceGain(data: GameData, electorate: ElectorateState, player: number): number {
  electorate = forecastElectorate(data, electorate, player);
  const tallies = tallyPowerPoints(electorate, data.emperorPlayer, data.players.length);
  if (tallies.length === 0) return 0;
  const leaders = tallies.filter(tally => tally.points === tallies[0].points).map(tally => tally.player);
  const wins = leaders.length === 1 ? leaders[0] === player : leaders.includes(player) && player === data.emperorPlayer;
  if (!wins) return 0;

  // Keeps the seat: the current Elector stays.
  const elector = electorate.elector;
  if (elector?.player === player && (electorate.category !== 'spiritual' || elector.side === 'baron')) {
    return churchInfluenceVotes(electorate);
  }

  // Takes the seat: one of their eligible aristocrats moves up to the Elector space.
  const choices = getEligibleElectorChoices(electorate, player);
  if (choices.length === 0) return 0;
  const ownAristocratPieces = electorate.aristocratSpaces.filter(piece => piece?.player === player).length;
  const ownCastleKnights = electorate.castleSpaces.filter(knight => knight?.player === player).length;
  const promotedFromSpace = choices.some(index => index >= 0) ? 1 : 0;
  // A displaced Elector of their own (e.g. a Couple) drops back into an aristocrat space.
  const displacedOwnElector = elector?.player === player ? 1 : 0;
  return 1 + ownAristocratPieces - promotedFromSpace + displacedOwnElector + ownCastleKnights;
}

/**
 * Whether a player chosen in a Phase V tie-break would end up in the Elector seat,
 * following the engine: an eligible incumbent keeps it, otherwise they need an
 * eligible aristocrat there (an unmarried Baron in Trier, Köln and Mainz).
 */
export function canTakeElectorSeat(electorate: ElectorateState, player: number): boolean {
  const elector = electorate.elector;
  if (elector?.player === player && (electorate.category !== 'spiritual' || elector.side === 'baron')) return true;
  return getEligibleElectorChoices(electorate, player).length > 0;
}

/**
 * Church Influence only helps the bot if it will hold a spiritual Elector at the
 * Imperial Election, i.e. after Phase V, not just today. Value it by the votes
 * it is expected to add; without such a seat it can at best be dumped on an
 * empty seat, so it is worth little beyond being a blue card (a Son next round).
 *
 * The card is bought in Phase IV, before the others have finished acting, so a
 * narrow lead is often lost by Phase V. In bot games the buyer still held the
 * seat after Phase V 58% of the time when tied as Emperor, 77% when 1 PP ahead,
 * 91% when 2 PP ahead and 96% when 3+ PP ahead, so the value is scaled by lead.
 */
export function churchInfluenceBonus(data: GameData, player: number): number {
  let best = 0;
  for (const electorate of Object.values(data.electorates)) {
    if (electorate.category !== 'spiritual' || electorate.isClosed) continue;
    const gain = projectedChurchInfluenceGain(data, electorate, player);
    if (gain <= 0) continue;
    const lead = churchInfluenceLead(data, electorate, player);
    const confidence = lead >= 2 ? 1 : lead === 1 ? 0.5 : 0; // a tie only holds through the Emperor's choice
    best = Math.max(best, gain * 10 * confidence);
  }
  if (best > 0) return best;
  const expectsSeatOnTie = Object.values(data.electorates).some(electorate =>
    electorate.category === 'spiritual' && !electorate.isClosed && projectedChurchInfluenceGain(data, electorate, player) > 0
  );
  return expectsSeatOnTie ? 0 : -20;
}

/** PP lead over the strongest other player in an electorate (0 when tied). */
function churchInfluenceLead(data: GameData, electorate: ElectorateState, player: number): number {
  electorate = forecastElectorate(data, electorate, player);
  const tallies = tallyPowerPoints(electorate, data.emperorPlayer, data.players.length);
  const own = tallies.find(tally => tally.player === player)?.points ?? 0;
  const strongestOther = Math.max(0, ...tallies.filter(tally => tally.player !== player).map(tally => tally.points));
  return own - strongestOther;
}

/**
 * Where to play Church Influence (it must be played): the bot's own spiritual
 * Elector with the most matching pieces; otherwise an empty seat (no effect);
 * otherwise the Elector who gains the fewest votes, but never the opposing
 * candidate's own seat when there is another choice. (Boosting predicted allies
 * instead was tried and measured worse: other players' votes are too hard to
 * predict.)
 */
export function chooseChurchInfluenceTarget(data: GameData, player: number, eligible: ElectorateId[]): ElectorateId {
  const electorates = eligible.map(id => data.electorates[id]);
  const gain = (electorate: ElectorateState) => churchInfluenceVotes(electorate);
  const best = (candidates: ElectorateState[], better: (a: number, b: number) => boolean) => {
    const target = candidates.reduce((pick, electorate) => (better(gain(electorate), gain(pick)) ? electorate : pick));
    return target.id;
  };

  const own = electorates.filter(electorate => electorate.elector?.player === player);
  if (own.length > 0) return best(own, (a, b) => a > b);

  const rng = createBotRng(data, player);
  const empty = electorates.filter(electorate => !electorate.elector);
  if (empty.length > 0) return randomItem(empty, rng).id;

  const ownSide = predictedVote(data, player) ?? expectedElectionVote(data, player);
  const opposingCandidate = ownSide === 'emperor' ? data.rivalPlayer : ownSide === 'rival' ? data.emperorPlayer : null;
  const notOpponent = electorates.filter(electorate => electorate.elector?.player !== opposingCandidate);
  return best(notOpponent.length > 0 ? notOpponent : electorates, (a, b) => a < b);
}

/**
 * Base buy priority of the Doctor card in 2-player games (20 with more players).
 * High enough that a useful Doctor always comes first: there is a single Doctor
 * card, and whoever takes it first denies it to the opponent. Measured in 2-player
 * head-to-heads: 45 beat 20 (58%), 60 beat 45 (53%), 80 beat 60 (54%), 200 beat 80 (76%).
 */
export const DOCTOR_PRIORITY_2P = 200;

/** Base buy priority of the Doctor card with 3 or 4 players. */
export const DOCTOR_PRIORITY = 20;

/**
 * Change in seatOutcomeValue when the player puts an aristocrat of the given side
 * on an aristocrat space (replacing whatever knight is there).
 */
export function aristocratPlacementGain(
  data: GameData,
  player: number,
  electorateId: ElectorateId,
  spaceIndex: number,
  side: 'baron' | 'couple'
): number {
  const electorate = data.electorates[electorateId];
  const after = structuredClone(electorate);
  after.aristocratSpaces[spaceIndex] = { id: 'projected-aristocrat', player, side, age: 15 };
  return seatOutcomeValue(data, after, player) - seatOutcomeValue(data, electorate, player);
}

/**
 * Whether placing an aristocrat on this space is a sensible push. Empty spaces
 * always are. In a full electorate the bot pushes an opponent's knight whenever
 * there is one; it pushes its own knight only when no opponent knight is there
 * and the aristocrat still improves the projected Phase V result (a knight can
 * never be Elector, so a Baron in its place can win the seat on equal PP).
 */
export function isSensibleKnightPush(
  data: GameData,
  player: number,
  electorateId: ElectorateId,
  spaceIndex: number,
  side: 'baron' | 'couple'
): boolean {
  const electorate = data.electorates[electorateId];
  const piece = electorate?.aristocratSpaces[spaceIndex];
  if (!piece || 'side' in piece) return true;
  if (piece.player !== player) return true;
  const opponentKnightThere = electorate.aristocratSpaces.some((other, index) =>
    other !== null && !('side' in other) && other.player !== player
    && canEnterSpace(data, electorate, index, { player, side })
  );
  if (opponentKnightThere) return false;
  return aristocratPlacementGain(data, player, electorateId, spaceIndex, side) > 0;
}

/**
 * Aristocrats the player moved with the Move card (or the Trier privilege
 * replaying it) this round, read from the log as destination electorate plus
 * description ("15-year-old Baron"). Pieces carry no visible identity, so an
 * identical aristocrat in the same electorate is treated as moved too.
 */
export function movedThisRound(data: GameData, player: number): { electorate: ElectorateId; noble: string }[] {
  const byName = new Map(Object.values(data.electorates).map(electorate => [electorate.name, electorate.id] as const));
  const moved: { electorate: ElectorateId; noble: string }[] = [];
  for (const entry of data.log) {
    if (entry.round !== data.round || entry.phase !== 'phase_4_actions' || entry.player !== player) continue;
    const match = /used Move\b.* to move their (.+?) from .+ to (.+)\.$/.exec(entry.message);
    const electorate = match && byName.get(match[2]);
    if (match && electorate) moved.push({ electorate, noble: match[1] });
  }
  return moved;
}

/** The game ends after this round. */
const FINAL_ROUND = 5;

/**
 * Whether a Doctor on this target changes anything before the game ends.
 * Aging, at the start of each round, removes every 45-year-old and ages the
 * rest by 10, so an untouched aristocrat of age A in round R dies at the Aging
 * of round R + (45 - A) / 10 + 1. A Doctor on an opponent's piece makes it 10
 * years older (killing it now if it is 45), so it dies a round earlier; that
 * only matters if that round is still in the game. A Doctor on the bot's own
 * piece makes it 10 years younger, which only matters if it would otherwise
 * die before the end.
 */
export function doctorHasEffectBeforeEnd(data: GameData, player: number, target: SpaceSelectionTarget): boolean {
  const electorate = target.electorateId ? data.electorates[target.electorateId] : undefined;
  const noble = target.spaceType === 'throne'
    ? data.emperorNoble
    : target.spaceType === 'elector'
      ? electorate?.elector
      : electorate?.aristocratSpaces[target.spaceIndex!];
  if (!noble || !('side' in noble)) return true;
  const { age, player: owner } = noble as unknown as { age: number; player: number };
  const naturalDeathRound = data.round + (45 - age) / 10 + 1;
  return owner === player
    ? naturalDeathRound <= FINAL_ROUND
    : naturalDeathRound - 1 <= FINAL_ROUND;
}

type DoctorMove = Extract<Move, { type: 'buy_action_card' | 'use_privilege' }>;

/** A Doctor use: the card itself, the Köln privilege, or a Trier replay of the card. */
function isDoctorMove(move: Move): move is DoctorMove {
  return (move.type === 'buy_action_card' && move.cardId === 'doctor')
    || (move.type === 'use_privilege'
      && (move.electorate === 'koln' || (move.electorate === 'trier' && move.targetData?.cardId === 'doctor')));
}

/**
 * How good a Doctor target is, best first:
 * 400+ it changes a projected Phase V seat in the bot's favour: a kill now, or
 *      saving its own 45-year-old whose death would hand the seat to an opponent;
 * 350  kills an enemy Elector or the enemy Emperor; 300 kills another enemy piece;
 * 200  saves the bot's own 45-year-old Emperor;
 * 100  ages an enemy to 45 (dies at the next Aging);
 * 35, 25 ages a younger enemy;
 * 0    any other piece of its own. That includes its own Elector: keeping a seat
 *      earns no VP, while a newly won one earns 2.
 */
export function doctorTargetScore(data: GameData, player: number, targetData: Record<string, unknown>): number {
  const isEmperor = targetData.isEmperor === true;
  const isElector = !isEmperor && targetData.isElectorSlot === true;
  const spaceIndex = Number(targetData.spaceIndex);
  const electorate = isEmperor ? undefined : data.electorates[targetData.electorate as ElectorateId];
  const piece = isEmperor ? data.emperorNoble : isElector ? electorate?.elector : electorate?.aristocratSpaces[spaceIndex];
  if (!piece || !('side' in piece)) return 0;
  const { age, player: owner } = piece as unknown as { age: number; player: number };

  // The Phase V result of this electorate with and without the piece.
  let before = 0;
  let without = 0;
  if (electorate && age === 45) {
    const after = structuredClone(electorate);
    if (isElector) after.elector = null;
    else after.aristocratSpaces[spaceIndex] = null;
    before = seatOutcomeValue(data, electorate, player);
    without = seatOutcomeValue(data, after, player);
  }

  if (owner === player) {
    if (age !== 45) return 0;
    if (isEmperor) return 200;
    return without < 0 && without < before ? 400 + before - without : 0;
  }
  if (age === 45) {
    if (without > before) return 400 + without - before;
    return isElector || isEmperor ? 350 : 300;
  }
  return age === 35 ? 100 : age + 10;
}

/** Card value per point of knightMoveGain (a seat won is worth 1). */
const KNIGHT_GAIN_VALUE = 40;

/** Whether the player has any piece in the electorate. */
export function hasPresence(electorate: ElectorateState, player: number): boolean {
  return electorate.elector?.player === player
    || electorate.grayEminence?.player === player
    || electorate.aristocratSpaces.some(piece => piece?.player === player)
    || electorate.castleSpaces.some(piece => piece?.player === player)
    || electorate.citySpaces.some(city => city?.player === player);
}

/**
 * How good the projected Phase V result of one electorate is for the player:
 * 1 if they will hold the Elector seat, 0 if it stays empty, -0.5 if an opponent
 * gets it. Follows the engine: the leader takes the seat only with an eligible
 * aristocrat (an unmarried Baron in Trier, Köln and Mainz), and the Emperor breaks
 * ties. A tied Emperor picks themselves; when this player is the Emperor, the tie
 * goes the way choosePhase5Move breaks it. A tie that another Emperor decides is
 * uncertain: +0.25 if the player could be picked, otherwise -0.25.
 */
export function seatOutcomeValue(data: GameData, electorate: ElectorateState, player: number): number {
  electorate = forecastElectorate(data, electorate, player);
  const tallies = tallyPowerPoints(electorate, data.emperorPlayer, data.players.length);
  if (tallies.length === 0) return 0;
  const leaders = tallies.filter(tally => tally.points === tallies[0].points).map(tally => tally.player);
  const valueOf = (chosen: number) => (!canTakeElectorSeat(electorate, chosen) ? 0 : chosen === player ? 1 : -0.5);

  if (leaders.length === 1) return valueOf(leaders[0]);
  if (leaders.includes(data.emperorPlayer)) return valueOf(data.emperorPlayer);
  if (data.emperorPlayer === player) {
    return leaders.some(leader => !canTakeElectorSeat(electorate, leader)) ? 0 : -0.5;
  }
  return leaders.includes(player) && canTakeElectorSeat(electorate, player) ? 0.25 : -0.25;
}

/**
 * Change in seatOutcomeValue, summed over the electorates a knight placement or
 * move touches. Positive means the knight improves a projected Phase V result.
 */
export function knightMoveGain(data: GameData, player: number, move: Move): number {
  if (move.type !== 'place_or_move_knight') return 0;
  const ids = [...new Set([move.to.electorate, ...(move.from ? [move.from.electorate] : [])])];
  const before = ids.reduce((sum, id) => sum + seatOutcomeValue(data, data.electorates[id], player), 0);

  const after: Partial<Record<ElectorateId, ElectorateState>> = {};
  for (const id of ids) after[id] = structuredClone(data.electorates[id]);
  if (move.from) {
    const from = after[move.from.electorate]!;
    if (move.from.spaceType === 'castle') from.castleSpaces[move.from.spaceIndex] = null;
    else from.aristocratSpaces[move.from.spaceIndex] = null;
  }
  const to = after[move.to.electorate]!;
  const knight = { id: 'projected-knight', player };
  if (move.to.spaceType === 'castle') to.castleSpaces[move.to.spaceIndex] = knight;
  else to.aristocratSpaces[move.to.spaceIndex] = knight;

  const afterValue = ids.reduce((sum, id) => sum + seatOutcomeValue(data, after[id]!, player), 0);
  return afterValue - before;
}

function chooseThroneNobleTarget(data: GameData, player: number): SpaceSelectionTarget {
  const rng = createBotRng(data, player);
  const choices = getValidTargetsForMode(data, 'emperor_successor_noble', player);
  const nobles = choices.filter(target => target.spaceType === 'aristocrat');
  const sideAt = (target: SpaceSelectionTarget) => {
    const piece = data.electorates[target.electorateId!].aristocratSpaces[target.spaceIndex!];
    return piece && 'side' in piece ? piece.side : undefined; // knights have no side
  };
  const barons = nobles.filter(target => sideAt(target) === 'baron');
  const couples = nobles.filter(target => sideAt(target) === 'couple');
  return randomItem(barons.length ? barons : couples.length ? couples : choices, rng);
}

function chooseSonPlacementTarget(data: GameData, player: number): { electorate: ElectorateId; spaceIndex: number } | undefined {
  // Prefer electorates where the bot does not already hold the Elector, but the
  // rules allow any open electorate: fall back to those rather than get stuck.
  const rng = createBotRng(data, player);
  const preferred = sonPlacementCandidates(data, player, true);
  return pickSonPlacement(preferred.length > 0 ? preferred : sonPlacementCandidates(data, player, false), rng);
}

function sonPlacementCandidates(data: GameData, player: number, skipOwnElector: boolean) {
  return Object.values(data.electorates).flatMap(electorate => {
    if (electorate.isClosed || (skipOwnElector && electorate.elector?.player === player)) return [];
    const spaces = electorate.aristocratSpaces.flatMap((_, spaceIndex) =>
      canEnterSpace(data, electorate, spaceIndex, { player, side: 'baron' }) ? [spaceIndex] : []
    );
    if (spaces.length === 0) return [];
    const tally = tallyPowerPoints(electorate, data.emperorPlayer, data.players.length);
    const botPoints = tally.find(entry => entry.player === player)?.points ?? 0;
    const leadingPoints = Math.max(...tally.map(entry => entry.points));
    const hasAristocrat = electorate.aristocratSpaces.some(piece => piece && 'side' in piece && piece.player === player);
    return spaces.map(spaceIndex => ({
      electorate: electorate.id,
      spaceIndex,
      closeToLead: leadingPoints - botPoints <= 1,
      hasAristocrat
    }));
  });
}

function pickSonPlacement(candidates: ReturnType<typeof sonPlacementCandidates>, rng: () => number): { electorate: ElectorateId; spaceIndex: number } | undefined {
  const closeToLead = candidates.filter(candidate => candidate.closeToLead);
  const withAristocrat = candidates.filter(candidate => candidate.hasAristocrat);
  const chosen = randomItem(closeToLead.length ? closeToLead : withAristocrat.length ? withAristocrat : candidates, rng);
  return chosen ? { electorate: chosen.electorate, spaceIndex: chosen.spaceIndex } : undefined;
}

export function countBaronsInElectorate(electorate: ElectorateState, player: number): number {
  return electorate.aristocratSpaces.filter(piece => piece && 'side' in piece && piece.side === 'baron' && piece.player === player).length
    + (electorate.elector?.player === player && electorate.elector.side === 'baron' ? 1 : 0)
    + (electorate.grayEminence?.player === player && electorate.grayEminence.side === 'baron' ? 1 : 0);
}

export function hasBaronInElectorate(electorate: ElectorateState, player: number): boolean {
  return countBaronsInElectorate(electorate, player) > 0;
}

export function scoreMoveCandidate(
  data: GameData,
  player: number,
  fromElectorateId: ElectorateId,
  fromSpaceIndex: number,
  toElectorateId: ElectorateId,
  toSpaceIndex: number
): number {
  const fromElec = data.electorates[fromElectorateId];
  const toElec = data.electorates[toElectorateId];
  if (!fromElec || !toElec || fromElec.isClosed || toElec.isClosed) return -1000;

  const piece = fromElec.aristocratSpaces[fromSpaceIndex];
  if (!piece || !('side' in piece) || piece.player !== player) return -1000;

  const piecePP = piece.side === 'couple' ? 2 : 1;
  const destSpace = toElec.aristocratSpaces[toSpaceIndex];
  const pushedOpponent = destSpace && !('side' in destSpace) && destSpace.player !== player
    ? destSpace.player
    : undefined;
  const pushedOwnKnight = destSpace !== null && !('side' in destSpace) && destSpace.player === player;

  const evaluateFromElectorate = (electorate: ElectorateState, deltaPoints: number) => {
    const scores = tallyPowerPoints(forecastElectorate(data, electorate, player), data.emperorPlayer, data.players.length);
    const effective = (points: number, owner: number) =>
      points + (owner === data.emperorPlayer && points > 0 ? 1 : 0);

    const ownRaw = (scores.find(s => s.player === player)?.points ?? 0) + deltaPoints;
    const ownEffective = effective(Math.max(0, ownRaw), player);

    let highestOther = 0;
    for (const s of scores) {
      if (s.player !== player) {
        const eff = effective(s.points, s.player);
        if (eff > highestOther) highestOther = eff;
      }
    }

    const isWinning = ownEffective > highestOther;
    const isTied = ownEffective === highestOther && highestOther > 0;
    const margin = ownEffective - highestOther;

    return { ownEffective, highestOther, isWinning, isTied, margin };
  };

  const evaluateToElectorate = (electorate: ElectorateState, deltaBotPoints: number, pushedOpp?: number) => {
    const scores = tallyPowerPoints(forecastElectorate(data, electorate, player), data.emperorPlayer, data.players.length);
    const effective = (points: number, owner: number) =>
      points + (owner === data.emperorPlayer && points > 0 ? 1 : 0);

    const ownRaw = (scores.find(s => s.player === player)?.points ?? 0) + deltaBotPoints;
    const ownEffective = effective(Math.max(0, ownRaw), player);

    let highestOther = 0;
    for (const s of scores) {
      if (s.player !== player) {
        const rawPoints = s.points - (s.player === pushedOpp ? 1 : 0);
        const eff = effective(Math.max(0, rawPoints), s.player);
        if (eff > highestOther) highestOther = eff;
      }
    }

    const isWinning = ownEffective > highestOther;
    const isTied = ownEffective === highestOther && highestOther > 0;
    const margin = ownEffective - highestOther;

    return { ownEffective, highestOther, isWinning, isTied, margin };
  };

  const beforeFrom = evaluateFromElectorate(fromElec, 0);
  const afterFrom = evaluateFromElectorate(fromElec, -piecePP);

  const beforeTo = evaluateToElectorate(toElec, 0);
  const afterTo = evaluateToElectorate(toElec, piecePP - (pushedOwnKnight ? 1 : 0), pushedOpponent);

  let score = 0;

  // --- 1. Evaluate impact on FROM electorate ---
  if (beforeFrom.isWinning && !afterFrom.isWinning) {
    // Severe penalty: destroying our own lead
    score -= 100;
  } else if (beforeFrom.isTied && afterFrom.margin < 0) {
    // Was tied, now falling behind
    score -= 75;
  } else if (afterFrom.isWinning) {
    // We were winning and are STILL winning after moving! Surplus influence.
    score += 20;
  } else if (beforeFrom.margin <= -2) {
    // Hopelessly losing in 'from' anyway (trailing by 2+ PP).
    // Evacuating an unusable piece is good.
    score += 15;
  }

  // Spiritual Electorate Baron safeguard in FROM:
  if (fromElec.category === 'spiritual' && piece.side === 'baron') {
    if (countBaronsInElectorate(fromElec, player) <= 1 && beforeFrom.margin >= -1) {
      score -= 60;
    }
  }

  // --- 2. Evaluate impact on TO electorate ---
  if (!beforeTo.isWinning && afterTo.isWinning) {
    // Huge gain: Taking outright lead!
    score += 60;
  } else if (!beforeTo.isWinning && !beforeTo.isTied && afterTo.isTied) {
    // Major gain: Tying for first!
    score += 45;
  } else if (beforeTo.isTied && afterTo.isWinning) {
    // Breaking a tie in our favor!
    score += 35;
  } else if (beforeTo.isWinning && beforeTo.margin === 1 && afterTo.margin > 1) {
    // Extending a 1-point lead to a safe margin
    score += 20;
  } else if (beforeTo.margin === -2 && afterTo.margin === -1) {
    // Closing in to within 1 point of the leader
    score += 15;
  } else if (beforeTo.isWinning && beforeTo.margin >= 2) {
    // Overkill: already winning comfortably by 2+ PP
    score -= 30;
  } else if (afterTo.margin <= -2) {
    // Pointless: still trailing by 2+ PP even after moving
    score -= 30;
  }

  // Spiritual Electorate considerations in TO:
  if (toElec.category === 'spiritual') {
    if (piece.side === 'baron') {
      // Bringing a Baron into a spiritual electorate where we had none and can now contest it
      if (!hasBaronInElectorate(toElec, player) && (afterTo.isWinning || afterTo.isTied)) {
        score += 25;
      }
    } else if (piece.side === 'couple') {
      // Moving a Couple into a spiritual electorate where we have NO Baron
      // means we can't become elector anyway
      if (!hasBaronInElectorate(toElec, player)) {
        score -= 25;
      }
    }
  }

  return score;
}

export function isBotWinningInElectorate(data: GameData, electorateId: ElectorateId, player: number): boolean {
  const scores = tallyPowerPoints(forecastElectorate(data, data.electorates[electorateId], player), data.emperorPlayer, data.players.length);
  const ownPoints = scores.find(score => score.player === player)?.points ?? 0;
  if (ownPoints === 0) return false;
  const effectivePoints = (points: number, owner: number) =>
    points + (owner === data.emperorPlayer && points > 0 ? 1 : 0);
  const effectiveOwnPoints = effectivePoints(ownPoints, player);
  const adjustedScores = scores.map(score => effectivePoints(score.points, score.player));
  const highestPoints = Math.max(0, ...adjustedScores);
  return effectiveOwnPoints === highestPoints
    && !scores.some(score => score.player !== player && effectivePoints(score.points, score.player) === highestPoints);
}

export function choosePermitElectorates(
  data: GameData,
  player: number,
  targets: SpaceSelectionTarget[]
): ElectorateId[] {
  const legalIds = [...new Set(targets.map(target => target.electorateId).filter((id): id is ElectorateId => !!id))];

  // Priority 0: Hard Exclusion - immediately skip any electorate where the bot is winning.
  const nonWinningIds = legalIds.filter(id => !isBotWinningInElectorate(data, id, player));
  if (nonWinningIds.length === 0) return [];

  // Priority 1: Open or single opponent electorates
  const openOrSingleOpponent = nonWinningIds.filter(electorateId => {
    const electorate = data.electorates[electorateId];
    const owners: number[] = [];
    for (const piece of electorate.aristocratSpaces) {
      if (piece) owners.push(piece.player);
    }
    for (const piece of electorate.castleSpaces) {
      if (piece) owners.push(piece.player);
    }
    for (const city of electorate.citySpaces) {
      if (city) owners.push(city.player === 'empire' ? data.emperorPlayer : city.player);
    }
    if (electorate.elector) owners.push(electorate.elector.player);
    if (electorate.grayEminence) owners.push(electorate.grayEminence.player);

    return owners.length === 0 || (owners.length === 1 && owners[0] !== player);
  });
  if (openOrSingleOpponent.length) return openOrSingleOpponent;

  // Priority 2: Contested electorates where the bot is tied for first or losing by one
  const ranked = nonWinningIds.map(electorateId => {
    const scores = tallyPowerPoints(forecastElectorate(data, data.electorates[electorateId], player), data.emperorPlayer, data.players.length);
    const ownPoints = scores.find(score => score.player === player)?.points ?? 0;
    const effectivePoints = (points: number, owner: number) =>
      points + (owner === data.emperorPlayer && points > 0 ? 1 : 0);
    const effectiveOwnPoints = effectivePoints(ownPoints, player);
    const adjustedScores = scores.map(score => effectivePoints(score.points, score.player));
    const highestPoints = Math.max(0, ...adjustedScores);
    const otherPlayers = scores.filter(score => score.player !== player && score.points > 0).length;
    return { electorateId, ownPoints, effectiveOwnPoints, highestPoints, otherPlayers };
  });

  const eligible = ranked.filter(electorate => electorate.otherPlayers <= 2);
  const tiedForFirst = eligible.filter(electorate =>
    electorate.effectiveOwnPoints === electorate.highestPoints
      && electorate.highestPoints > 0
      && electorate.otherPlayers > 0
  );
  if (tiedForFirst.length) return tiedForFirst.map(electorate => electorate.electorateId);

  const losingByOne = eligible.filter(electorate =>
    electorate.highestPoints - electorate.effectiveOwnPoints === 1
  );
  if (losingByOne.length) return losingByOne.map(electorate => electorate.electorateId);

  // Priority 3: Try any electorate at random as long as the electorate has at most 2 other players
  if (eligible.length > 0) {
    const rng = createBotRng(data, player);
    const chosen = randomItem(eligible, rng);
    return [chosen.electorateId];
  }

  return [];
}

function toTargetData(target: SpaceSelectionTarget): Record<string, unknown> {
  return {
    electorate: target.electorateId,
    spaceIndex: target.spaceIndex,
    isElectorSlot: target.spaceType === 'elector',
    isEmperor: target.spaceType === 'throne'
  };
}

export function choosePhase4Move(data: GameData, player: number): Move {
  if (data.pendingDecision?.type === 'emperor_succession_choice') {
    const target = chooseThroneNobleTarget(data, player);
    return {
      type: 'select_emperor_successor',
      electorate: target.electorateId as ElectorateId,
      spaceIndex: target.spaceIndex,
      grayEminence: target.spaceType === 'privilege'
    };
  }

  const rng = createBotRng(data, player);
  const activePlayer = data.players[player];
  const playableCards: { moves: Move[]; value: number }[] = [];

  // Holding Gray Eminence, the bot keeps its last Baron back: the card places a
  // Baron from supply in Phase V and is lost if the supply is empty by then.
  const holdsGrayEminence = activePlayer.actionCardsUsedThisRound.includes('gray_eminence');
  const spareBarons = activePlayer.baronsInSupply - (holdsGrayEminence ? 1 : 0);

  const canBuy = (cardId: ActionCardId, cost = ACTION_CARDS[cardId].cost): boolean =>
    activePlayer.thalers >= cost
    && (cardId === 'knight' || (data.cardSupply[cardId] ?? 0) > 0);
  const addCard = (cardId: ActionCardId, moves: Move[], cost?: number, extraBonus = 0): void => {
    if (!canBuy(cardId, cost) || moves.length === 0) return;

    const cardCost = cost ?? ACTION_CARDS[cardId].cost;
    // With 2 players only the user gains from a Doctor (no third player shares the
    // harm to the opponent), and there is a single Doctor card, so rank it higher.
    const doctorPriority = data.players.length === 2 ? DOCTOR_PRIORITY_2P : DOCTOR_PRIORITY;
    const basePriority = cardId === 'doctor' ? doctorPriority : cardCost * 10;
    const randomBonus = Math.floor(rng() * 25) + 1;
    const cardBonus = cardId === 'church_influence' ? churchInfluenceBonus(data, player) : 0;
    playableCards.push({ moves, value: basePriority + randomBonus + lowOccupancyBonus(data, player, cardId) + cardBonus + extraBonus });
  };

  // Only challenge the Emperor when the forecast says the bot can win: a losing
  // Rival scores nothing while everyone who voted for the Emperor gains 1 VP.
  addCard('rival', player !== data.emperorPlayer && rivalCanWin(data, player)
    ? [{ type: 'buy_action_card', cardId: 'rival' }]
    : []);

  for (const cardId of ['pope', 'church_influence', 'indulgence'] as const) {
    addCard(cardId, [{ type: 'buy_action_card', cardId }]);
  }
  // Excommunication is offered only when it should have a useful target in Phase VI,
  // or when taking it keeps the single copy away from the bot's own Electors.
  const excommunication = excommunicationValue(data, player);
  if (excommunication !== null) {
    addCard('excommunication', [{ type: 'buy_action_card', cardId: 'excommunication' }]);
  }

  const doctorTargets = getValidTargetsForMode(data, 'doctor', player)
    .filter(target => doctorHasEffectBeforeEnd(data, player, target));
  addCard('doctor', doctorTargets.map(target => ({
    type: 'buy_action_card', cardId: 'doctor', targetData: toTargetData(target)
  })));

  const permitTargets = getValidTargetsForMode(data, 'empty_aristocrat', player);
  const permitMoves: Move[] = [];
  if (spareBarons > 0) {
    const selectedElectorates = new Set(choosePermitElectorates(data, player, permitTargets));
    for (const side of ['baron', 'couple'] as const) {
      const cost = side === 'couple' ? 5 : 3;
      if (activePlayer.thalers < cost) continue;
      for (const target of permitTargets.filter(target => selectedElectorates.has(target.electorateId!))) {
        if (!isSensibleKnightPush(data, player, target.electorateId!, target.spaceIndex!, side)) continue;
        const electorate = data.electorates[target.electorateId!];
        if (side === 'couple' && electorate?.category === 'spiritual' && !hasBaronInElectorate(electorate, player)) {
          continue;
        }
        permitMoves.push({
          type: 'buy_action_card',
          cardId: 'permit',
          targetData: { ...toTargetData(target), side }
        });
      }
    }
  }
  addCard('permit', permitMoves);

  const cityTargets = activePlayer.citiesInSupply > 0
    ? getValidTargetsForMode(data, 'empty_city', player)
    : [];
  const ordinanceElectorates = [...new Set(cityTargets.map(target => target.electorateId!))];
  const ordinanceRanked = ordinanceElectorates.map(electorateId => {
    const scores = tallyPowerPoints(forecastElectorate(data, data.electorates[electorateId], player), data.emperorPlayer, data.players.length);
    const ownPoints = scores.find(score => score.player === player)?.points ?? 0;
    // The Emperor wins ties, but only when they have at least 1 PP in the electorate.
    const adjustedPoints = scores.map(score =>
      score.points + (score.player === data.emperorPlayer && score.points > 0 ? 1 : 0)
    );
    const effectiveOwnPoints = ownPoints + (player === data.emperorPlayer && ownPoints > 0 ? 1 : 0);
    const highestPoints = Math.max(...adjustedPoints);
    const isWinning = effectiveOwnPoints === highestPoints
      && !scores.some(score => score.player !== player
        && score.points + (score.player === data.emperorPlayer && score.points > 0 ? 1 : 0) === highestPoints);
    return { electorateId, ownPoints, effectiveOwnPoints, highestPoints, isWinning };
  });
  // Skip electorates where the bot already leads; among the rest, prefer a tie
  // for first, then an electorate where it trails the leader by exactly 1 PP.
  const ordinanceNotWinning = ordinanceRanked.filter(electorate =>
    !electorate.isWinning
  );
  const ordinanceTiedForFirst = ordinanceNotWinning.filter(electorate =>
    electorate.effectiveOwnPoints === electorate.highestPoints
  );
  const ordinanceLosingByOne = ordinanceNotWinning.filter(electorate =>
    electorate.highestPoints - electorate.effectiveOwnPoints === 1
  );
  const ordinancePreferred = ordinanceTiedForFirst.length ? ordinanceTiedForFirst : ordinanceLosingByOne;
  const ordinanceFallback = ordinanceNotWinning.filter(electorate => electorate.ownPoints > 0);
  const ordinanceChoiceIds = (ordinancePreferred.length
    ? ordinancePreferred
    : ordinanceFallback.length
      ? ordinanceFallback
      : ordinanceRanked).map(electorate => electorate.electorateId);
  const ordinanceTargets = cityTargets.filter(target => ordinanceChoiceIds.includes(target.electorateId!));
  addCard('ordinance', ordinanceTargets.map(target => ({
    type: 'buy_action_card', cardId: 'ordinance', targetData: toTargetData(target)
  })));

  const promotionTargets = spareBarons > 0
    ? getValidTargetsForMode(data, 'own_knight_aristocrat', player)
    : [];
  addCard('promotion', promotionTargets.map(target => ({
    type: 'buy_action_card', cardId: 'promotion', targetData: toTargetData(target)
  })));

  // Foreign King's Daughter: only for a marriage that improves a projected seat.
  // Measured against buying it freely: 53.9% win share with 4 players, 51.6% with 2.
  const marriageOptions = getValidTargetsForMode(data, 'own_baron', player).map(target => ({
    target,
    // The Emperor on the throne has no electorate, so marrying him changes no seat.
    gain: target.electorateId
      ? marriageSeatGain(data, player, target.electorateId, target.spaceType === 'elector' ? 'elector' : target.spaceIndex!)
      : 0
  }));
  const bestMarriageGain = Math.max(...marriageOptions.map(option => option.gain));
  const marriageTargets = marriageOptions
    .filter(option => option.gain > 0 && option.gain === bestMarriageGain)
    .map(option => option.target);
  addCard('foreign_kings_daughter', marriageTargets.map(target => ({
    type: 'buy_action_card', cardId: 'foreign_kings_daughter', targetData: toTargetData(target)
  })));

  const alreadyMoved = movedThisRound(data, player);
  const moveOrigins = getValidTargetsForMode(data, 'own_noble', player)
    .filter(target => target.spaceType === 'aristocrat')
    // An aristocrat moved earlier this round should have gone straight to where it
    // is best: moving it again costs a second action and thaler for one result.
    .filter(target => {
      const piece = data.electorates[target.electorateId!].aristocratSpaces[target.spaceIndex!];
      return !(piece && 'side' in piece
        && alreadyMoved.some(entry => entry.electorate === target.electorateId && entry.noble === describeNoble(piece)));
    });
  const scoredMoveCandidates: { move: Move; score: number }[] = [];
  for (const from of moveOrigins) {
    const destinations = getValidTargetsForMode(data, `empty_aristocrat_except_${from.electorateId}`, player);
    const movingPiece = data.electorates[from.electorateId!].aristocratSpaces[from.spaceIndex!];
    const movingSide = movingPiece && 'side' in movingPiece ? movingPiece.side : 'baron';
    for (const to of destinations) {
      if (!isSensibleKnightPush(data, player, to.electorateId!, to.spaceIndex!, movingSide)) continue;
      const score = scoreMoveCandidate(
        data,
        player,
        from.electorateId!,
        from.spaceIndex!,
        to.electorateId!,
        to.spaceIndex!
      );
      if (score > 0) {
        scoredMoveCandidates.push({
          score,
          move: {
            type: 'buy_action_card',
            cardId: 'move',
            targetData: {
              fromElectorate: from.electorateId,
              fromSpaceIndex: from.spaceIndex,
              toElectorate: to.electorateId,
              toSpaceIndex: to.spaceIndex
            }
          }
        });
      }
    }
  }
  const maxMoveScore = Math.max(0, ...scoredMoveCandidates.map(c => c.score));
  const moveMoves: Move[] = maxMoveScore > 0
    ? scoredMoveCandidates.filter(c => c.score === maxMoveScore).map(c => c.move)
    : [];
  addCard('move', moveMoves);

  const knightMoves: Move[] = [];
  if (activePlayer.knightsInSupply > 0) {
    const placementTargets = getValidTargetsForMode(data, 'empty_knight_target', player);
    knightMoves.push(...placementTargets.map((target): Move => ({
      type: 'place_or_move_knight',
      to: {
        electorate: target.electorateId!,
        spaceType: target.spaceType as 'aristocrat' | 'castle',
        spaceIndex: target.spaceIndex!
      }
    })));
  } else {
    const ownKnights = getValidTargetsForMode(data, 'own_knight', player);
    const emptyTargets = getValidTargetsForMode(data, 'empty_knight_target', player);
    for (const from of ownKnights) {
      for (const to of emptyTargets) {
        knightMoves.push({
          type: 'place_or_move_knight',
          from: {
            electorate: from.electorateId!,
            spaceType: from.spaceType as 'aristocrat' | 'castle',
            spaceIndex: from.spaceIndex!
          },
          to: {
            electorate: to.electorateId!,
            spaceType: to.spaceType as 'aristocrat' | 'castle',
            spaceIndex: to.spaceIndex!
          }
        });
      }
    }
  }
  // A knight costs a thaler, and unspent thalers carry over, so only spend it
  // when the knight changes a projected Phase V result for the better. The one
  // exception (rounds 1-4): placing a knight from supply to start presence in an
  // electorate where the bot has nothing yet, to build on in later rounds.
  const scoredKnightMoves = knightMoves.map(move => ({ move, gain: knightMoveGain(data, player, move) }));
  const bestKnightGain = Math.max(0, ...scoredKnightMoves.map(option => option.gain));
  if (bestKnightGain > 0) {
    addCard(
      'knight',
      scoredKnightMoves.filter(option => option.gain === bestKnightGain).map(option => option.move),
      undefined,
      bestKnightGain * KNIGHT_GAIN_VALUE
    );
  } else if (data.round < 5) {
    addCard('knight', scoredKnightMoves
      .filter(option => option.gain >= 0 && option.move.type === 'place_or_move_knight' && !option.move.from
        && !hasPresence(data.electorates[option.move.to.electorate], player))
      .map(option => option.move));
  }

  const trierReplayableCards: ActionCardId[] = [
    'doctor', 'move', 'permit', 'ordinance', 'promotion', 'foreign_kings_daughter', 'indulgence'
  ];
  const kolnPowerUnused = !data.electorates.koln.isClosed && !data.electorates.koln.privilegeUsed;
  const doctorCardsAvailable = data.cardSupply.doctor ?? 0;
  for (const electorateId of ['trier', 'koln', 'rhein', 'brandenburg'] as const) {
    const electorate = data.electorates[electorateId];
    if (electorate.isClosed || electorate.privilegeUsed || electorate.elector?.player !== player) continue;

    let privilegeMoves: Move[] = [];
    if (electorateId === 'trier') {
      const exhausted = trierReplayableCards.filter(cardId => (data.cardSupply[cardId] ?? 0) <= 0);
      const regularMoves = playableCards.flatMap(option => option.moves).filter(
        move => move.type === 'buy_action_card'
      );
      const byCard: Partial<Record<ActionCardId, Move[]>> = {
        doctor: doctorTargets.map(target => ({ type: 'buy_action_card', cardId: 'doctor', targetData: toTargetData(target) })),
        move: moveMoves,
        permit: permitMoves,
        ordinance: cityTargets.map(target => ({ type: 'buy_action_card', cardId: 'ordinance', targetData: toTargetData(target) })),
        promotion: promotionTargets.map(target => ({ type: 'buy_action_card', cardId: 'promotion', targetData: toTargetData(target) })),
        foreign_kings_daughter: marriageTargets.map(target => ({ type: 'buy_action_card', cardId: 'foreign_kings_daughter', targetData: toTargetData(target) })),
        indulgence: [{ type: 'buy_action_card', cardId: 'indulgence' }]
      };
      privilegeMoves = exhausted.flatMap(cardId => {
        const cost = cardId === 'permit' ? 3 : ACTION_CARDS[cardId].cost;
        if (activePlayer.thalers < cost) return [];
        // Prefer the already generated legal targets; rebuild target-dependent moves
        // for exhausted cards, since ordinary purchases omit depleted card stacks.
        const cardMoves = byCard[cardId] ?? regularMoves.filter(move => move.type === 'buy_action_card' && move.cardId === cardId);
        return cardMoves.map(move => ({
          type: 'use_privilege' as const,
          electorate: electorateId,
          targetData: { ...(move.type === 'buy_action_card' ? move.targetData : {}), cardId }
        }));
      });
    } else if (electorateId === 'koln') {
      privilegeMoves = doctorTargets.map(target => ({
        type: 'use_privilege', electorate: electorateId, targetData: toTargetData(target)
      }));
    } else if (electorateId === 'rhein' && spareBarons > 0) {
      const selectedElectorates = new Set(choosePermitElectorates(data, player, permitTargets));
      privilegeMoves = permitTargets
        .filter(target => selectedElectorates.has(target.electorateId!))
        .filter(target => isSensibleKnightPush(data, player, target.electorateId!, target.spaceIndex!, 'baron'))
        .map(target => ({
          type: 'use_privilege' as const,
          electorate: electorateId,
          targetData: { electorate: target.electorateId, spaceIndex: target.spaceIndex }
        }));
    } else if (electorateId === 'brandenburg' && activePlayer.baronsInSupply > 0) {
      // Gray Eminence needs a Baron in supply; without one, taking it only spends the turn.
      privilegeMoves = [{ type: 'use_privilege', electorate: electorateId }];
    }

    if (privilegeMoves.length > 0) {
      const replayedCardBonuses = Math.max(0, ...privilegeMoves.map(move => {
        const cardId = move.type === 'use_privilege'
          ? move.targetData?.cardId as ActionCardId | undefined
          : undefined;
        return cardId ? lowOccupancyBonus(data, player, cardId) : 0;
      }));
      const rheinPrivilegeBonus = electorateId === 'rhein'
        ? countLowOccupancyElectorates(data, player) * 45
        : 0;
      playableCards.push({
        moves: privilegeMoves,
        value: electorate.elector.age + doctorCardsAvailable * 10 + (kolnPowerUnused ? 10 : 0)
          + replayedCardBonuses + rheinPrivilegeBonus
      });
    }
  }

  if (playableCards.length === 0) {
    // With 2 players a failed challenge costs nothing: no one else votes, so no one
    // gains the 1 VP for backing the Emperor, and the bot has nothing left to do.
    // So instead of passing, the non-Emperor always challenges as its last action.
    if (data.players.length === 2 && player !== data.emperorPlayer && canBuy('rival')) {
      return { type: 'buy_action_card', cardId: 'rival' };
    }
    return { type: 'pass_action_phase' };
  }
  const highestValue = Math.max(...playableCards.map(card => card.value));
  const bestCards = playableCards.filter(card => card.value === highestValue);
  const selectedCard = randomItem(bestCards, rng);
  let selectedMove = randomItem(selectedCard.moves, rng);
  // The Doctor card, the Köln privilege and a Trier replay all pick their target by score.
  if (isDoctorMove(selectedMove)) {
    const scored = selectedCard.moves.filter(isDoctorMove)
      .map(move => ({ move, score: doctorTargetScore(data, player, move.targetData ?? {}) }));
    const bestScore = Math.max(...scored.map(option => option.score));
    selectedMove = randomItem(scored.filter(option => option.score === bestScore), rng).move;
  }
  const permitTarget =
    (selectedMove.type === 'buy_action_card' && selectedMove.cardId === 'permit')
    || (selectedMove.type === 'use_privilege' && selectedMove.targetData?.cardId === 'permit')
      ? selectedMove.targetData
      : undefined;
  if (permitTarget?.side === 'couple') {
    const electorateId = permitTarget.electorate as ElectorateId | undefined;
    const electorate = electorateId ? data.electorates[electorateId] : undefined;
    if (electorate?.category === 'spiritual' && !hasBaronInElectorate(electorate, player)) {
      permitTarget.side = 'baron';
    }
  }
  return selectedMove;
}

/**
 * Change in the player's projected Phase V result (seatOutcomeValue) if the Baron
 * on this space (or in the Elector seat) marries: +1 PP, but a Couple cannot
 * become an archbishop.
 */
export function marriageSeatGain(
  data: GameData, player: number, electorateId: ElectorateId, spaceIndex: number | 'elector'
): number {
  const electorate = data.electorates[electorateId];
  const after = structuredClone(electorate);
  const baron = spaceIndex === 'elector' ? after.elector : after.aristocratSpaces[spaceIndex];
  if (baron && 'side' in baron) baron.side = 'couple';
  return seatOutcomeValue(data, after, player) - seatOutcomeValue(data, electorate, player);
}

/**
 * Accept a marriage unless it makes the forecast for that seat worse, such as
 * marrying off the Baron who would become archbishop. Measured against always
 * accepting: 51.7% win share with 4 players, 52.2% with 2. Accepting only when the
 * seat forecast improves (to deny the proposer's 1 VP) did worse.
 */
export function acceptsMarriage(data: GameData, player: number, electorateId: ElectorateId, spaceIndex: number): boolean {
  return marriageSeatGain(data, player, electorateId, spaceIndex) >= 0;
}

export function choosePhase3Move(data: GameData, player: number): Move {
  const decision = data.pendingDecision;
  if (decision?.type === 'place_son') {
    const target = chooseSonPlacementTarget(data, player);
    if (!target) throw new Error('No legal electorate space is available for the Son.');
    return { type: 'place_son', electorate: target.electorate, spaceIndex: target.spaceIndex };
  }

  if (decision?.type !== 'marriage_offer') {
    throw new Error('No Royal Daughter decision is pending.');
  }

  if (decision.data?.step === 'respond') {
    const { electorate, spaceIndex } = decision.data as { electorate: ElectorateId; spaceIndex: number };
    return { type: 'respond_marriage', accept: acceptsMarriage(data, player, electorate, spaceIndex) };
  }

  const rng = createBotRng(data, player);
  // At the money cap, prefer marriage every time. Otherwise use the stated
  // 75/25 marriage/convent choice.
  if (data.players[player].thalers < thalerCap(data.players[player]) && rng() >= 0.75) {
    return { type: 'send_to_convent' };
  }

  const baronsByPlayer = new Map<number, { electorate: ElectorateId; spaceIndex: number }[]>();
  for (const electorate of Object.values(data.electorates)) {
    if (electorate.isClosed) continue;
    electorate.aristocratSpaces.forEach((piece, spaceIndex) => {
      if (!canOfferMarriage(data, player, piece)) return;
      const barons = baronsByPlayer.get(piece.player) ?? [];
      barons.push({ electorate: electorate.id, spaceIndex });
      baronsByPlayer.set(piece.player, barons);
    });
  }

  const opponents = data.players
    .filter(opponent => opponent.id !== player && (baronsByPlayer.get(opponent.id)?.length ?? 0) > 0)
    .sort((a, b) => a.victoryPoints - b.victoryPoints || a.id - b.id);
  // Offer only marriages the opponent is likely to accept (a refusal earns 1 thaler,
  // not 1 VP) unless they cannot refuse, and among those the one that helps their Elector
  // seats least.
  const declinable = canBeDeclined(data.players[player]);
  const willing = (opponent: number) => baronsByPlayer.get(opponent)!
    .filter(option => !declinable || acceptsMarriage(data, opponent, option.electorate, option.spaceIndex));
  const target = opponents.find(opponent => willing(opponent.id).length > 0);
  if (!target) return { type: 'send_to_convent' };
  const offers = willing(target.id)
    .map(option => ({ ...option, gain: marriageSeatGain(data, target.id, option.electorate, option.spaceIndex) }));
  const lowestGain = Math.min(...offers.map(option => option.gain));
  const baron = randomItem(offers.filter(option => option.gain === lowestGain), rng);
  return {
    type: 'propose_marriage',
    targetPlayer: target.id,
    electorate: baron.electorate,
    spaceIndex: baron.spaceIndex
  };
}

export function choosePhase5Move(data: GameData, player: number): Move {
  const rng = createBotRng(data, player);
  const decision = data.pendingDecision;
  if (decision?.type === 'gray_eminence_choice') {
    const eligible = Object.values(data.electorates).filter(
      electorate => !electorate.isClosed && !electorate.grayEminence
    );
    if (eligible.length === 0) {
      throw new Error('No eligible electorate for Gray Eminence.');
    }

    const ranked = eligible.map(electorate => {
      const scores = tallyPowerPoints(electorate, data.emperorPlayer, data.players.length);
      const ownPoints = scores.find(score => score.player === player)?.points ?? 0;
      const highestPoints = scores[0]?.points ?? 0;
      const tiedForFirst = ownPoints > 0
        && ownPoints === highestPoints
        && scores.filter(score => score.points === highestPoints).length > 1;
      return { electorate, ownPoints, highestPoints, tiedForFirst };
    });

    const emperorBehindByOne = ranked.filter(
      target => target.highestPoints - target.ownPoints === 1
    );
    const tiedForFirst = ranked.filter(target => target.tiedForFirst);
    const preferred = player === data.emperorPlayer
      ? emperorBehindByOne
      : tiedForFirst.length > 0
        ? tiedForFirst
        : emperorBehindByOne;
    const target = randomItem((preferred.length > 0 ? preferred : ranked).map(item => item.electorate), rng);
    return { type: 'place_gray_eminence', electorate: target.id };
  }

  if (decision?.type === 'elector_choice') {
    const electorate = decision.data?.electorate as ElectorateId;
    const choices = decision.data?.eligibleNobles as number[];
    return { type: 'select_elector', electorate, spaceIndex: randomItem(choices, rng) };
  }
  if (decision?.type !== 'tie_break') {
    throw new Error('The Phase V bot only handles tie-break decisions.');
  }

  const electorate = decision.data?.electorate as ElectorateId;
  if (decision.data?.stage === 'choose_noble') {
    const eligibleNobles = decision.data.eligibleNobles as { spaceIndex: number }[];
    return {
      type: 'tie_break_select_noble',
      electorate,
      spaceIndex: randomItem(eligibleNobles, rng).spaceIndex
    };
  }

  const tiedPlayers = (decision.data?.tiedPlayers as number[]) ?? [];
  if (tiedPlayers.includes(data.emperorPlayer)) {
    return { type: 'tie_break_elector', electorate, chosenPlayer: data.emperorPlayer };
  }

  // There is no "choose no one": picking a tied player who cannot take the seat
  // leaves it empty, so no opponent gains the Elector's +2 VP or its vote.
  const seatElectorate = data.electorates[electorate];
  const cannotTakeSeat = tiedPlayers.filter(tiedPlayer => !canTakeElectorSeat(seatElectorate, tiedPlayer));
  if (cannotTakeSeat.length > 0) {
    return { type: 'tie_break_elector', electorate, chosenPlayer: randomItem(cannotTakeSeat, rng) };
  }

  const nonRivalPlayers = tiedPlayers.filter(tiedPlayer => tiedPlayer !== data.rivalPlayer);
  const candidates = nonRivalPlayers.length > 0 ? nonRivalPlayers : tiedPlayers;
  const lowestVictoryPoints = Math.min(...candidates.map(candidate => data.players[candidate].victoryPoints));
  const leastSuccessfulPlayers = candidates.filter(candidate => data.players[candidate].victoryPoints === lowestVictoryPoints);
  return { type: 'tie_break_elector', electorate, chosenPlayer: randomItem(leastSuccessfulPlayers, rng) };
}

/**
 * Which candidate a player is expected to vote for: candidates vote for
 * themselves, and everyone else is assumed to vote the way the bots do, for the
 * candidate with fewer VP. null when the candidates are level on VP (a coin flip).
 */
export function predictedVote(
  data: GameData,
  player: number,
  vp: number[] = data.players.map(other => other.victoryPoints)
): 'emperor' | 'rival' | null {
  if (player === data.emperorPlayer) return 'emperor';
  if (player === data.rivalPlayer) return 'rival';
  if (data.rivalPlayer === null) return 'emperor';
  const emperorVp = vp[data.emperorPlayer] ?? 0;
  const rivalVp = vp[data.rivalPlayer] ?? 0;
  return emperorVp < rivalVp ? 'emperor' : rivalVp < emperorVp ? 'rival' : null;
}

/**
 * Who should hold the Elector seat after Phase V, as the bot forecasts it
 * (see seatOutcomeValue): a player, null for an empty seat, or undefined when
 * the Emperor will decide a tie between others and the result is unknown.
 */
export function projectedElector(data: GameData, electorate: ElectorateState, player: number): number | null | undefined {
  const forecast = forecastElectorate(data, electorate, player);
  const tallies = tallyPowerPoints(forecast, data.emperorPlayer, data.players.length);
  if (tallies.length === 0) return null;
  const leaders = tallies.filter(tally => tally.points === tallies[0].points).map(tally => tally.player);
  const seat = (holder: number) => (canTakeElectorSeat(forecast, holder) ? holder : null);
  if (leaders.length === 1) return seat(leaders[0]);
  if (leaders.includes(data.emperorPlayer)) return seat(data.emperorPlayer);
  return undefined;
}

/** Votes an Elector of this electorate casts (Bohemia's has 2). */
function electorVotes(electorateId: ElectorateId): number {
  return electorateId === 'bohemia' ? 2 : 1;
}

/**
 * Whether to offer Excommunication in Phase IV: 0 (offer it at its usual
 * value) or null (do not take it). The card silences one secular Elector and must be used, so it helps
 * only if a secular seat is forecast to be held by someone voting against the
 * bot's side. Before the Rival is known the sides are unknown, so such seats
 * count half. A target counts fully when the forecast election is close enough
 * for its votes to matter. The bot also takes it to protect its own Bohemia
 * Elector (2 votes): there is one copy, and an opponent could silence that seat.
 */
export function excommunicationValue(data: GameData, player: number): number | null {
  const secular = Object.values(data.electorates).filter(electorate => electorate.category === 'secular' && !electorate.isClosed);
  const holders = secular.map(electorate => ({ id: electorate.id, holder: projectedElector(data, electorate, player) }));

  const sideKnown = data.rivalPlayer !== null;
  // Votes are cast after Phase V, so compare the VP players should have by then.
  const vp = projectedVictoryPoints(data, player);
  const ownSide = sideKnown ? predictedVote(data, player, vp) : null;
  const sideOf = (holder: number) => (sideKnown ? predictedVote(data, holder, vp) : null);

  // Votes the card could take from the other side, with how sure the bot is of that.
  let usefulVotes = 0;
  for (const { id, holder } of holders) {
    if (holder === null || holder === undefined || holder === player) continue;
    const holderSide = sideOf(holder);
    const certainty = ownSide === null || holderSide === null ? 0.5 : holderSide === ownSide ? 0 : 1;
    usefulVotes = Math.max(usefulVotes, electorVotes(id) * certainty);
  }

  // Close election? Count forecast Elector votes plus held Pope cards for each side.
  let closeness = 1;
  if (ownSide !== null) {
    let margin = 0;
    for (const electorate of Object.values(data.electorates)) {
      if (electorate.isClosed) continue;
      const holder = projectedElector(data, electorate, player);
      if (holder === null || holder === undefined) continue;
      const side = holder === player ? ownSide : predictedVote(data, holder, vp);
      if (side) margin += (side === ownSide ? 1 : -1) * electorVotes(electorate.id);
    }
    for (const other of data.players) {
      if (!other.actionCardsUsedThisRound.includes('pope')) continue;
      const side = other.id === player ? ownSide : predictedVote(data, other.id, vp);
      if (side) margin += side === ownSide ? 1 : -1;
    }
    // Silencing helps when the bot's side trails by no more than the votes it removes,
    // or leads narrowly (forecasts can be wrong); otherwise it hardly matters.
    closeness = margin >= -usefulVotes && margin <= 1 ? 1 : 0.3;
  }

  // Gate only: when worth taking, the card keeps its usual value. (A bonus on top
  // made bots take it nearly every round and lose more games, so there is none.)
  const hasTarget = usefulVotes * closeness >= 1 || (!sideKnown && usefulVotes >= 1);
  const deniesBohemia = holders.some(entry => entry.id === 'bohemia' && entry.holder === player);
  return hasTarget || deniesBohemia ? 0 : null;
}

/**
 * Each player's VP as the bot expects them at the Imperial Election: current VP
 * plus, before Phase V, the forecast Elector rewards (+2 for a new Elector, +1 for
 * holding Mainz). Voters back the candidate with fewer VP at voting time, so a
 * new seat can flip who that is.
 */
export function projectedVictoryPoints(data: GameData, player: number): number[] {
  const vp = data.players.map(other => other.victoryPoints);
  const beforePhaseV = ['phase_1_income', 'phase_2_aging', 'phase_3_descendants', 'phase_4_actions'].includes(data.phase);
  if (!beforePhaseV) return vp;
  for (const electorate of Object.values(data.electorates)) {
    if (electorate.isClosed) continue;
    const holder = projectedElector(data, electorate, player);
    if (holder === null || holder === undefined) continue;
    if (electorate.elector?.player !== holder) vp[holder] += 2;
    if (electorate.id === 'mainz') vp[holder] += 1;
  }
  return vp;
}

/**
 * Forecast of the Imperial Election if `player` takes the Rival card now:
 * Elector seats as forecast after Phase V (seats the Emperor will decide between
 * others are left out), Pope cards in play, and Church Influence or
 * Excommunication cards already held. Other voters are assumed to back the
 * candidate with fewer VP, as predictedVote does; on equal VP their votes are
 * undecided.
 */
export function rivalElectionForecast(data: GameData, player: number): { rival: number; emperor: number; undecided: number } {
  const emperor = data.emperorPlayer;
  // Voters compare VP at voting time, after Phase V's Elector rewards.
  const vp = projectedVictoryPoints(data, player);
  const playerVp = vp[player] ?? 0;
  const emperorVp = vp[emperor] ?? 0;
  const sideOf = (voter: number): 'rival' | 'emperor' | null => {
    if (voter === player) return 'rival';
    if (voter === emperor) return 'emperor';
    return emperorVp < playerVp ? 'emperor' : playerVp < emperorVp ? 'rival' : null;
  };
  const forecast = { rival: 0, emperor: 0, undecided: 0 };
  const add = (voter: number, votes: number) => {
    const side = sideOf(voter);
    if (side) forecast[side] += votes;
    else forecast.undecided += votes;
  };

  const seats: { id: ElectorateId; holder: number }[] = [];
  for (const electorate of Object.values(data.electorates)) {
    if (electorate.isClosed) continue;
    const holder = projectedElector(data, electorate, player);
    if (holder === null || holder === undefined) continue;
    seats.push({ id: electorate.id, holder });
    add(holder, electorVotes(electorate.id));
  }
  for (const voter of data.players) {
    const cards = [...voter.actionCardsInPlay, ...voter.actionCardsUsedThisRound];
    if (cards.includes('pope')) add(voter.id, 1);
    if (cards.includes('church_influence')) {
      const gain = Math.max(0, ...Object.values(data.electorates)
        .filter(electorate => electorate.category === 'spiritual' && !electorate.isClosed)
        .map(electorate => projectedChurchInfluenceGain(data, electorate, voter.id)));
      add(voter.id, gain);
    }
  }
  // The bot's own Excommunication silences the Emperor side's biggest secular seat.
  const own = data.players[player];
  if (own && [...own.actionCardsInPlay, ...own.actionCardsUsedThisRound].includes('excommunication')) {
    const silenced = Math.max(0, ...seats
      .filter(seat => data.electorates[seat.id].category === 'secular' && seat.holder !== player && sideOf(seat.holder) === 'emperor')
      .map(seat => electorVotes(seat.id)));
    forecast.emperor -= silenced;
  }
  return forecast;
}

/**
 * Whether taking the Rival card is worth it: the forecast must give the Rival
 * more votes than the Emperor even if half of the undecided votes go to the
 * Emperor (a tied vote goes to the Emperor).
 */
export function rivalCanWin(data: GameData, player: number): boolean {
  const forecast = rivalElectionForecast(data, player);
  return forecast.rival > forecast.emperor + forecast.undecided / 2;
}

/**
 * How the player will vote in the Imperial Election; null means a coin flip.
 * Candidates vote for themselves. Everyone else forecasts the result from the
 * votes on the table, assuming the other voters back the candidate with fewer
 * VP (predictedVote). If the election is decided whatever this player does, it
 * backs the winner, for the 1 VP that voting for the winner pays. If its votes
 * can still change the result, it backs the candidate with fewer VP, keeping the
 * Emperor's rewards away from the stronger player. A tied vote goes to the Emperor.
 */
export function expectedElectionVote(data: GameData, player: number): 'emperor' | 'rival' | null {
  if (player === data.emperorPlayer) return 'emperor';
  if (player === data.rivalPlayer) return 'rival';
  if (data.rivalPlayer === null) return 'emperor';

  let emperorVotes = 0;
  let rivalVotes = 0;
  let undecidedVotes = 0;
  for (const other of data.players) {
    if (other.id === player) continue;
    const votes = votesBreakdown(data, other.id).total;
    const side = predictedVote(data, other.id);
    if (side === 'emperor') emperorVotes += votes;
    else if (side === 'rival') rivalVotes += votes;
    else undecidedVotes += votes;
  }
  const ownVotes = votesBreakdown(data, player).total;
  if (emperorVotes >= rivalVotes + undecidedVotes + ownVotes) return 'emperor';
  if (rivalVotes > emperorVotes + undecidedVotes + ownVotes) return 'rival';
  return predictedVote(data, player);
}

/**
 * Chooses a target electorate for the Excommunication action card during Phase VI (Emperor Election).
 *
 * The card silences one secular Elector, and using it is not optional. The bot
 * picks the Elector that takes the most votes away from the candidate it is
 * voting against (Bohemia's Elector has 2 votes), and avoids the Electors of the
 * candidate it backs. When every choice hurts its own side, it picks the one
 * that costs the fewest votes.
 */
export function chooseExcommunicationTarget(
  data: GameData,
  player: number,
  eligibleElectorates?: ElectorateId[]
): ElectorateId {
  const chosenElectorates = (data.pendingDecision?.data?.chosenElectorates as ElectorateId[] | undefined) ?? [];
  const eligible = eligibleElectorates ?? Object.values(data.electorates)
    .filter(e => !e.isClosed && e.category === 'secular' && !chosenElectorates.includes(e.id))
    .map(e => e.id);

  if (eligible.length === 0) {
    throw new Error('No eligible secular electorate to excommunicate.');
  }

  const ownSide = expectedElectionVote(data, player);
  const scored = eligible.map(id => {
    const holder = data.electorates[id].elector?.player;
    // An empty seat wastes the card (value 0, no votes); the bot's own Elector is
    // the last resort, below even an ally's.
    if (holder === undefined) return { id, votes: 0, value: 0 };
    if (holder === player) return { id, votes: id === 'bohemia' ? 2 : 1, value: -100 };
    const votes = id === 'bohemia' ? 2 : 1;
    const holderSide = holder === undefined ? null : predictedVote(data, holder);
    const direction = ownSide === null || holderSide === null ? 0 : holderSide === ownSide ? -1 : 1;
    return { id, votes, value: direction * votes };
  });
  const bestValue = Math.max(...scored.map(option => option.value));
  const best = scored.filter(option => option.value === bestValue);
  // Among equally good targets, a bigger silenced block is better when it hurts
  // the other side, and no worse when the effect is unknown.
  const rng = createBotRng(data, player);
  const mostVotes = Math.max(...best.map(option => option.votes));
  return randomItem(best.filter(option => bestValue < 0 || option.votes === mostVotes), rng).id;
}

export function choosePhase6Move(data: GameData, player: number): Move {
  const rng = createBotRng(data, player);
  const decision = data.pendingDecision;

  if (decision?.type === 'dethroned_emperor_choice') {
    const targets = getValidTargetsForMode(data, 'dethroned_emperor', player);
    const targetElectorates = [...new Set(targets.map(target => target.electorateId!))];
    const tallies = new Map(targetElectorates.map(electorateId => {
      const scores = tallyPowerPoints(data.electorates[electorateId], data.emperorPlayer, data.players.length);
      return [electorateId, scores];
    }));
    const withLessPower = targetElectorates.filter(electorateId => {
      const scores = tallies.get(electorateId)!;
      const own = scores.find(score => score.player === player)?.points ?? 0;
      return scores.some(score => score.player !== player && score.points > own);
    });
    const withAnyPower = targetElectorates.filter(electorateId =>
      tallies.get(electorateId)!.some(score => score.points > 0)
    );
    const roll = rng();
    const preferred = roll < 0.6
      ? withLessPower
      : roll < 0.9
        ? withAnyPower
        : targetElectorates;
    const fallback = roll < 0.6
      ? (withAnyPower.length ? withAnyPower : targetElectorates)
      : targetElectorates;
    const electorate = randomItem(preferred.length ? preferred : fallback, rng);
    const space = randomItem(targets.filter(target => target.electorateId === electorate), rng);
    return {
      type: 'place_dethroned_emperor',
      electorate,
      spaceIndex: space.spaceIndex!
    };
  }

  if (decision?.type === 'election_card_choice') {
    const choices = decision.data?.choices as { cardId: 'church_influence' | 'excommunication'; owner: number; electorateIds: ElectorateId[] }[];
    const index = (decision.data?.index as number) ?? 0;
    const currentChoice = choices?.[index];
    const chosenElectorates = (decision.data?.chosenElectorates as ElectorateId[] | undefined) ?? [];
    const eligible = currentChoice?.electorateIds.filter(id => !chosenElectorates.includes(id)) ?? [];

    if (currentChoice?.cardId === 'excommunication') {
      const electorate = chooseExcommunicationTarget(data, player, eligible);
      return { type: 'select_election_card_target', electorate };
    }

    const electorate = chooseChurchInfluenceTarget(data, player, eligible);
    return { type: 'select_election_card_target', electorate };
  }

  if (decision?.type === 'secret_vote') {
    if (player === data.emperorPlayer) {
      return { type: 'cast_vote', vote: 'emperor' };
    }
    if (player === data.rivalPlayer) {
      return { type: 'cast_vote', vote: 'rival' };
    }
    const vote = expectedElectionVote(data, player) ?? (rng() < 0.5 ? 'emperor' : 'rival');
    return { type: 'cast_vote', vote };
  }

  if (decision?.type === 'emperor_noble_choice') {
    // Electors occupy a separate slot and are never eligible to ascend.
    const pick = chooseThroneNobleTarget(data, player);
    return {
      type: 'select_new_emperor_noble',
      electorate: pick.electorateId as ElectorateId,
      spaceIndex: pick.spaceIndex,
      grayEminence: pick.spaceType === 'privilege'
    };
  }

  throw new Error(`The Phase VI bot cannot handle move for decision: ${decision?.type}`);
}

/**
 * Strategy for Phase VII (Emperor Action - Empire City placement or movement):
 *
 * 1. Find all electorates that have space (an empty city space) and where the Emperor is not elector.
 * 2. In these electorates, check if the Emperor is losing by 1 PP. If yes, select one of them.
 * 3. Otherwise, select 1 electorate where the Emperor has at least 1 aristocrat.
 */
export function chooseEmperorCityTarget(
  data: GameData,
  player: number,
  excludeElectorate?: ElectorateId
): ElectorateId {
  const hasEmperorAristocrat = (e: ElectorateState): boolean => {
    const hasInSpaces = e.aristocratSpaces.some(
      piece => piece !== null && 'side' in piece && piece.player === player
    );
    const isElector = e.elector?.player === player;
    return hasInSpaces || isElector;
  };

  // All open electorates with an available city space
  const openWithSpace = Object.values(data.electorates).filter(
    e => !e.isClosed && e.id !== excludeElectorate && e.citySpaces.some(s => s === null)
  );

  if (openWithSpace.length === 0) {
    throw new Error('No open electorate with available city space.');
  }

  // 1. "first get all electorates that have space and the emperor is not elector"
  const candidateElectorates = openWithSpace.filter(
    e => !e.elector || e.elector.player !== player
  );

  // 2. "then see if in this electorates, he is losing by 1 PP. If yes select one of them"
  const losingBy1 = candidateElectorates.filter(e => {
    const tallies = tallyPowerPoints(e, player, data.players.length);
    if (tallies.length === 0) return false;
    const topScore = tallies[0].points;
    const emperorScore = tallies.find(t => t.player === player)?.points ?? 0;
    return topScore - emperorScore === 1;
  });

  const rng = createBotRng(data, player);

  if (losingBy1.length > 0) {
    const withNoble = losingBy1.filter(hasEmperorAristocrat);
    return (withNoble.length > 0 ? randomItem(withNoble, rng) : randomItem(losingBy1, rng)).id;
  }

  // 3. "otherwise select 1 electorate that he has at least 1 aristocrat"
  const withAristocrat = openWithSpace.filter(hasEmperorAristocrat);
  if (withAristocrat.length > 0) {
    const notElectorWithAristocrat = withAristocrat.filter(
      e => !e.elector || e.elector.player !== player
    );
    if (notElectorWithAristocrat.length > 0) {
      return randomItem(notElectorWithAristocrat, rng).id;
    }
    return randomItem(withAristocrat, rng).id;
  }

  // Fallback: any open electorate with space
  return randomItem(openWithSpace, rng).id;
}

export function choosePhase7Move(data: GameData, player: number): Move {
  const rng = createBotRng(data, player);
  const decision = data.pendingDecision;
  if (decision?.type !== 'emperor_city_choice') {
    throw new Error(`The Phase VII bot only handles emperor_city_choice decisions, got: ${decision?.type}`);
  }

  const action = decision.data?.action;

  if (action === 'move_empire_city') {
    const empireCities: { electorate: ElectorateId; spaceIndex: number }[] = [];
    for (const e of Object.values(data.electorates)) {
      if (e.isClosed) continue;
      e.citySpaces.forEach((space, idx) => {
        if (space && space.player === 'empire') {
          empireCities.push({ electorate: e.id, spaceIndex: idx });
        }
      });
    }

    if (empireCities.length === 0) {
      throw new Error('No Empire City on the board to move.');
    }

    // Pick target destination electorate
    const targetElectorateId = chooseEmperorCityTarget(data, player);
    const toSpaceIndex = data.electorates[targetElectorateId].citySpaces.findIndex(s => s === null);

    // Pick from which city to move (prefer one from a different electorate)
    const fromCandidates = empireCities.filter(c => c.electorate !== targetElectorateId);
    const fromCity = fromCandidates.length > 0 ? randomItem(fromCandidates, rng) : empireCities[0];

    return {
      type: 'emperor_move_city',
      from: { electorate: fromCity.electorate, spaceIndex: fromCity.spaceIndex },
      to: { electorate: targetElectorateId, spaceIndex: toSpaceIndex }
    };
  }

  // Default action: place_empire_city
  const targetElectorateId = chooseEmperorCityTarget(data, player);
  const targetSpaceIndex = data.electorates[targetElectorateId].citySpaces.findIndex(s => s === null);

  return {
    type: 'emperor_place_city',
    electorate: targetElectorateId,
    spaceIndex: targetSpaceIndex
  };
}

interface SetupCandidate {
  electorate: ElectorateState;
  spaceType: 'elector' | 'aristocrat' | 'castle';
  spaceIndex: number;
}

export function chooseManualSetupMove(data: GameData, player: number): Move {
  const rng = createBotRng(data, player);
  const stage = data.setupStep ?? 0;

  if (stage === -1) {
    const openWithCity = Object.values(data.electorates).filter(
      e => !e.isClosed && e.citySpaces.some(s => s === null)
    );
    if (openWithCity.length === 0) {
      throw new Error('No open electorate with available city space for manual setup.');
    }
    const chosen = randomItem(openWithCity, rng);
    const spaceIndex = chosen.citySpaces.findIndex(s => s === null);
    return {
      type: 'emperor_place_city',
      electorate: chosen.id,
      spaceIndex
    };
  }

  const candidates = Object.values(data.electorates).filter(e => !e.isClosed).flatMap((e): SetupCandidate[] => {
    if (stage === 0) return e.elector ? [] : [{ electorate: e, spaceType: 'elector', spaceIndex: 0 }];
    const aristocratSlot = e.aristocratSpaces.findIndex(space => space === null);
    if (stage !== 4) return aristocratSlot < 0 ? [] : [{ electorate: e, spaceType: 'aristocrat', spaceIndex: aristocratSlot }];
    if (aristocratSlot >= 0) return [{ electorate: e, spaceType: 'aristocrat', spaceIndex: aristocratSlot }];
    const castleSlot = e.castleSpaces.findIndex(space => space === null);
    return castleSlot < 0 ? [] : [{ electorate: e, spaceType: 'castle', spaceIndex: castleSlot }];
  });
  if (!candidates.length) {
    throw new Error('No legal setup spaces remain for the bot.');
  }

  // Spread each bot's own pieces across electorates first. The log then
  // helps balance overall setup density, with the latest logged choice
  // only breaking ties.
  const lastLoggedElectorate = [...data.log].reverse().find(entry =>
    entry.phase === 'manual_setup' && entry.electorateId
  )?.electorateId;
  const usedCount = new Map<string, number>();
  for (const entry of data.log) {
    if (entry.phase === 'manual_setup' && entry.electorateId) {
      usedCount.set(entry.electorateId, (usedCount.get(entry.electorateId) ?? 0) + 1);
    }
  }
  const withoutOwnPiece = candidates.filter(({ electorate }) => {
    if (electorate.elector?.player === player) return false;
    if (electorate.aristocratSpaces.some(piece => piece !== null && piece.player === player)) return false;
    return !electorate.castleSpaces.some(piece => piece?.player === player);
  });
  const spreadCandidates = withoutOwnPiece.length ? withoutOwnPiece : candidates;
  const leastUsedCount = Math.min(...spreadCandidates.map(candidate => usedCount.get(candidate.electorate.id) ?? 0));
  const leastUsedCandidates = spreadCandidates.filter(candidate =>
    (usedCount.get(candidate.electorate.id) ?? 0) === leastUsedCount
  );
  const candidate = leastUsedCandidates.find(item => item.electorate.id === lastLoggedElectorate)
    ?? leastUsedCandidates[0];
  return {
    type: 'setup_place_noble',
    electorate: candidate.electorate.id,
    spaceType: candidate.spaceType,
    spaceIndex: candidate.spaceIndex
  };
}

export function chooseBotMove(data: GameData, player: number): Move {
  if (data.phase === 'manual_setup') {
    return chooseManualSetupMove(data, player);
  }
  if (data.pendingDecision?.type === 'emperor_succession_choice') {
    return choosePhase4Move(data, player);
  }
  if (data.pendingDecision?.type === 'dethroned_emperor_choice') {
    return choosePhase6Move(data, player);
  }
  if (data.phase === 'phase_3_descendants') {
    return choosePhase3Move(data, player);
  }
  if (data.phase === 'phase_2_aging' || data.phase === 'phase_4_actions') {
    return choosePhase4Move(data, player);
  }
  if (data.phase === 'phase_5_new_electors') {
    return choosePhase5Move(data, player);
  }
  if (data.phase === 'phase_6_elect_emperor') {
    return choosePhase6Move(data, player);
  }
  if (data.phase === 'phase_7_emperor_action') {
    return choosePhase7Move(data, player);
  }
  throw new Error(`No bot move available for phase: ${data.phase}`);
}

export function moveAI(data: GameData, player: number, context?: ClockContext): GameData {
  const botMove = chooseBotMove(data, player);
  return commitPending(move(data, botMove, player, context));
}
