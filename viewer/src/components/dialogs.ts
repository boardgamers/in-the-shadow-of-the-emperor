import { ELECTORATE_SHORT_NAMES, PLAYER_HEX } from '../constants.js';
import type { ElectorateId, GameData, Move, PendingDecision } from '../types.js';

export interface ConfirmationOptions {
  warning?: string;
  tone?: 'warning' | 'info';
  confirmLabel?: string;
}

export class DialogsComponent {
  private overlayContainer: HTMLElement;
  private bannerContainer: HTMLElement;
  private onSendMove: (move: Move) => void;
  private onCancelTargetMode?: () => void;
  private confirmationCleanup?: () => void;

  constructor(
    overlayContainer: HTMLElement,
    bannerContainer: HTMLElement,
    onSendMove: (move: Move) => void
  ) {
    this.overlayContainer = overlayContainer;
    this.bannerContainer = bannerContainer;
    this.onSendMove = onSendMove;
  }

  public setCancelCallback(cb?: () => void): void {
    this.onCancelTargetMode = cb;
  }

  // Show action guidance in the control column when selecting a board target
  public showTargetBanner(promptText: string, canCancel = true): void {
    this.showActionPrompt(promptText, canCancel);
  }

  public showActionPrompt(promptText: string, canCancel = false): void {
    this.bannerContainer.style.display = 'flex';
    this.bannerContainer.innerHTML = `
      <div class="action-prompt-heading">🎯 Action in progress</div>
      <div class="target-banner-content">
        <span class="banner-text">${promptText}</span>
        ${canCancel ? '<button id="btn-cancel-target" class="btn btn-sm btn-danger">Cancel</button>' : ''}
      </div>
    `;

    const cancelBtn = this.bannerContainer.querySelector('#btn-cancel-target');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        this.hideTargetBanner();
        if (this.onCancelTargetMode) this.onCancelTargetMode();
      });
    }
  }

  public hideTargetBanner(): void {
    this.bannerContainer.style.display = 'none';
    this.bannerContainer.innerHTML = '';
  }

  public showConfirmation(title: string, message: string, onConfirm: () => void, options: ConfirmationOptions = {}): void {
    const { warning, tone = 'warning', confirmLabel = 'Confirm' } = options;
    this.confirmationCleanup?.();
    this.overlayContainer.innerHTML = `
      <section class="decision-modal confirmation-modal confirmation-${tone}" role="dialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-message">
        <div class="modal-header confirmation-header">
          <span class="confirmation-icon" aria-hidden="true">${tone === 'info' ? 'i' : '⚠'}</span>
          <h3 id="confirmation-title">${escapeHtml(title)}</h3>
        </div>
        <div class="modal-body confirmation-body">
          <p id="confirmation-message">${escapeHtml(message)}</p>
          ${warning ? `<p class="confirmation-warning"><strong>${escapeHtml(warning)}</strong></p>` : ''}
          <div class="confirmation-actions">
            <button type="button" class="btn btn-outline-primary" data-confirmation-cancel>Cancel</button>
            <button type="button" class="btn btn-warning" data-confirmation-accept>${escapeHtml(confirmLabel)}</button>
          </div>
        </div>
      </section>
    `;
    this.overlayContainer.style.display = 'flex';

    const close = () => {
      this.overlayContainer.style.display = 'none';
      this.overlayContainer.innerHTML = '';
      this.confirmationCleanup = undefined;
    };
    const cancelButton = this.overlayContainer.querySelector<HTMLButtonElement>('[data-confirmation-cancel]');
    const acceptButton = this.overlayContainer.querySelector<HTMLButtonElement>('[data-confirmation-accept]');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    this.confirmationCleanup = () => document.removeEventListener('keydown', onKeyDown);
    cancelButton?.addEventListener('click', close);
    acceptButton?.addEventListener('click', () => {
      close();
      onConfirm();
    });
    this.overlayContainer.addEventListener('click', (event) => {
      if (event.target === this.overlayContainer) close();
    }, { once: true });
    document.addEventListener('keydown', onKeyDown);
    acceptButton?.focus();
  }

  // Render pending decisions as interactive modals
  public renderDecision(data: GameData, activeSeat?: number): void {
    const decision = data.pendingDecision;
    if (!decision) {
      this.overlayContainer.style.display = 'none';
      this.overlayContainer.innerHTML = '';
      return;
    }

    const isMyTurn = activeSeat === undefined || decision.activePlayers.includes(activeSeat);
    const activePlayerNames = decision.activePlayers
      .map((pIdx) => `Player ${pIdx + 1} (${data.players[pIdx]?.color.toUpperCase()})`)
      .join(', ');

    // All decisions (tie_break, secret_vote, marriage_offer) are now rendered in-panel via actions.ts
    // If no explicit modal is needed, hide overlay (board banner handles space clicks)
    this.overlayContainer.style.display = 'none';
    this.overlayContainer.innerHTML = '';
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]!);
}
