import { CARD_UI_DATA, ELECTORATE_SHORT_NAMES, PLAYER_BG_TINT, PLAYER_HEX } from '../constants.js';
import { thalerCap } from '../../../engine/src/thalers.js';
import type { ElectorateId, GameData } from '../types.js';

export class PlayersComponent {
  private container: HTMLElement;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  public render(data: GameData, activeSeat?: number): void {
    this.container.innerHTML = `
      <div class="players-panel">
        <h3 class="panel-section-title">Noble Dynasties</h3>
        <div class="players-grid">
          ${data.players
            .map((player) => {
              const isCurrentTurn = data.activePlayerIndex === player.id;
              const isMe = activeSeat === player.id;
              const hex = PLAYER_HEX[player.color];
              const tint = PLAYER_BG_TINT[player.color];

              // Controlled electorates
              const controlledElectors: string[] = [];
              for (const [eId, eState] of Object.entries(data.electorates) as [ElectorateId, GameData['electorates'][ElectorateId]][]) {
                if (eState.elector && eState.elector.player === player.id) {
                  controlledElectors.push(ELECTORATE_SHORT_NAMES[eId] || eId);
                }
              }

              // Count blue and pink cards acquired during the current round.
              const blueCount = player.actionCardsUsedThisRound.filter(
                (c) => CARD_UI_DATA[c]?.color === 'blue'
              ).length;
              const pinkCount = player.actionCardsUsedThisRound.filter(
                (c) => CARD_UI_DATA[c]?.color === 'pink'
              ).length;

              return `
                <div class="player-card ${isCurrentTurn ? 'active-turn' : ''} ${isMe ? 'is-me' : ''}"
                     style="border-left: 5px solid ${hex}; background: ${tint};">
                  <div class="player-card-header">
                    <div class="player-name-wrapper">
                      <span class="player-dot" style="background: ${hex};"></span>
                      <span class="player-title">${player.name}</span>
                      ${isMe ? '<span class="you-tag">YOU</span>' : ''}
                      ${data.emperorPlayer === player.id ? '<span class="emperor-tag">👑 Emperor</span>' : ''}
                      ${data.rivalPlayer === player.id ? '<span class="rival-tag">⚔️ Rival</span>' : ''}
                    </div>
                    ${player.hasPassedActionPhase ? '<span class="passed-tag">PASSED</span>' : ''}
                  </div>

                  <!-- Resources -->
                  <div class="player-stats-row">
                    <div class="stat-box thalers-stat" title="Thalers (0 to ${thalerCap(player)})">
                      <span class="stat-icon">💰</span>
                      <span class="stat-val">$${player.thalers}</span>
                    </div>

                    <div class="stat-box vp-stat" title="Victory Points">
                      <span class="stat-icon">⭐</span>
                      <span class="stat-val">${player.victoryPoints}</span>
                      <span class="stat-unit">VP</span>
                    </div>

                    <div class="stat-box supply-stat" title="Supply: Barons, Knights, Cities remaining">
                      <span class="mini-supply" title="Barons in supply">👤 ${player.baronsInSupply}</span>
                      <span class="mini-supply" title="Knights in supply">⚔️ ${player.knightsInSupply}</span>
                      <span class="mini-supply" title="Cities in supply">🏰 ${player.citiesInSupply}</span>
                    </div>
                  </div>

                  <!-- Electors held -->
                  <div class="player-electors-row">
                    <span class="sub-label">Electors:</span>
                    ${
                      controlledElectors.length > 0
                        ? controlledElectors.map((e) => `<span class="elector-badge">${e}</span>`).join(' ')
                        : '<span class="none-text">None</span>'
                    }
                  </div>

                  <!-- Action cards acquired this round -->
                  <div class="player-cards-row">
                    <span class="sub-label">Cards this round:</span>
                    <span class="card-count-badge blue-badge" title="Blue action cards acquired this round">
                      👶 ${blueCount} Blue
                    </span>
                    <span class="card-count-badge pink-badge" title="Pink action cards acquired this round">
                      💍 ${pinkCount} Pink
                    </span>
                  </div>

                  <!-- Cards used this round -->
                  ${
                    player.actionCardsUsedThisRound.length > 0
                      ? `
                    <div class="player-cards-used">
                      <span class="sub-label">Used this round:</span>
                      <span class="cards-list">${player.actionCardsUsedThisRound
                        .map((c) => CARD_UI_DATA[c]?.name || c)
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
  }
}
