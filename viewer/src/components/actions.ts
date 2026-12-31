import { churchInfluenceVotes } from '../../../engine/src/phases/emperor-election.js';
import { canOfferMarriage } from '../../../engine/src/marriage.js';
import { thalerCap } from '../../../engine/src/thalers.js';
import {
  getPlayerHex,
  getPlayerTint,
  renderPlayerSymbolHtml,
  type ViewerRenderContext
} from '../appearance.js';
import type { BoardTargetCallback } from '../board.js';
import {
  getCardUIData,
  getElectorateName,
  getElectorateShortName,
  getPhaseTitle,
  getPrivilegeDescription
} from '../constants.js';
import { t } from '../i18n.js';
import type { ActionCardId, Aristocrat, ElectorateId, GameData, Move, PendingDecision } from '../types.js';
import type { ConfirmationOptions } from './dialogs.js';
import { renderCardArt } from './card-art.js';

export interface ActionInteractionCallbacks {
  onSendMove: (move: Move) => void;
  onRequestConfirmation: (title: string, message: string, onConfirm: () => void, options?: ConfirmationOptions) => void;
  onRequestBoardTarget: (
    prompt: string,
    mode: string,
    callback: BoardTargetCallback
  ) => void;
  onShowActionPrompt: (prompt: string) => void;
  onCancelTargetMode: () => void;
  onShowError: (message: string) => void;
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

export class ActionsComponent {
  private container: HTMLElement;
  private callbacks: ActionInteractionCallbacks;
  private trierPrivilegeActive = false;
  private marketExpanded = false;

  constructor(container: HTMLElement, callbacks: ActionInteractionCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
  }

  private playerLabel(data: GameData, seat: number): string {
    return data.players[seat]?.name ?? t('common.playerFallback', { num: seat + 1 });
  }

  public render(data: GameData, ctx: ViewerRenderContext): void {
    const prevGrid = this.container.querySelector<HTMLElement>('.cards-market-grid');
    const marketScrollTop = prevGrid?.scrollTop ?? 0;
    const marketScrollLeft = prevGrid?.scrollLeft ?? 0;
    this.container.classList.toggle('tutorial-readonly', ctx.tutorialReadOnly === true);
    (this.container as HTMLElement & { inert: boolean }).inert = ctx.tutorialReadOnly === true;
    const decision = data.pendingDecision;

    if (ctx.replayActive) {
      const phaseInfo = getPhaseTitle(data.phase);
      this.container.innerHTML = `
        <div class="actions-panel disabled-panel replay-readonly-panel">
          <div class="panel-header">
            <h3>${escapeHtml(t('replay.bannerTitle'))}</h3>
            <span class="panel-subtitle">${escapeHtml(phaseInfo.title)}</span>
          </div>
          <div class="phase-not-active-msg">
            ⏪ ${escapeHtml(t('replay.bannerDesc', { current: ctx.replayIndex, end: ctx.replayEnd }))}
          </div>
        </div>
      `;
      return;
    }

    // Check if there is an in-panel decision (like Phase V tie-break or Phase VI secret ballot)
    if (decision) {
      if (decision.type === 'tie_break') {
        this.renderTieBreakDecision(data, decision, ctx);
        return;
      }
      if (decision.type === 'secret_vote') {
        this.renderSecretVoteDecision(data, decision, ctx);
        return;
      }
      if (decision.type === 'election_card_choice') {
        this.renderElectionCardDecision(data, decision, ctx);
        return;
      }
      if (decision.type === 'emperor_succession_choice') {
        this.renderEmperorSuccessionDecision(data, decision, ctx);
        return;
      }
      if (decision.type === 'dethroned_emperor_choice') {
        this.renderDethronedEmperorDecision(data, decision, ctx);
        return;
      }
      if (decision.type === 'marriage_offer') {
        this.renderMarriageDecision(data, decision, ctx);
        return;
      }
    }

    const isPhase4 = data.phase === 'phase_4_actions';
    const activePlayer = data.players[data.activePlayerIndex];
    const viewingPlayer = ctx.activeSeat !== undefined ? data.players[ctx.activeSeat] : activePlayer;
    const isMyTurn = ctx.activeSeat !== undefined && ctx.activeSeat === data.activePlayerIndex;
    const canAct = isPhase4 && isMyTurn && !activePlayer?.hasPassedActionPhase;
    const refPlayer = canAct ? activePlayer : (viewingPlayer ?? activePlayer);

    // Check privileges available to active player (only shown when player can act)
    const availablePrivileges: { eId: ElectorateId; name: string; description: string }[] = [];
    if (canAct && activePlayer) {
      const privCandidates: ElectorateId[] = ['trier', 'koln', 'rhein', 'brandenburg'];
      for (const eId of privCandidates) {
        const eState = data.electorates[eId];
        const hasPrivilegeResource = eId !== 'rhein' || activePlayer.baronsInSupply > 0;
        if (eState && !eState.isClosed && eState.elector?.player === activePlayer.id && !eState.privilegeUsed && hasPrivilegeResource) {
          availablePrivileges.push({
            eId,
            name: getElectorateShortName(eId),
            description: getPrivilegeDescription(eId) || t('privilege.none')
          });
        }
      }
    }

    // Render action cards catalog (always visible so waiting players & spectators can inspect supply & costs)
    const cardCatalog: ActionCardId[] = [
      'permit',
      'ordinance',
      'doctor',
      'promotion',
      'foreign_kings_daughter',
      'move',
      'pope',
      'church_influence',
      'excommunication',
      'indulgence',
      'knight',
      'rival',
      'gray_eminence'
    ];

    const headerSubtitle = canAct && activePlayer
      ? t('actions.playerThalers', { name: escapeHtml(activePlayer.name), thalers: activePlayer.thalers })
      : !isPhase4
        ? escapeHtml(t('actions.availablePhase4'))
        : escapeHtml(t('actions.waitingActivePlayer'));

    const statusNoticeHtml = !canAct
      ? `<div class="phase-not-active-msg market-status-banner">${
          !isPhase4
            ? t('actions.notPhase4Msg', { phase: escapeHtml(getPhaseTitle(data.phase).title) })
            : viewingPlayer?.hasPassedActionPhase && ctx.activeSeat !== undefined
              ? escapeHtml(t('actions.alreadyPassed'))
              : escapeHtml(t('actions.waitingForPlayer', { name: this.playerLabel(data, data.activePlayerIndex) }))
        }</div>`
      : '';

    this.container.innerHTML = `
      <div class="actions-panel ${canAct ? '' : 'is-browsing'}">
        <div class="panel-header">
          <div>
            <h3>${escapeHtml(t('actions.marketTitle'))}</h3>
            <span class="panel-subtitle">${headerSubtitle}</span>
          </div>
          ${
            canAct
              ? `<button type="button" id="btn-pass-turn" class="btn btn-warning">
                  ${escapeHtml(t('actions.passButton'))}
                </button>`
              : ''
          }
        </div>

        ${statusNoticeHtml}

        <!-- Privilege Actions -->
        ${
          availablePrivileges.length > 0
            ? `
          <div class="privileges-box">
            <span class="privileges-title">${escapeHtml(t('actions.privilegesTitle'))}</span>
            <div class="privilege-buttons-list">
              ${availablePrivileges
                .map(
                  (p) => `
                <button type="button" class="btn btn-privilege btn-use-privilege" data-electorate="${p.eId}" title="${escapeHtml(p.description)}">
                  ⚡ ${escapeHtml(p.name)}: ${escapeHtml(p.description)}
                </button>
              `
                )
                .join('')}
            </div>
            <div id="trier-card-picker" class="trier-card-picker" hidden></div>
          </div>
        `
            : ''
        }

        <!-- Cards Market -->
        <div class="cards-market ${this.marketExpanded ? 'is-expanded' : ''}">
        <div class="cards-market-grid" tabindex="0" role="region" aria-label="${escapeHtml(t('actions.marketTitle'))}">
          ${cardCatalog
            .map((cardId) => {
              const card = getCardUIData(cardId);
              const knightsOnBoard = cardId === 'knight' && refPlayer ? this.countKnightsOnBoard(data, refPlayer.id) : 0;
              const promotableKnights = cardId === 'promotion' && refPlayer ? this.countKnightsOnAristocratSpaces(data, refPlayer.id) : 0;
              const brandenburg = data.electorates.brandenburg;
              const remaining = cardId === 'gray_eminence'
                ? (brandenburg?.isClosed || brandenburg?.privilegeUsed ? 0 : Math.min(1, data.cardSupply.gray_eminence ?? 1))
                : (data.cardSupply[cardId] ?? 0);
              const stockDescription = cardId === 'knight' && refPlayer
                ? t('actions.knightStock', { supply: refPlayer.knightsInSupply, board: knightsOnBoard })
                : t('actions.stockLabel', { remaining });
              const isAvailable = cardId === 'knight' && refPlayer
                ? refPlayer.knightsInSupply > 0 || knightsOnBoard > 0
                : remaining > 0;
              const canAfford = refPlayer ? refPlayer.thalers >= card.cost : false;
              const isRivalDisabled = cardId === 'rival' && refPlayer ? (data.emperorPlayer === refPlayer.id || data.rivalPlayer !== null) : false;
              const isGrayEminenceDisabled = cardId === 'gray_eminence'
                ? (!brandenburg || brandenburg.isClosed || brandenburg.privilegeUsed || !refPlayer || brandenburg.elector?.player !== refPlayer.id)
                : false;
              const isResourceUnavailable = refPlayer
                ? (cardId === 'ordinance' && refPlayer.citiesInSupply <= 0)
                  || (cardId === 'promotion' && (refPlayer.baronsInSupply <= 0 || promotableKnights === 0))
                : false;

              const isPermit = cardId === 'permit';
              const canAffordCouplePermit = isPermit && refPlayer ? refPlayer.thalers >= 5 : false;
              const cardDimmed = canAct
                ? (!isAvailable || !canAfford || isRivalDisabled || isGrayEminenceDisabled || isResourceUnavailable)
                : (cardId !== 'knight' && remaining === 0);

              return `
                <div class="action-card-item card-${card.color} ${cardDimmed ? 'card-disabled' : ''}" title="${escapeHtml(card.tooltip)}" aria-description="${escapeHtml(stockDescription)}">
                  <div class="card-item-header">
                    <span class="card-color-tag tag-${card.color}">${escapeHtml(card.colorLabel)}</span>
                    ${cardId !== 'knight' ? `<span class="card-supply-count ${remaining === 0 ? 'is-empty' : ''}" role="img" title="${escapeHtml(stockDescription)}" aria-label="${escapeHtml(stockDescription)}">${remaining}</span>` : ''}
                  </div>
                  ${renderCardArt(cardId)}
                  <h4 class="card-item-title">${escapeHtml(card.name)}</h4>
                  <p class="card-item-desc">${escapeHtml(card.description)}</p>
                  <div class="card-item-footer">
                    ${
                      isPermit
                        ? `
                      <div class="permit-btn-group">
                        <button type="button" class="btn btn-sm btn-primary btn-buy-card" data-card="permit" data-permit-side="baron" ${!canAct || !isAvailable || !canAfford ? 'disabled' : ''}>
                          ${escapeHtml(t('common.baron'))} <span class="btn-card-price">($3)</span>
                        </button>
                        <button type="button" class="btn btn-sm btn-outline-primary btn-buy-card" data-card="permit" data-permit-side="couple" ${!canAct || !isAvailable || !canAffordCouplePermit ? 'disabled' : ''}>
                          ${escapeHtml(t('common.couple'))} <span class="btn-card-price">($5)</span>
                        </button>
                      </div>
                    `
                        : cardId === 'knight'
                        ? `
                      <div class="knight-btn-group" role="group" aria-label="${escapeHtml(stockDescription)}" title="${escapeHtml(stockDescription)}">
                        <button type="button" class="btn btn-sm btn-knight-action btn-buy-card" data-knight-action="add" aria-description="${escapeHtml(stockDescription)}" ${!canAct || !canAfford || !refPlayer || refPlayer.knightsInSupply <= 0 ? 'disabled' : ''}>
                          ${escapeHtml(t('common.add'))} <span class="card-action-count" role="img" title="${escapeHtml(stockDescription)}" aria-label="${escapeHtml(stockDescription)}">${refPlayer?.knightsInSupply ?? 0}</span>
                          <span class="btn-card-price">($1)</span>
                        </button>
                        <button type="button" class="btn btn-sm btn-knight-action btn-buy-card" data-knight-action="move" aria-description="${escapeHtml(stockDescription)}" ${!canAct || !canAfford || knightsOnBoard <= 0 ? 'disabled' : ''}>
                          ${escapeHtml(t('common.move'))} <span class="card-action-count" role="img" title="${escapeHtml(stockDescription)}" aria-label="${escapeHtml(stockDescription)}">${knightsOnBoard}</span>
                          <span class="btn-card-price">($1)</span>
                        </button>
                      </div>
                    `
                        : `
                      <button type="button" class="btn btn-sm btn-primary btn-buy-card" data-card="${cardId}" ${!canAct || !isAvailable || !canAfford || isRivalDisabled || isGrayEminenceDisabled || isResourceUnavailable ? 'disabled' : ''}>
                        ${escapeHtml(t(card.cost === 0 ? 'common.take' : 'common.buy'))} <span class="btn-card-price">($${card.cost})</span>
                      </button>
                    `
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
        <div class="cards-market-footer">
          <span class="cards-market-hint"><span aria-hidden="true">↕</span> ${escapeHtml(t('actions.marketScrollHint', { count: cardCatalog.length }))}</span>
          <button type="button" class="btn btn-sm btn-outline-primary cards-market-toggle" aria-expanded="${this.marketExpanded}">
            ${escapeHtml(t(this.marketExpanded ? 'actions.marketCollapse' : 'actions.marketShowAll', { count: cardCatalog.length }))}
          </button>
        </div>
        </div>
      </div>
    `;

    const market = this.container.querySelector<HTMLElement>('.cards-market')!;
    const grid = market.querySelector<HTMLElement>('.cards-market-grid')!;
    grid.scrollTop = marketScrollTop;
    grid.scrollLeft = marketScrollLeft;
    const toggle = market.querySelector<HTMLButtonElement>('.cards-market-toggle')!;
    toggle.addEventListener('click', () => {
      this.marketExpanded = !this.marketExpanded;
      market.classList.toggle('is-expanded', this.marketExpanded);
      toggle.setAttribute('aria-expanded', String(this.marketExpanded));
      toggle.textContent = t(this.marketExpanded ? 'actions.marketCollapse' : 'actions.marketShowAll', { count: cardCatalog.length });
      // Collapsing a long market should not leave the keyboard focus off screen.
      if (!this.marketExpanded) grid.focus({ preventScroll: false });
    });
    if (canAct && activePlayer) {
      this.attachEventListeners(data, activePlayer);
    }
  }

  private attachEventListeners(data: GameData, activePlayer: GameData['players'][number]): void {
    // Pass Button
    const passBtn = this.container.querySelector('#btn-pass-turn');
    if (passBtn) {
      passBtn.addEventListener('click', () => {
        const warnings: string[] = [];
        const electionCards: ActionCardId[] = ['pope', 'excommunication', 'church_influence'];
        const heldElectionCards = electionCards.filter((id) =>
          activePlayer.actionCardsUsedThisRound.includes(id)
        );
        if (
          heldElectionCards.length > 0 &&
          activePlayer.id !== data.emperorPlayer &&
          data.rivalPlayer === undefined &&
          data.cardSupply.rival > 0
        ) {
          const cards = heldElectionCards.map((id) => getCardUIData(id).name).join(', ');
          warnings.push(t('actions.passElectionCardsNoRival', { cards }));
        }
        const thalers = activePlayer.thalers;
        if (thalers > 0) {
          warnings.push(
            t(thalers === 1 ? 'actions.passUnspentSingle' : 'actions.passUnspentPlural', { count: thalers })
          );
        }
        this.callbacks.onRequestConfirmation(
          t('actions.passConfirmTitle'),
          t('actions.passConfirmMsg'),
          () => {
            this.callbacks.onSendMove({ type: 'pass_action_phase' });
          },
          { warning: warnings.length > 0 ? warnings.join('\n') : undefined }
        );
      });
    }

    // Privilege Buttons
    this.container.querySelectorAll<HTMLButtonElement>('.btn-use-privilege').forEach((btn) => {
      btn.addEventListener('click', () => {
        const electorateId = btn.getAttribute('data-electorate') as ElectorateId;
        this.handlePrivilegeClick(data, electorateId, activePlayer);
      });
    });

    // Buy Card Buttons
    this.container.querySelectorAll<HTMLButtonElement>('.btn-buy-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.knightAction) {
          if (btn.dataset.knightAction === 'add') this.startKnightPlacement();
          else this.startKnightMove();
          return;
        }
        const cardId = btn.getAttribute('data-card') as ActionCardId;
        const permitSide = btn.getAttribute('data-permit-side') as 'baron' | 'couple' | null;
        this.handleBuyCard(data, cardId, activePlayer, permitSide);
      });
    });
  }

  public triggerPrivilege(data: GameData, electorateId: ElectorateId): void {
    const activePlayer = data.players[data.activePlayerIndex];
    if (!activePlayer) return;
    this.handlePrivilegeClick(data, electorateId, activePlayer);
  }

  private handlePrivilegeClick(data: GameData, electorateId: ElectorateId, activePlayer: GameData['players'][number]): void {
    if (electorateId === 'brandenburg') {
      this.callbacks.onSendMove({
        type: 'use_privilege',
        electorate: electorateId
      });
      return;
    }

    if (electorateId === 'koln') {
      this.callbacks.onRequestBoardTarget(t('actions.prompt.koln'), 'doctor', (targetData) => {
        this.callbacks.onSendMove({
          type: 'use_privilege',
          electorate: electorateId,
          targetData
        });
      });
      return;
    }

    if (electorateId === 'rhein') {
      if (activePlayer.baronsInSupply <= 0) {
        this.callbacks.onShowError(t('actions.err.noBaronsSupply'));
        return;
      }
      this.callbacks.onRequestBoardTarget(t('actions.prompt.rhein'), 'empty_aristocrat', (targetData) => {
        this.callbacks.onSendMove({
          type: 'use_privilege',
          electorate: electorateId,
          targetData
        });
      });
      return;
    }

    if (electorateId === 'trier') {
      const trierReplayableCards: ActionCardId[] = [
        'doctor', 'move', 'permit', 'ordinance', 'promotion', 'foreign_kings_daughter', 'indulgence'
      ];
      const exhaustedCards = trierReplayableCards.filter(cardId => (data.cardSupply[cardId] ?? 0) <= 0);
      const picker = this.container.querySelector<HTMLElement>('#trier-card-picker');
      if (!picker) return;
      picker.hidden = false;
      if (exhaustedCards.length === 0) {
        this.callbacks.onShowActionPrompt(t('actions.prompt.trierEmpty'));
        picker.innerHTML = `<p class="trier-empty-message">${escapeHtml(t('actions.trierEmptyBox'))}</p>`;
        return;
      }
      this.callbacks.onShowActionPrompt(t('actions.prompt.trierPick'));
      picker.innerHTML = `
        <span class="trier-picker-title">${escapeHtml(t('actions.trierPickerTitle'))}</span>
        <div class="trier-picker-options">
          ${exhaustedCards.flatMap(cardId => {
            const card = getCardUIData(cardId);
            const permitChoices = cardId === 'permit'
              ? [
                  { side: 'baron', label: t('common.baron'), cost: 3 },
                  { side: 'couple', label: t('common.couple'), cost: 5 }
                ]
              : [{ side: '', label: '', cost: card.cost }];
            return permitChoices.map(choice => `<button type="button" class="btn btn-sm btn-outline-primary btn-trier-card" data-card="${cardId}" data-permit-side="${choice.side}">
              ${escapeHtml(card.name)}${choice.label ? ` (${escapeHtml(choice.label)})` : ''} ($${choice.cost})
            </button>`);
          }).join('')}
        </div>`;
      picker.querySelectorAll<HTMLButtonElement>('.btn-trier-card').forEach(button => {
        button.addEventListener('click', () => {
          const cardId = button.dataset.card as ActionCardId;
          const permitSide = (button.dataset.permitSide || null) as 'baron' | 'couple' | null;
          this.trierPrivilegeActive = true;
          this.handleBuyCard(data, cardId, activePlayer, permitSide);
        });
      });
    }
  }

  private sendCardMove(cardId: ActionCardId, targetData?: Record<string, unknown>): void {
    if (this.trierPrivilegeActive) {
      this.trierPrivilegeActive = false;
      this.callbacks.onSendMove({
        type: 'use_privilege',
        electorate: 'trier',
        targetData: { ...targetData, cardId }
      });
      return;
    }
    this.callbacks.onSendMove({ type: 'buy_action_card', cardId, targetData });
  }

  private handleBuyCard(
    data: GameData,
    cardId: ActionCardId,
    activePlayer: GameData['players'][number],
    permitSide: 'baron' | 'couple' | null
  ): void {
    if (cardId === 'gray_eminence') {
      this.callbacks.onSendMove({ type: 'use_privilege', electorate: 'brandenburg' });
      return;
    }

    if (cardId === 'rival') {
      this.callbacks.onRequestConfirmation(
        t('actions.confirm.rival.title'),
        t('actions.confirm.rival.msg'),
        () => this.sendCardMove(cardId),
        { confirmLabel: t('common.take') }
      );
      return;
    }

    const electionNote = data.rivalPlayer !== null ? '' : t('actions.confirm.electionNote');
    const confirmationCards: Partial<Record<ActionCardId, { title: string; message: string }>> = {
      pope: {
        title: t('actions.confirm.pope.title'),
        message: t('actions.confirm.pope.msg', { note: electionNote })
      },
      church_influence: {
        title: t('actions.confirm.churchInfluence.title'),
        message: t('actions.confirm.churchInfluence.msg', { note: electionNote })
      },
      excommunication: {
        title: t('actions.confirm.excommunication.title'),
        message: t('actions.confirm.excommunication.msg', { note: electionNote })
      },
      indulgence: {
        title: t('actions.confirm.indulgence.title'),
        message: t('actions.confirm.indulgence.msg')
      }
    };
    const confirmation = confirmationCards[cardId];
    if (confirmation) {
      this.callbacks.onRequestConfirmation(
        confirmation.title,
        confirmation.message,
        () => this.sendCardMove(cardId),
        { tone: 'info', confirmLabel: t('common.buy') }
      );
      return;
    }

    if (cardId === 'permit') {
      const side = permitSide || 'baron';
      const sideLabel = side === 'couple' ? t('common.couple') : t('common.baron');
      this.callbacks.onRequestBoardTarget(
        t('actions.prompt.permit', { side: sideLabel }),
        'empty_aristocrat',
        (targetData) => {
          this.sendCardMove('permit', { ...targetData, side });
        }
      );
      return;
    }

    if (cardId === 'ordinance') {
      if (activePlayer.citiesInSupply <= 0) {
        this.callbacks.onShowError(t('actions.err.noCitiesSupply'));
        return;
      }
      this.callbacks.onRequestBoardTarget(t('actions.prompt.ordinance'), 'empty_city', (targetData) => {
        this.sendCardMove('ordinance', targetData);
      });
      return;
    }

    if (cardId === 'doctor') {
      this.callbacks.onRequestBoardTarget(t('actions.prompt.doctor'), 'doctor', (targetData) => {
        this.sendCardMove('doctor', targetData);
      });
      return;
    }

    if (cardId === 'promotion') {
      if (activePlayer.baronsInSupply <= 0) {
        this.callbacks.onShowError(t('actions.err.noBaronsPromote'));
        return;
      }
      this.callbacks.onRequestBoardTarget(t('actions.prompt.promotion'), 'own_knight_aristocrat', (targetData) => {
        this.sendCardMove('promotion', targetData);
      });
      return;
    }

    if (cardId === 'foreign_kings_daughter') {
      this.callbacks.onRequestBoardTarget(t('actions.prompt.foreignPrincess'), 'own_baron', (targetData) => {
        this.sendCardMove('foreign_kings_daughter', targetData);
      });
      return;
    }

    if (cardId === 'move') {
      this.callbacks.onRequestBoardTarget(t('actions.prompt.move1'), 'own_noble', (fromData) => {
        this.callbacks.onRequestBoardTarget(
          t('actions.prompt.move2'),
          `empty_aristocrat_except_${fromData.electorate}`,
          (toData) => {
            this.sendCardMove('move', {
              fromElectorate: fromData.electorate,
              fromSpaceIndex: fromData.spaceIndex,
              toElectorate: toData.electorate,
              toSpaceIndex: toData.spaceIndex
            });
          }
        );
      });
      return;
    }

    if (cardId === 'knight') {
      this.startKnightPlacement();
      return;
    }
  }

  private startKnightPlacement(): void {
    this.callbacks.onRequestBoardTarget(t('actions.prompt.recruitKnight'), 'empty_knight_target', (targetData) => {
      this.callbacks.onSendMove({
        type: 'place_or_move_knight',
        to: {
          electorate: targetData.electorate as ElectorateId,
          spaceType: targetData.spaceType as 'aristocrat' | 'castle',
          spaceIndex: targetData.spaceIndex as number
        }
      });
    });
  }

  private startKnightMove(): void {
    this.callbacks.onRequestBoardTarget(t('actions.prompt.moveKnight1'), 'own_knight', (fromData) => {
      this.callbacks.onRequestBoardTarget(t('actions.prompt.moveKnight2'), 'empty_knight_target', (toData) => {
        this.callbacks.onSendMove({
          type: 'place_or_move_knight',
          from: {
            electorate: fromData.electorate as ElectorateId,
            spaceType: fromData.spaceType as 'aristocrat' | 'castle',
            spaceIndex: fromData.spaceIndex as number
          },
          to: {
            electorate: toData.electorate as ElectorateId,
            spaceType: toData.spaceType as 'aristocrat' | 'castle',
            spaceIndex: toData.spaceIndex as number
          }
        });
      });
    });
  }

  private countKnightsOnAristocratSpaces(data: GameData, player: number): number {
    return Object.values(data.electorates).reduce((count, electorate) =>
      count + electorate.aristocratSpaces.filter(piece => piece && !('side' in piece) && piece.player === player).length,
    0);
  }

  private countKnightsOnBoard(data: GameData, player: number): number {
    return Object.values(data.electorates).reduce((count, electorate) => {
      const aristocratKnights = electorate.aristocratSpaces.filter(piece => piece && !('side' in piece) && piece.player === player).length;
      const castleKnights = electorate.castleSpaces.filter(piece => piece?.player === player).length;
      return count + aristocratKnights + castleKnights;
    }, 0);
  }

  private renderTieBreakDecision(data: GameData, decision: PendingDecision, ctx: ViewerRenderContext): void {
    const tiedPlayers = (decision.data?.tiedPlayers as number[]) || [];
    const electorateId = decision.data?.electorate as ElectorateId;
    const tiedScore = Number(decision.data?.tiedScore ?? 0);
    const electorateName = getElectorateShortName(electorateId);
    const choosingNoble = decision.data?.stage === 'choose_noble';
    const chosenPlayer = Number(decision.data?.chosenPlayer);
    const canChoose = ctx.activeSeat === undefined || (choosingNoble
      ? ctx.activeSeat === chosenPlayer
      : ctx.activeSeat === data.emperorPlayer);
    const eligibleNobles = (decision.data?.eligibleNobles as { spaceIndex: number; side: string; age: number }[]) || [];

    const promptMain = t(
      tiedScore === 1 ? 'decision.tieBreak.promptSingle' : 'decision.tieBreak.promptPlural',
      { score: tiedScore, electorate: escapeHtml(electorateName) }
    );

    this.container.innerHTML = `
      <div class="actions-panel decision-panel tiebreak-panel">
        <div class="panel-header">
          <div>
            <h3>${escapeHtml(t('decision.tieBreak.title'))}</h3>
            <span class="panel-subtitle">${t('decision.tieBreak.subtitle', { electorate: escapeHtml(electorateName) })}</span>
          </div>
        </div>

        <div class="decision-content">
          <p class="decision-prompt">
            ${promptMain}
            ${choosingNoble
              ? escapeHtml(t('decision.tieBreak.chooseNoble', { name: this.playerLabel(data, chosenPlayer) }))
              : escapeHtml(t('decision.tieBreak.emperorDecides'))}
          </p>

          ${
            canChoose
              ? `
            <div class="tiebreak-player-choices">
              ${choosingNoble
                ? eligibleNobles.map((noble) => {
                    const hex = getPlayerHex(data, chosenPlayer, ctx.bgs);
                    const tint = getPlayerTint(data, chosenPlayer, ctx.bgs);
                    const kind = noble.side === 'couple' ? t('common.couple') : t('common.baron');
                    return `
                    <button type="button" class="btn btn-tiebreak-choice btn-choose-tiebreak-noble" data-space-index="${noble.spaceIndex}"
                            style="border-inline-start: 6px solid ${hex}; background: ${tint};">
                      <div class="tiebreak-choice-left">
                        <span class="player-dot" style="background: ${hex};"></span>
                        ${renderPlayerSymbolHtml(chosenPlayer, hex, ctx.colorBlind, ctx.bgs)}
                        <div class="tiebreak-choice-name">
                          <span class="choice-title">${escapeHtml(t('decision.tieBreak.nobleLabel', { kind, age: noble.age }))}</span>
                          <span class="choice-sub">${escapeHtml(noble.spaceIndex === -1 ? t('decision.tieBreak.grayEminenceSpace') : t('decision.tieBreak.aristocratSpace', { num: noble.spaceIndex + 1 }))}</span>
                        </div>
                      </div>
                      <span class="choice-action">${escapeHtml(t('decision.tieBreak.chooseElector'))}</span>
                    </button>`;
                  }).join('')
                : tiedPlayers
                .map((pIdx) => {
                  const p = data.players[pIdx];
                  const hex = getPlayerHex(data, pIdx, ctx.bgs);
                  const tint = getPlayerTint(data, pIdx, ctx.bgs);
                  return `
                    <button type="button" class="btn btn-tiebreak-choice btn-choose-tiebreak" data-player="${pIdx}"
                            style="border-inline-start: 6px solid ${hex}; background: ${tint};">
                      <div class="tiebreak-choice-left">
                        <span class="player-dot" style="background: ${hex};"></span>
                        ${renderPlayerSymbolHtml(pIdx, hex, ctx.colorBlind, ctx.bgs)}
                        <div class="tiebreak-choice-name">
                          <span class="choice-title">${escapeHtml(p.name)}</span>
                          <span class="choice-sub">${escapeHtml(t('decision.tieBreak.playerSub', { vp: p.victoryPoints, thalers: p.thalers, barons: p.baronsInSupply }))}</span>
                        </div>
                      </div>
                      <span class="choice-action">${escapeHtml(t('decision.tieBreak.appointElector'))}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>
          `
              : `
            <div class="waiting-box">
              ${choosingNoble
                ? escapeHtml(t('decision.tieBreak.waitingNoble', { name: this.playerLabel(data, chosenPlayer) }))
                : escapeHtml(t('decision.tieBreak.waitingEmperor', { name: this.playerLabel(data, data.emperorPlayer) }))}
            </div>
          `
          }
        </div>
      </div>
    `;

    if (canChoose && !choosingNoble) {
      this.container.querySelectorAll('.btn-choose-tiebreak').forEach((btn) => {
        btn.addEventListener('click', () => {
          const chosen = parseInt(btn.getAttribute('data-player')!, 10);
          this.callbacks.onSendMove({
            type: 'tie_break_elector',
            electorate: electorateId,
            chosenPlayer: chosen
          });
        });
      });
    }
    if (canChoose && choosingNoble) {
      this.container.querySelectorAll('.btn-choose-tiebreak-noble').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onSendMove({
            type: 'tie_break_select_noble',
            electorate: electorateId,
            spaceIndex: parseInt(btn.getAttribute('data-space-index')!, 10)
          });
        });
      });
    }
  }

  private renderSecretVoteDecision(data: GameData, decision: PendingDecision, ctx: ViewerRenderContext): void {
    const voter = ctx.activeSeat !== undefined ? ctx.activeSeat : decision.activePlayers[0];
    const voterPlayer = data.players[voter];
    const isMyTurn = ctx.activeSeat === undefined || decision.activePlayers.includes(ctx.activeSeat);
    const myVoteSubmitted = ctx.activeSeat !== undefined && voterPlayer?.vote !== null;

    const emp = data.players[data.emperorPlayer];
    const rival = data.players[data.rivalPlayer!];
    const empHex = getPlayerHex(data, emp.id, ctx.bgs);
    const rivalHex = getPlayerHex(data, rival.id, ctx.bgs);
    const voterHex = voterPlayer ? getPlayerHex(data, voterPlayer.id, ctx.bgs) : '#94a3b8';
    const voterTint = voterPlayer ? getPlayerTint(data, voterPlayer.id, ctx.bgs) : 'rgba(255,255,255,0.1)';

    const voteWeights = data.players.map(() => 0);
    for (const electorate of Object.values(data.electorates)) {
      if (electorate.isClosed) continue;
      if (electorate.id === data.excommunicatedElectorate) continue;
      if (electorate.elector) {
        const owner = electorate.elector.player;
        let votes = 1 + (electorate.id === 'bohemia' ? 1 : 0);
        if (electorate.id === data.churchInfluenceElectorate) {
          votes += 1;
          votes += electorate.aristocratSpaces.filter(piece => piece?.player === owner).length;
          votes += electorate.castleSpaces.filter(knight => knight?.player === owner).length;
        }
        voteWeights[owner] += votes;
      }
    }
    for (const player of data.players) {
      if (player.actionCardsInPlay.includes('pope') || player.actionCardsUsedThisRound.includes('pope')) {
        voteWeights[player.id]++;
      }
    }
    const emperorVotes = voteWeights[data.emperorPlayer];
    const rivalVotes = voteWeights[data.rivalPlayer!];
    const otherVoters = data.players.filter(player => player.id !== data.emperorPlayer && player.id !== data.rivalPlayer);

    this.container.innerHTML = `
      <div class="actions-panel decision-panel election-panel">
        <div class="panel-header">
          <div>
            <h3>${escapeHtml(t('decision.vote.title'))}</h3>
            <span class="panel-subtitle">${escapeHtml(t('decision.vote.subtitle'))}</span>
          </div>
        </div>

        <div class="decision-content">
          <p class="decision-prompt">
            ${t('decision.vote.prompt')}
            ${data.excommunicatedElectorate ? `<br/><br/>${t('decision.vote.excommunicated', { electorate: escapeHtml(getElectorateName(data.excommunicatedElectorate)) })}` : ''}
            ${data.churchInfluenceElectorate ? `<br/><br/>${t('decision.vote.churchInfluence', { electorate: escapeHtml(getElectorateName(data.churchInfluenceElectorate)) })}` : ''}
          </p>

          <!-- Candidate matchup cards -->
          <div class="candidates-comparison-panel">
            <div class="candidate-box-panel emp-side" style="border-top: 4px solid ${empHex};">
              <div class="candidate-role">${escapeHtml(t('decision.vote.reigningEmperor'))}</div>
              <div class="candidate-title" style="color: ${empHex};">
                ${renderPlayerSymbolHtml(emp.id, empHex, ctx.colorBlind, ctx.bgs)}
                ${escapeHtml(emp.name)}
              </div>
              <div class="candidate-sub">${escapeHtml(t(emperorVotes === 1 ? 'decision.vote.votesToCastSingle' : 'decision.vote.votesToCastPlural', { count: emperorVotes }))}</div>
              <div class="candidate-vp">${escapeHtml(t(emp.victoryPoints === 1 ? 'decision.vote.vpSingle' : 'decision.vote.vpPlural', { count: emp.victoryPoints }))}</div>
            </div>

            <div class="vs-divider-panel">${escapeHtml(t('decision.vote.vs'))}</div>

            <div class="candidate-box-panel rival-side" style="border-top: 4px solid ${rivalHex};">
              <div class="candidate-role">${escapeHtml(t('decision.vote.imperialRival'))}</div>
              <div class="candidate-title" style="color: ${rivalHex};">
                ${renderPlayerSymbolHtml(rival.id, rivalHex, ctx.colorBlind, ctx.bgs)}
                ${escapeHtml(rival.name)}
              </div>
              <div class="candidate-sub">${escapeHtml(t(rivalVotes === 1 ? 'decision.vote.votesToCastSingle' : 'decision.vote.votesToCastPlural', { count: rivalVotes }))}</div>
              <div class="candidate-vp">${escapeHtml(t(rival.victoryPoints === 1 ? 'decision.vote.vpSingle' : 'decision.vote.vpPlural', { count: rival.victoryPoints }))}</div>
            </div>
          </div>

          ${otherVoters.length > 0 ? `
            <div class="voting-power-panel">
              <span class="sub-label">${escapeHtml(t('decision.vote.otherVoters'))}</span>
              <div class="voting-power-list">
                ${otherVoters.map(player => {
                  const pHex = getPlayerHex(data, player.id, ctx.bgs);
                  const count = voteWeights[player.id];
                  return `
                  <div class="voting-power-item" style="border-inline-start-color: ${pHex};">
                    <span>${renderPlayerSymbolHtml(player.id, pHex, ctx.colorBlind, ctx.bgs)} ${escapeHtml(player.name)}</span>
                    <strong>${escapeHtml(t(count === 1 ? 'decision.vote.voteCountSingle' : 'decision.vote.voteCountPlural', { count }))}</strong>
                  </div>
                `;
                }).join('')}
              </div>
            </div>
          ` : ''}

          <!-- Active voter banner -->
          <div class="voter-badge-banner" style="border-inline-start: 4px solid ${voterHex}; background: ${voterTint};">
            <span class="player-dot" style="background: ${voterHex};"></span>
            ${voterPlayer ? renderPlayerSymbolHtml(voterPlayer.id, voterHex, ctx.colorBlind, ctx.bgs) : ''}
            <span>${t('decision.vote.castingAs', { name: escapeHtml(this.playerLabel(data, voter)) })}</span>
          </div>

          <!-- Vote buttons -->
          ${
            isMyTurn && !myVoteSubmitted
              ? `
            <div class="vote-action-buttons-panel">
              <button type="button" class="btn btn-vote-choice btn-vote-emp btn-cast-vote" data-vote="emperor" style="border-inline-start: 6px solid ${empHex};">
                <span class="vote-choice-icon" aria-hidden="true">👑</span>
                <div class="vote-choice-text">
                  <span class="vote-choice-title">${escapeHtml(t('decision.vote.voteEmperor'))}</span>
                  <span class="vote-choice-sub">${escapeHtml(t('decision.vote.support', { name: emp.name }))}</span>
                </div>
              </button>

              <button type="button" class="btn btn-vote-choice btn-vote-rival btn-cast-vote" data-vote="rival" style="border-inline-start: 6px solid ${rivalHex};">
                <span class="vote-choice-icon" aria-hidden="true">⚔️</span>
                <div class="vote-choice-text">
                  <span class="vote-choice-title">${escapeHtml(t('decision.vote.voteRival'))}</span>
                  <span class="vote-choice-sub">${escapeHtml(t('decision.vote.support', { name: rival.name }))}</span>
                </div>
              </button>
            </div>
          `
              : `
            <div class="waiting-box">
              ${myVoteSubmitted
                ? escapeHtml(t('decision.vote.castDone'))
                : escapeHtml(t('decision.vote.waiting', { name: this.playerLabel(data, voter) }))}
            </div>
          `
          }
        </div>
      </div>
    `;

    if (isMyTurn && !myVoteSubmitted) {
      this.container.querySelectorAll('.btn-cast-vote').forEach((btn) => {
        btn.addEventListener('click', () => {
          const vote = btn.getAttribute('data-vote') as 'emperor' | 'rival';
          this.callbacks.onSendMove({
            type: 'cast_vote',
            vote
          });
        });
      });
    }
  }

  private renderElectionCardDecision(data: GameData, decision: PendingDecision, ctx: ViewerRenderContext): void {
    const owner = decision.activePlayers[0];
    const isMyTurn = ctx.activeSeat === undefined || decision.activePlayers.includes(ctx.activeSeat);
    const choices = decision.data?.choices as { cardId: 'church_influence' | 'excommunication'; owner: number; electorateIds: ElectorateId[] }[];
    const index = decision.data?.index as number;
    const choice = choices?.[index];
    const isChurchInfluence = choice?.cardId === 'church_influence';
    const cardName = getCardUIData(isChurchInfluence ? 'church_influence' : 'excommunication').name;
    const chosenElectorates = (decision.data?.chosenElectorates as ElectorateId[] | undefined) ?? [];
    const targetIds = (choice?.electorateIds ?? []).filter(id => !chosenElectorates.includes(id));
    const targets = targetIds.map(id => data.electorates[id]).filter(Boolean);
    const ownerName = this.playerLabel(data, owner);

    const basePrompt = isChurchInfluence
      ? t('decision.electionCard.churchPrompt') + (data.players.length === 2 ? t('decision.electionCard.church2pNote') : '')
      : t('decision.electionCard.excommPrompt') + (data.players.length === 2 ? t('decision.electionCard.excomm2pNote') : '');

    this.container.innerHTML = `
      <div class="actions-panel decision-panel election-panel">
        <div class="panel-header">
          <div>
            <h3>${escapeHtml(isChurchInfluence ? t('decision.electionCard.churchTitle') : t('decision.electionCard.excommTitle'))}</h3>
            <span class="panel-subtitle">${escapeHtml(t('decision.electionCard.subtitle', { name: ownerName }))}</span>
          </div>
        </div>
        <div class="decision-content">
          <p class="decision-prompt">${escapeHtml(basePrompt)}
            ${choices.length > 1 ? `<br/><br/>${escapeHtml(t('decision.electionCard.multiChoiceNote'))}` : ''}
          </p>
          ${isMyTurn ? `
            <div class="excommunication-target-list">
              ${targets.map(elect => {
                const holder = elect.elector ? data.players[elect.elector.player] : null;
                const holderHex = holder ? getPlayerHex(data, holder.id, ctx.bgs) : '';
                const holderTint = holder ? getPlayerTint(data, holder.id, ctx.bgs) : '';
                const holderSymbol = holder ? renderPlayerSymbolHtml(holder.id, holderHex, ctx.colorBlind, ctx.bgs) : '';
                const roleTag = holder
                  ? holder.id === data.emperorPlayer
                    ? ' 👑'
                    : holder.id === data.rivalPlayer
                      ? ' ⚔️'
                      : ''
                  : '';
                const voteDelta = holder
                  ? isChurchInfluence
                    ? churchInfluenceVotes(elect)
                    : elect.id === 'bohemia'
                      ? 2
                      : 1
                  : 0;
                const voteText = voteDelta === 1
                  ? t('board.votes.single')
                  : t('board.votes.plural', { votes: voteDelta });
                const impactBadge = holder && voteDelta > 0
                  ? `<span class="election-target-impact ${isChurchInfluence ? 'is-gain' : 'is-loss'}">${isChurchInfluence ? '+' : '−'}${escapeHtml(voteText)}</span>`
                  : '';
                const styleAttr = holder
                  ? ` style="border-inline-start: 4px solid ${holderHex}; background: ${holderTint};"`
                  : '';
                return `
                <button type="button" class="btn btn-outline-primary btn-excommunication-target btn-election-card-target${holder ? '' : ' is-no-elector'}" data-electorate="${elect.id}"${styleAttr}>
                  <div class="election-target-top">
                    <span class="election-target-name">${escapeHtml(getElectorateShortName(elect.id))}</span>
                    ${impactBadge}
                  </div>
                  <div class="election-target-holder">
                    ${holder
                      ? `<span class="election-target-dot" style="background: ${holderHex};"></span>${holderSymbol}<span>${escapeHtml(holder.name)}${roleTag}</span>`
                      : `<small>${escapeHtml(t('decision.electionCard.noElector'))}</small>`}
                  </div>
                </button>
              `;
              }).join('')}
            </div>
          ` : `<div class="waiting-box">${escapeHtml(t('decision.electionCard.waiting', { name: ownerName, card: cardName }))}</div>`}
        </div>
      </div>
    `;

    if (isMyTurn) {
      this.container.querySelectorAll<HTMLButtonElement>('.btn-election-card-target').forEach(btn => {
        btn.addEventListener('click', () => {
          this.callbacks.onSendMove({
            type: 'select_election_card_target',
            electorate: btn.dataset.electorate as ElectorateId
          });
        });
      });
    }
  }

  private renderEmperorSuccessionDecision(data: GameData, decision: PendingDecision, ctx: ViewerRenderContext): void {
    const emperor = decision.activePlayers[0];
    const isMyTurn = ctx.activeSeat === undefined || decision.activePlayers.includes(ctx.activeSeat);
    this.container.innerHTML = `
      <div class="actions-panel decision-panel">
        <div class="panel-header">
          <div>
            <h3>${escapeHtml(t('decision.succession.title'))}</h3>
            <span class="panel-subtitle">${escapeHtml(t('decision.succession.subtitle'))}</span>
          </div>
        </div>
        <div class="decision-content">
          <p class="decision-prompt">${escapeHtml(isMyTurn
            ? t('decision.succession.promptMine')
            : t('decision.succession.waiting', { name: this.playerLabel(data, emperor) }))}</p>
        </div>
      </div>
    `;
  }

  private renderDethronedEmperorDecision(data: GameData, decision: PendingDecision, ctx: ViewerRenderContext): void {
    const player = decision.activePlayers[0];
    const isMyTurn = ctx.activeSeat === undefined || decision.activePlayers.includes(ctx.activeSeat);
    const noble = decision.data?.noble as Aristocrat | undefined;
    const nobleStatus = noble
      ? t('common.yearOldNoble', {
          age: noble.age,
          kind: noble.side === 'couple' ? t('common.marriedCouple') : t('common.baron')
        })
      : t('common.formerEmperor');
    this.container.innerHTML = `
      <div class="actions-panel decision-panel">
        <div class="panel-header">
          <div>
            <h3>${escapeHtml(t('decision.dethroned.title', { nobleStatus }))}</h3>
            <span class="panel-subtitle">${escapeHtml(t('decision.dethroned.subtitle'))}</span>
          </div>
        </div>
        <div class="decision-content">
          <p class="decision-prompt">${escapeHtml(isMyTurn
            ? t('decision.dethroned.promptMine', { nobleStatus })
            : t('decision.dethroned.waiting', { name: this.playerLabel(data, player) }))}</p>
        </div>
      </div>
    `;
  }

  private renderMarriageDecision(data: GameData, decision: PendingDecision, ctx: ViewerRenderContext): void {
    const isRespondStep = decision.data?.step === 'respond';

    if (isRespondStep) {
      const proposingPlayerId = decision.data?.proposingPlayer as number;
      const targetPlayerId = decision.data?.targetPlayer as number;
      const electorateId = decision.data?.electorate as ElectorateId;

      const proposer = data.players[proposingPlayerId];
      const proposerName = this.playerLabel(data, proposingPlayerId);
      const targetName = this.playerLabel(data, targetPlayerId);
      const proposerHex = proposer ? getPlayerHex(data, proposingPlayerId, ctx.bgs) : '#94a3b8';
      const proposerTint = proposer ? getPlayerTint(data, proposingPlayerId, ctx.bgs) : 'rgba(255,255,255,0.1)';
      const eName = getElectorateName(electorateId);
      const targetBaron = data.electorates[electorateId]?.aristocratSpaces[decision.data?.spaceIndex as number];
      const baronAge = targetBaron && 'side' in targetBaron ? targetBaron.age : undefined;
      const baronLabel = baronAge === undefined
        ? t('common.baron')
        : t('common.yearOldNoble', { age: baronAge, kind: t('common.baron') });

      const isMyTurn = ctx.activeSeat === undefined || ctx.activeSeat === targetPlayerId;

      this.container.innerHTML = `
        <div class="actions-panel decision-panel marriage-panel">
          <div class="panel-header">
            <div>
              <h3>${escapeHtml(t('decision.marriage.respondTitle'))}</h3>
              <span class="panel-subtitle">${escapeHtml(t('decision.marriage.respondSubtitle'))}</span>
            </div>
          </div>

          <div class="decision-content">
            <div class="marriage-proposer-card" style="border-inline-start: 4px solid ${proposerHex}; background: ${proposerTint};">
              <span class="player-dot" style="background: ${proposerHex};"></span>
              ${proposer ? renderPlayerSymbolHtml(proposer.id, proposerHex, ctx.colorBlind, ctx.bgs) : ''}
              <span>${t('decision.marriage.proposedBy', { name: escapeHtml(proposerName), vp: proposer?.victoryPoints ?? 0 })}</span>
            </div>

            <p class="decision-prompt">
              ${t('decision.marriage.respondPrompt', {
                proposer: escapeHtml(proposerName),
                baron: escapeHtml(baronLabel),
                electorate: escapeHtml(eName)
              })}
            </p>

            ${
              isMyTurn
                ? `
              <div class="marriage-action-buttons">
                <button type="button" class="btn btn-marriage-choice btn-marriage-accept">
                  <span class="marriage-choice-icon" aria-hidden="true">💍</span>
                  <div class="marriage-choice-text">
                    <span class="choice-title">${escapeHtml(t('decision.marriage.acceptTitle'))}</span>
                    <span class="choice-sub">${escapeHtml(t('decision.marriage.acceptSub', { electorate: eName }))}</span>
                  </div>
                </button>

                <button type="button" class="btn btn-marriage-choice btn-marriage-decline">
                  <span class="marriage-choice-icon" aria-hidden="true">❌</span>
                  <div class="marriage-choice-text">
                    <span class="choice-title">${escapeHtml(t('decision.marriage.declineTitle'))}</span>
                    <span class="choice-sub">${escapeHtml(t('decision.marriage.declineSub'))}</span>
                  </div>
                </button>
              </div>
            `
                : `
              <div class="waiting-box">
                ${escapeHtml(t('decision.marriage.waitingResponse', { name: targetName }))}
              </div>
            `
            }
          </div>
        </div>
      `;

      if (isMyTurn) {
        this.container.querySelector('.btn-marriage-accept')?.addEventListener('click', () => {
          this.callbacks.onCancelTargetMode();
          this.callbacks.onSendMove({ type: 'respond_marriage', accept: true });
        });
        this.container.querySelector('.btn-marriage-decline')?.addEventListener('click', () => {
          this.callbacks.onCancelTargetMode();
          this.callbacks.onSendMove({ type: 'respond_marriage', accept: false });
        });
      }
      return;
    }

    // Step 1: Propose or send to convent
    const activePlayerId = decision.activePlayers[0];
    const activePlayer = data.players[activePlayerId];
    const activePlayerName = this.playerLabel(data, activePlayerId);
    const playerHex = activePlayer ? getPlayerHex(data, activePlayerId, ctx.bgs) : '#94a3b8';
    const playerTint = activePlayer ? getPlayerTint(data, activePlayerId, ctx.bgs) : 'rgba(255,255,255,0.1)';
    const isMyTurn = ctx.activeSeat === undefined || decision.activePlayers.includes(ctx.activeSeat);

    const eligibleBarons: { electorateId: ElectorateId; spaceIndex: number; noble: Aristocrat }[] = [];
    for (const [eId, electorate] of Object.entries(data.electorates) as [ElectorateId, GameData['electorates'][ElectorateId]][]) {
      if (electorate.isClosed) continue;
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (canOfferMarriage(data, activePlayerId, piece)) {
          eligibleBarons.push({
            electorateId: eId,
            spaceIndex: idx,
            noble: piece
          });
        }
      });
    }

    this.container.innerHTML = `
      <div class="actions-panel decision-panel marriage-panel">
        <div class="panel-header">
          <div>
            <h3>${escapeHtml(t('decision.marriage.daughterTitle'))}</h3>
            <span class="panel-subtitle">${escapeHtml(t('decision.marriage.daughterSubtitle'))}</span>
          </div>
        </div>

        <div class="decision-content">
          <div class="marriage-proposer-card" style="border-inline-start: 4px solid ${playerHex}; background: ${playerTint};">
            <span class="player-dot" style="background: ${playerHex};"></span>
            ${activePlayer ? renderPlayerSymbolHtml(activePlayer.id, playerHex, ctx.colorBlind, ctx.bgs) : ''}
            <span>${t('decision.marriage.activeDynasty', { name: escapeHtml(activePlayerName) })}</span>
          </div>

          <p class="decision-prompt">
            ${t('decision.marriage.daughterPrompt')}
          </p>

          ${
            isMyTurn
              ? `
            <div class="marriage-action-buttons">
              <button type="button" class="btn btn-marriage-choice btn-convent-action">
                <span class="marriage-choice-icon" aria-hidden="true">⛪</span>
                <div class="marriage-choice-text">
                  <span class="choice-title">${escapeHtml(t('decision.marriage.conventTitle'))}</span>
                  <span class="choice-sub">${escapeHtml(t('decision.marriage.conventSub', { thalers: activePlayer.thalers, cap: thalerCap(activePlayer) }))}</span>
                </div>
              </button>
            </div>

            <div class="eligible-barons-section">
              <h4 class="sub-section-title">${escapeHtml(t('decision.marriage.eligibleBaronsTitle'))}</h4>
              ${
                eligibleBarons.length > 0
                  ? `
                <div class="eligible-barons-list">
                  ${eligibleBarons
                    .map((item) => {
                      const opponent = data.players[item.noble.player];
                      const oppHex = opponent ? getPlayerHex(data, opponent.id, ctx.bgs) : '#94a3b8';
                      const eShort = getElectorateShortName(item.electorateId);
                      return `
                      <button type="button" class="btn btn-propose-target"
                              data-electorate="${item.electorateId}"
                              data-space="${item.spaceIndex}"
                              data-target="${item.noble.player}"
                              style="border-inline-start: 4px solid ${oppHex};">
                        <div class="baron-target-info">
                          <span class="baron-loc">🏰 ${escapeHtml(eShort)}</span>
                          <span class="baron-owner" style="color: ${oppHex};">
                            ${renderPlayerSymbolHtml(opponent.id, oppHex, ctx.colorBlind, ctx.bgs)}
                            ${escapeHtml(opponent.name)}
                          </span>
                          <span class="baron-vp">${opponent.victoryPoints} ${escapeHtml(t('common.vpShort'))}</span>
                          <span class="baron-age">${escapeHtml(t('common.ageLabel', { age: item.noble.age }))}</span>
                        </div>
                        <span class="propose-badge">${escapeHtml(t('decision.marriage.proposeButton'))}</span>
                      </button>
                    `;
                    })
                    .join('')}
                </div>
              `
                  : `<div class="none-text">${escapeHtml(t('decision.marriage.noOpponentBarons'))}</div>`
              }
            </div>
          `
              : `
            <div class="waiting-box">
              ${escapeHtml(t('decision.marriage.waitingChoice', { name: activePlayerName }))}
            </div>
          `
          }
        </div>
      </div>
    `;

    if (isMyTurn) {
      this.container.querySelector('.btn-convent-action')?.addEventListener('click', () => {
        this.callbacks.onCancelTargetMode();
        this.callbacks.onSendMove({ type: 'send_to_convent' });
      });

      this.container.querySelectorAll('.btn-propose-target').forEach((btn) => {
        btn.addEventListener('click', () => {
          const electorate = btn.getAttribute('data-electorate') as ElectorateId;
          const spaceIndex = Number(btn.getAttribute('data-space'));
          const targetPlayer = Number(btn.getAttribute('data-target'));
          this.callbacks.onCancelTargetMode();
          this.callbacks.onSendMove({
            type: 'propose_marriage',
            targetPlayer,
            electorate,
            spaceIndex
          });
        });
      });
    }
  }
}
