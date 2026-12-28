import { PHASE_TITLES, PLAYER_HEX } from '../constants.js';
import type { GameData } from '../types.js';

export class HeaderComponent {
  private container: HTMLElement;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  public render(data: GameData, activeSeat?: number): void {
    const phaseInfo = PHASE_TITLES[data.phase] || {
      title: data.phase,
      subtitle: '',
      icon: '🎲'
    };

    const rivalPlayer = data.rivalPlayer !== null ? data.players[data.rivalPlayer] : null;

    // Pending decisions can belong to a different player than the phase's
    // activePlayerIndex (for example, the card owner chooses the election target).
    const activePlayerIds = data.pendingDecision?.activePlayers ?? [data.activePlayerIndex];
    const currentP = data.players[activePlayerIds[0]];
    const isCurrentPlayer = activeSeat !== undefined && activePlayerIds.includes(activeSeat);

    this.container.innerHTML = `
      <div class="header-container">
        <!-- Left: Game Info & Round Track -->
        <div class="header-left">
          <div class="header-game-title">
            <span class="imperial-eagle">🦅</span>
            <span class="game-title-text">In the Shadow of the Emperor</span>
          </div>
          <div class="round-tracker">
            <span class="round-label">Round:</span>
            <div class="round-pills">
              ${[1, 2, 3, 4, 5]
                .map(
                  (r) => `
                <div class="round-pill ${r === data.round ? 'current' : r < data.round ? 'past' : ''}">
                  ${r}
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        </div>

        <!-- Middle: Phase Status -->
        <div class="header-phase-card">
          <div class="phase-badge">
            <span class="phase-icon">${phaseInfo.icon}</span>
            <span class="phase-title">${phaseInfo.title}</span>
          </div>
          <div class="phase-subtitle">${phaseInfo.subtitle}</div>
        </div>

        <!-- Right: Rival Badge & Turn Status -->
        <div class="header-right">
          ${
            rivalPlayer
              ? `
            <div class="imperial-badge rival-badge" style="border-color: ${PLAYER_HEX[rivalPlayer.color]};">
              <span class="badge-icon">⚔️</span>
              <div class="badge-text">
                <span class="badge-label">Rival</span>
                <span class="badge-value" style="color: ${PLAYER_HEX[rivalPlayer.color]};">
                  ${rivalPlayer.name}
                </span>
              </div>
            </div>
          `
              : ''
          }

          <!-- Turn Alert -->
          <div class="turn-indicator ${isCurrentPlayer ? 'is-my-turn' : ''}" style="--turn-color: ${currentP ? PLAYER_HEX[currentP.color] : '#94a3b8'};">
            <span class="turn-dot" style="background: ${currentP ? PLAYER_HEX[currentP.color] : '#fff'};"></span>
            <span class="turn-text">
              ${
                isCurrentPlayer
                  ? 'YOUR TURN!'
                  : currentP
                  ? `Turn: ${currentP.name}`
                  : 'Waiting...'
              }
            </span>
          </div>
        </div>
      </div>
    `;
  }
}
