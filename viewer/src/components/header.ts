import { getPlayerHex, renderPlayerSymbolHtml, type ViewerRenderContext } from '../appearance.js';
import { getPhaseTitle } from '../constants.js';
import { t } from '../i18n.js';
import type { GameData } from '../types.js';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]!);
}

export class HeaderComponent {
  private container: HTMLElement;
  private onOpenChat?: () => void;
  private onUndo?: () => void;
  private onToggleRecap?: () => void;

  constructor(
    container: HTMLElement,
    onOpenChat?: () => void,
    onUndo?: () => void,
    onToggleRecap?: () => void
  ) {
    this.container = container;
    this.onOpenChat = onOpenChat;
    this.onUndo = onUndo;
    this.onToggleRecap = onToggleRecap;
  }

  public render(data: GameData, ctx: ViewerRenderContext): void {
    const phaseInfo = getPhaseTitle(data.phase);
    const rivalPlayer = data.rivalPlayer !== null ? data.players[data.rivalPlayer] : null;
    const rivalHex = rivalPlayer ? getPlayerHex(data, rivalPlayer.id, ctx.bgs) : '#94a3b8';

    // Pending decisions can belong to a different player than the phase's activePlayerIndex.
    const activePlayerIds = data.pendingDecision?.activePlayers ?? [data.activePlayerIndex];
    const currentP = data.players[activePlayerIds[0]];
    const turnHex = currentP ? getPlayerHex(data, currentP.id, ctx.bgs) : '#94a3b8';
    const isCurrentPlayer = !ctx.replayActive && ctx.activeSeat !== undefined && activePlayerIds.includes(ctx.activeSeat);
    const showChat = ctx.platformChat === true && ctx.analysis !== true;
    const chatUnread = ctx.chatUnreadCount ?? 0;
    const chatLabel = t('header.openChatLabel') + (chatUnread > 0
      ? ` — ${t('header.unreadChatMessages', { count: chatUnread })}` : '');
    const showUndo = ctx.undoAvailable === true && !ctx.replayActive && !ctx.analysis && !ctx.recapActive;
    const showRecap = ctx.recapAvailable === true && !ctx.replayActive && !ctx.analysis;
    const recapUnread = ctx.recapUnreadCount ?? 0;
    const undoText =
      typeof ctx.undoSecondsLeft === 'number' && ctx.undoSecondsLeft > 0
        ? t('header.undoTimed', { seconds: ctx.undoSecondsLeft })
        : t('header.undo');

    this.container.innerHTML = `
      <div class="header-container">
        <!-- Left: Game Info & Round Track -->
        <div class="header-left">
          <div class="header-game-title">
            <span class="imperial-eagle" aria-hidden="true">🦅</span>
            <span class="game-title-text">${escapeHtml(t('game.title'))}</span>
          </div>
          <div class="round-tracker">
            <span class="round-label">${escapeHtml(t('header.round'))}</span>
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
            <span class="phase-icon" aria-hidden="true">${phaseInfo.icon}</span>
            <span class="phase-title">${escapeHtml(phaseInfo.title)}</span>
          </div>
          <div class="phase-subtitle">${escapeHtml(phaseInfo.subtitle)}</div>
        </div>

        <!-- Right: Replay Pill, Chat Button, Rival Badge & Turn Status -->
        <div class="header-right">
          ${
            ctx.replayActive
              ? `<span class="header-replay-pill" role="status">⏪ ${escapeHtml(t('header.replayBadge', { current: ctx.replayIndex, end: ctx.replayEnd }))}</span>`
              : ''
          }

          ${
            showRecap
              ? `<button type="button" id="btn-recap" class="btn btn-recap${ctx.recapActive ? ' is-active' : ''}${!ctx.recapActive && recapUnread > 0 ? ' has-unread' : ''}" aria-pressed="${ctx.recapActive ? 'true' : 'false'}" title="${escapeHtml(t('recap.buttonTitle'))}">
                  <span aria-hidden="true">${ctx.recapActive ? '✕' : '▶'}</span>
                  <span>${escapeHtml(ctx.recapActive ? t('recap.close') : t('recap.button'))}</span>
                  ${!ctx.recapActive && recapUnread > 0 ? `<span class="recap-unread-badge">${recapUnread}</span>` : ''}
                </button>`
              : ''
          }

          ${
            showUndo
              ? `<button type="button" id="btn-undo" class="btn btn-undo" aria-label="${escapeHtml(t('header.undoLabel'))}" title="${escapeHtml(t('header.undoLabel'))}" ${ctx.undoPending ? 'disabled' : ''}>
                  <span aria-hidden="true">↩</span>
                  <span>${escapeHtml(undoText)}</span>
                </button>`
              : ''
          }

          ${
            showChat
              ? `<button type="button" id="btn-open-chat" class="btn btn-chat" aria-label="${escapeHtml(chatLabel)}" title="${escapeHtml(chatLabel)}">
                  <span aria-hidden="true">💬</span>
                  <span>${escapeHtml(t('header.chat'))}</span>
                  ${chatUnread > 0 ? `<span class="chat-unread-badge" aria-hidden="true">${chatUnread > 99 ? '99+' : chatUnread}</span>` : ''}
                </button>`
              : ''
          }

          ${
            rivalPlayer
              ? `
            <div class="imperial-badge rival-badge" style="border-color: ${rivalHex};">
              <span class="badge-icon" aria-hidden="true">⚔️</span>
              <div class="badge-text">
                <span class="badge-label">${escapeHtml(t('header.rival'))}</span>
                <span class="badge-value" style="color: ${rivalHex};">
                  ${renderPlayerSymbolHtml(rivalPlayer.id, rivalHex, ctx.colorBlind, ctx.bgs)}
                  ${escapeHtml(rivalPlayer.name)}
                </span>
              </div>
            </div>
          `
              : ''
          }

          <!-- Turn Alert -->
          <div class="turn-indicator ${isCurrentPlayer ? 'is-my-turn' : ''}" style="--turn-color: ${turnHex};">
            <span class="turn-dot" style="background: ${currentP ? turnHex : '#fff'};"></span>
            ${currentP ? renderPlayerSymbolHtml(currentP.id, turnHex, ctx.colorBlind, ctx.bgs) : ''}
            <span class="turn-text">
              ${
                isCurrentPlayer
                  ? escapeHtml(t('header.yourTurn'))
                  : currentP
                  ? escapeHtml(t('header.turnOf', { name: currentP.name }))
                  : escapeHtml(t('header.waiting'))
              }
            </span>
          </div>
        </div>
      </div>
    `;

    if (showRecap && this.onToggleRecap) {
      this.container.querySelector('#btn-recap')?.addEventListener('click', () => {
        this.onToggleRecap?.();
      });
    }

    if (showUndo && this.onUndo) {
      this.container.querySelector('#btn-undo')?.addEventListener('click', () => {
        this.onUndo?.();
      });
    }

    if (showChat && this.onOpenChat) {
      this.container.querySelector('#btn-open-chat')?.addEventListener('click', () => {
        this.onOpenChat?.();
      });
    }
  }
}
