import { basicIncome } from '../../../engine/src/income.js';
import { thalerCap } from '../../../engine/src/thalers.js';
import {
  getContrastTextColor,
  getPlayerHex,
  getPlayerTint,
  getSeatBadges,
  renderPlayerSymbolHtml,
  type ViewerRenderContext
} from '../appearance.js';
import { getCardColor, getCardUIData, getElectorateShortName } from '../constants.js';
import { t } from '../i18n.js';
import type { ElectorateId, GameData } from '../types.js';

export interface PlayerInteractionCallbacks {
  onOpenPlayer?: (seat: number) => void;
  onHoverPlayer?: (seat: number, el: HTMLElement) => void;
  onLeavePlayer?: () => void;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]!);
}

export class PlayersComponent {
  private container: HTMLElement;
  private callbacks: PlayerInteractionCallbacks;

  constructor(container: HTMLElement, callbacks: PlayerInteractionCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
  }

  public render(data: GameData, ctx: ViewerRenderContext): void {
    this.container.innerHTML = `
      <div class="players-panel">
        <h3 class="panel-section-title">${escapeHtml(t('players.title'))}</h3>
        <div class="players-grid">
          ${data.players
            .map((player) => {
              const isCurrentTurn = data.activePlayerIndex === player.id;
              const isMe = ctx.activeSeat === player.id;
              const hex = getPlayerHex(data, player.id, ctx.bgs);
              const tint = getPlayerTint(data, player.id, ctx.bgs);
              const avatarUrl = ctx.avatars[player.id]?.trim() || '';
              const initial = (player.name.trim().charAt(0) || String(player.id + 1)).toUpperCase();
              const initialColor = getContrastTextColor(hex);
              const badges = getSeatBadges(player.id, ctx.bgs);

              // Controlled electorates & expected next-round Phase I income (matches engine/src/phases/income.ts)
              const controlledElectors: string[] = [];
              let ownCities = 0;
              let foreignCities = 0;
              let saxonyBonus = 0;
              for (const [eId, eState] of Object.entries(data.electorates) as [ElectorateId, GameData['electorates'][ElectorateId]][]) {
                if (eState.isClosed) continue;
                for (const city of eState.citySpaces) {
                  if (city && city.player === player.id) ownCities++;
                }
                if (eState.elector && eState.elector.player === player.id) {
                  controlledElectors.push(getElectorateShortName(eId));
                  for (const city of eState.citySpaces) {
                    if (city && city.player !== player.id && city.player !== 'empire') {
                      foreignCities++;
                    }
                  }
                  if (eId === 'saxony') saxonyBonus = 2;
                }
              }

              const cap = thalerCap(player);
              const baseIncome = basicIncome(player);
              const expectedIncome = baseIncome + ownCities + foreignCities + saxonyBonus;
              const showExpectedIncome = data.round < 5 && data.phase !== 'game_ended' && !player.dropped;
              const lostToCap = Math.max(0, player.thalers + expectedIncome - cap);
              let thalersTooltip = t('players.thalersTitle', { cap });
              if (showExpectedIncome) {
                const breakdownParts = [t('players.income.basic', { count: baseIncome })];
                if (ownCities > 0) breakdownParts.push(t('players.income.ownCities', { count: ownCities }));
                if (foreignCities > 0) breakdownParts.push(t('players.income.foreignCities', { count: foreignCities }));
                if (saxonyBonus > 0) breakdownParts.push(t('players.income.saxony', { count: saxonyBonus }));
                thalersTooltip += `\n${t('players.income.summary', {
                  total: expectedIncome,
                  breakdown: breakdownParts.join(' + ')
                })}`;
                if (lostToCap > 0) {
                  thalersTooltip += `\n${t('players.income.capWarning', { cap, lost: lostToCap })}`;
                }
              }

              // Count blue and pink cards acquired during the current round.
              const blueCount = player.actionCardsUsedThisRound.filter(
                (c) => getCardColor(c) === 'blue'
              ).length;
              const pinkCount = player.actionCardsUsedThisRound.filter(
                (c) => getCardColor(c) === 'pink'
              ).length;

              // Forecast next round's Phase III descendant (omitted in final Round 5 or after game end).
              let offspringHtml = '';
              if (data.round < 5 && data.phase !== 'game_ended' && !player.dropped) {
                if (blueCount > pinkCount) {
                  const reason = t('players.offspring.sonTitle', { blue: blueCount, pink: pinkCount });
                  offspringHtml = `<span class="offspring-arrow" aria-hidden="true">→</span><span class="offspring-badge offspring-son" title="${escapeHtml(reason)}"><span class="offspring-symbol" aria-hidden="true">♂</span> ${escapeHtml(t('players.offspring.son'))}</span>`;
                } else if (blueCount + pinkCount > 0) {
                  const reason =
                    pinkCount > blueCount
                      ? t('players.offspring.daughterMoreTitle', { blue: blueCount, pink: pinkCount })
                      : t('players.offspring.daughterTieTitle', { blue: blueCount, pink: pinkCount });
                  offspringHtml = `<span class="offspring-arrow" aria-hidden="true">→</span><span class="offspring-badge offspring-daughter" title="${escapeHtml(reason)}"><span class="offspring-symbol" aria-hidden="true">♀</span> ${escapeHtml(t('players.offspring.daughter'))}</span>`;
                } else {
                  const reason = t('players.offspring.noneTitle');
                  offspringHtml = `<span class="offspring-arrow" aria-hidden="true">→</span><span class="offspring-badge offspring-none" title="${escapeHtml(reason)}">${escapeHtml(t('players.offspring.none'))}</span>`;
                }
              }

              const badgesHtml = badges
                .filter((badge) => Boolean(badge.url))
                .map(
                  (badge) =>
                    `<img class="player-supporter-badge" src="${escapeHtml(badge.url)}" alt="${escapeHtml(badge.label)}" title="${escapeHtml(badge.label)}" />`
                )
                .join('');

              const avatarHtml = avatarUrl
                ? `<span class="player-avatar-wrap" style="border-color: ${hex}; background: ${hex}; color: ${initialColor};">
                    <img class="player-avatar-img" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(player.name)}" />
                    <span class="player-avatar-fallback" aria-hidden="true">${escapeHtml(initial)}</span>
                   </span>`
                : `<span class="player-avatar-wrap player-avatar-fallback-only" style="border-color: ${hex}; background: ${hex}; color: ${initialColor};" aria-hidden="true">${escapeHtml(initial)}</span>`;

              return `
                <div class="player-card ${isCurrentTurn ? 'active-turn' : ''} ${isMe ? 'is-me' : ''} ${player.dropped ? 'is-dropped' : ''}"
                     style="border-inline-start: 5px solid ${hex}; background: ${tint};">
                  <div class="player-card-header">
                    <div class="player-name-wrapper">
                      <button type="button"
                              class="player-identity-trigger"
                              data-seat="${player.id}"
                              aria-label="${escapeHtml(t('players.viewProfile', { name: player.name }))}">
                        ${avatarHtml}
                        <span class="player-dot" style="background: ${hex};"></span>
                        ${renderPlayerSymbolHtml(player.id, hex, ctx.colorBlind, ctx.bgs)}
                        <span class="player-title">${escapeHtml(player.name)}</span>
                      </button>
                      ${badgesHtml}
                      ${isMe ? `<span class="you-tag">${escapeHtml(t('players.you'))}</span>` : ''}
                      ${data.emperorPlayer === player.id ? `<span class="emperor-tag">${escapeHtml(t('players.emperor'))}</span>` : ''}
                      ${data.rivalPlayer === player.id ? `<span class="rival-tag">${escapeHtml(t('players.rival'))}</span>` : ''}
                    </div>
                    <div class="player-status-tags">
                      ${player.dropped ? `<span class="dropped-tag">${escapeHtml(t('players.dropped'))}</span>` : ''}
                      ${!player.dropped && player.hasPassedActionPhase ? `<span class="passed-tag">${escapeHtml(t('players.passed'))}</span>` : ''}
                    </div>
                  </div>

                  <!-- Resources -->
                  <div class="player-stats-row">
                    <div class="stat-box thalers-stat" title="${escapeHtml(thalersTooltip)}">
                      <span class="stat-icon" aria-hidden="true">💰</span>
                      <span class="stat-val">$${player.thalers}</span>
                      ${
                        showExpectedIncome
                          ? `<span class="stat-income${lostToCap > 0 ? ' is-capped' : ''}">+${expectedIncome}</span>`
                          : ''
                      }
                    </div>

                    <div class="stat-box vp-stat" title="${escapeHtml(t('players.vpTitle'))}">
                      <span class="stat-icon" aria-hidden="true">⭐</span>
                      <span class="stat-val">${player.victoryPoints}</span>
                      <span class="stat-unit">${escapeHtml(t('common.vpShort'))}</span>
                    </div>

                    <div class="stat-box supply-stat" title="${escapeHtml(t('players.supplyTitle'))}">
                      <span class="mini-supply" title="${escapeHtml(t('players.baronsSupply'))}">👤 ${player.baronsInSupply}</span>
                      <span class="mini-supply" title="${escapeHtml(t('players.knightsSupply'))}">⚔️ ${player.knightsInSupply}</span>
                      <span class="mini-supply" title="${escapeHtml(t('players.citiesSupply'))}">🏰 ${player.citiesInSupply}</span>
                    </div>
                  </div>

                  <!-- Electors held -->
                  <div class="player-electors-row">
                    <span class="sub-label">${escapeHtml(t('players.electorsLabel'))}</span>
                    ${
                      controlledElectors.length > 0
                        ? controlledElectors.map((e) => `<span class="elector-badge">${escapeHtml(e)}</span>`).join(' ')
                        : `<span class="none-text">${escapeHtml(t('common.none'))}</span>`
                    }
                  </div>

                  <!-- Action cards acquired this round -->
                  <div class="player-cards-row">
                    <span class="sub-label">${escapeHtml(t('players.cardsThisRoundLabel'))}</span>
                    <span class="card-count-badge blue-badge" title="${escapeHtml(t('players.blueCardsTitle'))}">
                      👶 ${escapeHtml(t('players.blueCount', { count: blueCount }))}
                    </span>
                    <span class="card-count-badge pink-badge" title="${escapeHtml(t('players.pinkCardsTitle'))}">
                      💍 ${escapeHtml(t('players.pinkCount', { count: pinkCount }))}
                    </span>
                    ${offspringHtml}
                  </div>

                  <!-- Cards used this round -->
                  ${
                    player.actionCardsUsedThisRound.length > 0
                      ? `
                    <div class="player-cards-used">
                      <span class="sub-label">${escapeHtml(t('players.usedThisRoundLabel'))}</span>
                      <span class="cards-list">${player.actionCardsUsedThisRound
                        .map((c) => escapeHtml(getCardUIData(c).name))
                        .join(', ')}</span>
                    </div>
                  `
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    // Fallback cleanly if an avatar URL fails to load
    this.container.querySelectorAll<HTMLImageElement>('.player-avatar-img').forEach((img) => {
      img.addEventListener('error', () => {
        img.style.display = 'none';
        img.parentElement?.classList.add('player-avatar-fallback-only');
      });
    });

    // Wire BGS player profile click & hover cards
    this.container.querySelectorAll<HTMLButtonElement>('.player-identity-trigger').forEach((btn) => {
      const seat = Number(btn.dataset.seat);
      if (!Number.isInteger(seat)) return;
      btn.addEventListener('click', () => {
        this.callbacks.onOpenPlayer?.(seat);
      });
      btn.addEventListener('mouseenter', () => {
        this.callbacks.onHoverPlayer?.(seat, btn);
      });
      btn.addEventListener('mouseleave', () => {
        this.callbacks.onLeavePlayer?.();
      });
    });
  }
}
