import { getPlayerHex, renderPlayerSymbolHtml, type ViewerRenderContext } from '../appearance.js';
import { getColorName } from '../constants.js';
import { getLocale, localizeChronicleMessage, t } from '../i18n.js';
import type { GameData } from '../types.js';

const CARD_NAMES = [
  'Church Influence',
  "Foreign King's Daughter",
  'Gray Eminence',
  'Excommunication',
  'Indulgence',
  'Ordinance',
  'Promotion',
  'Permit',
  'Doctor',
  'Rival',
  'Pope',
  'Move'
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const CARD_PATTERN = new RegExp(
  `\\b(used (?:the )?|took the |the |from )(${CARD_NAMES.map(name => escapeRegex(escapeHtml(name))).join('|')})\\b`,
  'g'
);

export function formatLogMessage(message: string): string {
  const localized = localizeChronicleMessage(message);
  let html = escapeHtml(localized).replace(
    CARD_PATTERN,
    (_match, prefix: string, cardName: string) => `${prefix}<b class="log-action-card"><i>${cardName}</i></b>`
  );

  // Inline visual pictograms for VP, thalers, and Power Points
  html = html
    .replace(
      /\(([+-]\d+)\s+VP\)/gi,
      '<span class="prose-pill pill-vp"><span aria-hidden="true">⭐</span> $1 VP</span>'
    )
    .replace(
      /(?<!>)\b([+-]\d+)\s+VP\b/gi,
      '<span class="prose-pill pill-vp"><span aria-hidden="true">⭐</span> $1 VP</span>'
    )
    .replace(
      /\(\s*([+-])\s*(\d+)\s+thalers?\s*\)/gi,
      (_m, sign: string, amount: string) =>
        `<span class="prose-pill pill-coin"><span aria-hidden="true">💰</span> ${sign === '-' ? '−' : '+'}${amount}</span>`
    )
    .replace(
      /(?<!>)\b([+-])(\d+)\s+thalers?\b/gi,
      (_m, sign: string, amount: string) =>
        `<span class="prose-pill pill-coin"><span aria-hidden="true">💰</span> ${sign === '-' ? '−' : '+'}${amount}</span>`
    )
    .replace(
      /\breceived\s+(\d+)\s+thalers?\b/gi,
      'received <span class="prose-pill pill-coin"><span aria-hidden="true">💰</span> +$1</span>'
    )
    .replace(
      /\bgains\s+(\d+)\s+VP\b/gi,
      'gains <span class="prose-pill pill-vp"><span aria-hidden="true">⭐</span> +$1 VP</span>'
    )
    .replace(
      /\((\d+)\s+PP\)/g,
      '<span class="prose-pill pill-pp"><span aria-hidden="true">⚔️</span> $1 PP</span>'
    );

  return html;
}

export class LogComponent {
  private container: HTMLElement;
  private isCollapsed = false;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  public render(data: GameData, ctx: ViewerRenderContext): void {
    const prevLogEl = this.container.querySelector<HTMLElement>('.log-content');
    const prevScrollTop = prevLogEl?.scrollTop ?? 0;
    const prevScrollHeight = prevLogEl?.scrollHeight ?? 0;
    const logs = data.log || [];
    const reversedLogs = [...logs].reverse();
    const locale = getLocale();

    this.container.innerHTML = `
      <div class="log-panel ${this.isCollapsed ? 'collapsed' : ''}">
        <div class="log-header">
          <div class="log-title">
            <span class="log-icon" aria-hidden="true">📜</span>
            <span>${escapeHtml(t('log.title', { count: logs.length }))}</span>
          </div>
          <button type="button" id="btn-toggle-log" class="btn-icon">
            ${escapeHtml(this.isCollapsed ? t('log.expand') : t('log.collapse'))}
          </button>
        </div>

        <div class="log-content" style="${this.isCollapsed ? 'display: none;' : ''}">
          ${
            reversedLogs.length === 0
              ? `<div class="log-empty">${escapeHtml(t('log.empty'))}</div>`
              : reversedLogs
                  .map((item) => {
                    const p = item.player !== undefined ? data.players[item.player] : null;
                    const message = item.message;
                    const pHex = p ? getPlayerHex(data, p.id, ctx.bgs) : '';
                    const colorDot = p
                      ? `<span class="log-player-dot" style="background: ${pHex};" title="${escapeHtml(`${p.name} (${getColorName(p.color)})`)}"></span>${renderPlayerSymbolHtml(p.id, pHex, ctx.colorBlind, ctx.bgs)}`
                      : '';
                    // Entries logged without a BGS clock (timestamp 0) show no time.
                    const time = item.timestamp
                      ? new Date(item.timestamp).toLocaleTimeString(locale, {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit'
                      })
                      : '';
                    const phaseNumber = item.phase.match(/^phase_(\d+)/)?.[1]
                      ?? (item.phase === 'game_ended' ? '8' : '0');

                    return `
                    <div class="log-entry${item.kind === 'header' ? ' log-entry-header' : ''}">
                      <span class="log-time">${escapeHtml(time)}</span>
                      <span class="log-round-badge">${escapeHtml(t('log.roundPhaseBadge', { round: item.round, phase: phaseNumber }))}</span>
                      ${colorDot}
                      <span class="log-msg">${formatLogMessage(message)}</span>
                    </div>
                  `;
                  })
                  .join('')
          }
        </div>
      </div>
    `;

    const nextLogEl = this.container.querySelector<HTMLElement>('.log-content');
    if (nextLogEl && !this.isCollapsed && prevScrollTop > 0) {
      const heightDelta = nextLogEl.scrollHeight - prevScrollHeight;
      nextLogEl.scrollTop = Math.max(0, prevScrollTop + Math.max(0, heightDelta));
    }

    this.container.querySelector('#btn-toggle-log')?.addEventListener('click', () => {
      this.isCollapsed = !this.isCollapsed;
      this.render(data, ctx);
    });
  }
}
