import { t } from '../i18n.js';
import type { GameData, Move } from '../types.js';

export interface ConfirmationOptions {
  warning?: string;
  tone?: 'warning' | 'info';
  confirmLabel?: string;
}

export class DialogsComponent {
  private overlayContainer: HTMLElement;
  private bannerContainer: HTMLElement;
  private onCancelTargetMode?: () => void;
  private confirmationCleanup?: () => void;

  constructor(
    overlayContainer: HTMLElement,
    bannerContainer: HTMLElement,
    _onSendMove: (move: Move) => void
  ) {
    this.overlayContainer = overlayContainer;
    this.bannerContainer = bannerContainer;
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
      <div class="action-prompt-heading">${escapeHtml(t('dialog.actionInProgress'))}</div>
      <div class="target-banner-content">
        <span class="banner-text">${escapeHtml(promptText)}</span>
        ${canCancel ? `<button type="button" id="btn-cancel-target" class="btn btn-sm btn-danger">${escapeHtml(t('common.cancel'))}</button>` : ''}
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

  public closeConfirmation(): void {
    this.confirmationCleanup?.();
    this.confirmationCleanup = undefined;
    this.overlayContainer.style.display = 'none';
    this.overlayContainer.innerHTML = '';
  }

  public showConfirmation(title: string, message: string, onConfirm: () => void, options: ConfirmationOptions = {}): void {
    const { warning, tone = 'warning', confirmLabel = t('common.confirm') } = options;
    this.confirmationCleanup?.();
    this.overlayContainer.innerHTML = `
      <section class="decision-modal confirmation-modal confirmation-${tone}" role="dialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-message">
        <div class="modal-header confirmation-header">
          <span class="confirmation-icon" aria-hidden="true">${tone === 'info' ? 'i' : '⚠'}</span>
          <h3 id="confirmation-title">${escapeHtml(title)}</h3>
        </div>
        <div class="modal-body confirmation-body">
          <p id="confirmation-message">${escapeHtml(message)}</p>
          ${
            warning
              ? warning
                  .split('\n')
                  .filter(Boolean)
                  .map((line) => `<p class="confirmation-warning"><strong>${escapeHtml(line)}</strong></p>`)
                  .join('')
              : ''
          }
          <div class="confirmation-actions">
            <button type="button" class="btn btn-outline-primary" data-confirmation-cancel>${escapeHtml(t('common.cancel'))}</button>
            <button type="button" class="btn btn-warning" data-confirmation-accept>${escapeHtml(confirmLabel)}</button>
          </div>
        </div>
      </section>
    `;
    this.overlayContainer.style.display = 'flex';

    const close = () => {
      this.closeConfirmation();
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

  // Render pending decisions (all active decisions are rendered in-panel via actions.ts)
  public renderDecision(_data: GameData, _activeSeat?: number): void {
    this.closeConfirmation();
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]!);
}
