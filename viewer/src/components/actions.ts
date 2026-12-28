import { CARD_UI_DATA, ELECTORATE_SHORT_NAMES, PLAYER_BG_TINT, PLAYER_HEX, PRIVILEGE_DESCRIPTIONS } from '../constants.js';
import { thalerCap } from '../../../engine/src/thalers.js';
import type { BoardTargetCallback } from '../board.js';
import type { ConfirmationOptions } from './dialogs.js';
import type { ActionCardId, Aristocrat, ElectorateId, GameData, Move, PendingDecision } from '../types.js';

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
}

export class ActionsComponent {
  private container: HTMLElement;
  private callbacks: ActionInteractionCallbacks;
  private trierPrivilegeActive = false;

  constructor(container: HTMLElement, callbacks: ActionInteractionCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
  }

  public render(data: GameData, activeSeat?: number): void {
    const decision = data.pendingDecision;

    // Check if there is an in-panel decision (like Phase V tie-break or Phase VI secret ballot)
    if (decision) {
      if (decision.type === 'tie_break') {
        this.renderTieBreakDecision(data, decision, activeSeat);
        return;
      }
      if (decision.type === 'secret_vote') {
        this.renderSecretVoteDecision(data, decision, activeSeat);
        return;
      }
      if (decision.type === 'election_card_choice') {
        this.renderElectionCardDecision(data, decision, activeSeat);
        return;
      }
      if (decision.type === 'emperor_succession_choice') {
        this.renderEmperorSuccessionDecision(data, decision, activeSeat);
        return;
      }
      if (decision.type === 'dethroned_emperor_choice') {
        this.renderDethronedEmperorDecision(data, decision, activeSeat);
        return;
      }
      if (decision.type === 'marriage_offer') {
        this.renderMarriageDecision(data, decision, activeSeat);
        return;
      }
    }

    const isPhase4 = data.phase === 'phase_4_actions';
    const activePlayer = data.players[data.activePlayerIndex];
    const isMyTurn = activeSeat === undefined || activeSeat === data.activePlayerIndex;
    const canAct = isPhase4 && isMyTurn && !activePlayer?.hasPassedActionPhase;

    if (!isPhase4) {
      this.container.innerHTML = `
        <div class="actions-panel disabled-panel">
          <div class="panel-header">
            <h3>Actions & Privileges</h3>
            <span class="panel-subtitle">Available during Phase IV: Actions</span>
          </div>
          <div class="phase-not-active-msg">
            ⏳ Actions are only available during Phase IV. Current phase: <strong>${data.phase}</strong>.
          </div>
        </div>
      `;
      return;
    }

    if (!canAct) {
      this.container.innerHTML = `
        <div class="actions-panel disabled-panel">
          <div class="panel-header">
            <h3>Actions & Privileges</h3>
            <span class="panel-subtitle">Waiting for active player...</span>
          </div>
          <div class="phase-not-active-msg">
            ${
              activePlayer?.hasPassedActionPhase
                ? 'You have already passed for this round.'
                : `Waiting for ${activePlayer?.name ?? `Player ${data.activePlayerIndex + 1}`} to act.`
            }
          </div>
        </div>
      `;
      return;
    }

    // Check privileges available to active player
    const availablePrivileges: { eId: ElectorateId; name: string; description: string }[] = [];
    const privCandidates: ElectorateId[] = ['trier', 'koln', 'rhein', 'brandenburg'];
    for (const eId of privCandidates) {
      const eState = data.electorates[eId];
      const hasPrivilegeResource = eId !== 'rhein' || activePlayer.baronsInSupply > 0;
      if (eState && !eState.isClosed && eState.elector?.player === activePlayer.id && !eState.privilegeUsed && hasPrivilegeResource) {
        availablePrivileges.push({
          eId,
          name: ELECTORATE_SHORT_NAMES[eId],
          description: PRIVILEGE_DESCRIPTIONS[eId] ?? 'No privilege description available.'
        });
      }
    }

    // Render action cards catalog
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
      'rival'
    ];

    this.container.innerHTML = `
      <div class="actions-panel">
        <div class="panel-header">
          <div>
            <h3>Actions & Card Market</h3>
            <span class="panel-subtitle">${activePlayer.name} - You have <strong>$${activePlayer.thalers}</strong></span>
          </div>
          <button id="btn-pass-turn" class="btn btn-warning">
            Pass Action Phase
          </button>
        </div>

        <!-- Privilege Actions -->
        ${
          availablePrivileges.length > 0
            ? `
          <div class="privileges-box">
            <span class="privileges-title">👑 Available Elector Privileges:</span>
            <div class="privilege-buttons-list">
              ${availablePrivileges
                .map(
                  (p) => `
                <button class="btn btn-privilege btn-use-privilege" data-electorate="${p.eId}" title="${p.description}">
                  ⚡ ${p.name}: ${p.description}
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
        <div class="cards-market-grid">
          ${cardCatalog
            .map((cardId) => {
              const card = CARD_UI_DATA[cardId];
              const knightsOnBoard = cardId === 'knight' ? this.countKnightsOnBoard(data, activePlayer.id) : 0;
              const promotableKnights = cardId === 'promotion' ? this.countKnightsOnAristocratSpaces(data, activePlayer.id) : 0;
              const remaining = cardId === 'knight'
                ? `Supply: ${activePlayer.knightsInSupply} · Board: ${knightsOnBoard}`
                : data.cardSupply[cardId] ?? 0;
              const isAvailable = cardId === 'knight'
                ? activePlayer.knightsInSupply > 0 || knightsOnBoard > 0
                : (data.cardSupply[cardId] ?? 0) > 0;
              const canAfford = activePlayer.thalers >= card.cost;
              const isRivalDisabled = cardId === 'rival' && (data.emperorPlayer === activePlayer.id || data.rivalPlayer !== null);
              const isResourceUnavailable = (cardId === 'ordinance' && activePlayer.citiesInSupply <= 0)
                || (cardId === 'promotion' && (activePlayer.baronsInSupply <= 0 || promotableKnights === 0));

              const isPermit = cardId === 'permit';
              const canAffordCouplePermit = isPermit && activePlayer.thalers >= 5;

              return `
                <div class="action-card-item card-${card.color} ${!isAvailable || !canAfford || isRivalDisabled || isResourceUnavailable ? 'card-disabled' : ''}">
                  <div class="card-item-header">
                    <span class="card-color-tag tag-${card.color}">${card.colorLabel}</span>
                  </div>
                  <h4 class="card-item-title">${card.name}</h4>
                  <p class="card-item-desc">${card.description}</p>
                  <div class="card-item-footer">
                    <span class="card-supply-count">Stock: ${remaining}</span>
                    ${
                      isPermit
                        ? `
                      <div class="permit-btn-group">
                        <button class="btn btn-sm btn-primary btn-buy-card" data-card="permit" data-permit-side="baron" ${!isAvailable || !canAfford ? 'disabled' : ''}>
                          Baron <span class="btn-card-price">($3)</span>
                        </button>
                        <button class="btn btn-sm btn-outline-primary btn-buy-card" data-card="permit" data-permit-side="couple" ${!isAvailable || !canAffordCouplePermit ? 'disabled' : ''}>
                          Couple <span class="btn-card-price">($5)</span>
                        </button>
                      </div>
                    `
                        : cardId === 'knight'
                        ? `
                      <div class="knight-btn-group">
                        <button type="button" class="btn btn-sm btn-knight-action btn-buy-card" data-knight-action="add" ${!canAfford || activePlayer.knightsInSupply <= 0 ? 'disabled' : ''}>
                          Add <span class="btn-card-price">($1)</span>
                        </button>
                        <button type="button" class="btn btn-sm btn-knight-action btn-buy-card" data-knight-action="move" ${!canAfford || knightsOnBoard <= 0 ? 'disabled' : ''}>
                          Move <span class="btn-card-price">($1)</span>
                        </button>
                      </div>
                    `
                        : `
                      <button class="btn btn-sm btn-primary btn-buy-card" data-card="${cardId}" ${!isAvailable || !canAfford || isRivalDisabled || isResourceUnavailable ? 'disabled' : ''}>
                        Buy <span class="btn-card-price">($${card.cost})</span>
                      </button>
                    `
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    this.attachEventListeners(data, activePlayer);
  }

  private attachEventListeners(data: GameData, activePlayer: GameData['players'][number]): void {
    // Pass Button
    const passBtn = this.container.querySelector('#btn-pass-turn');
    if (passBtn) {
      passBtn.addEventListener('click', () => {
        const thalers = activePlayer.thalers;
        const unspent = thalers > 0
          ? `You still have ${thalers} unspent Thaler${thalers === 1 ? '' : 's'}.`
          : undefined;
        this.callbacks.onRequestConfirmation(
          'Pass Action Phase?',
          'You will take no more actions this round.',
          () => {
            this.callbacks.onSendMove({ type: 'pass_action_phase' });
          },
          { warning: unspent }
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
          if (btn.dataset.knightAction === 'add') this.startKnightPlacement(data);
          else this.startKnightMove();
          return;
        }
        const cardId = btn.getAttribute('data-card') as ActionCardId;
        const permitSide = btn.getAttribute('data-permit-side') as 'baron' | 'couple' | null;
        this.handleBuyCard(data, cardId, activePlayer, permitSide);
      });
    });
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
      // Free Doctor action
      this.callbacks.onRequestBoardTarget('Doctor (Köln Privilege): Select an eligible noble or the Emperor on the throne to de-age (-10 yrs) or age an opponent (+10 yrs)', 'doctor', (targetData) => {
        this.callbacks.onSendMove({
          type: 'use_privilege',
          electorate: electorateId,
          targetData
        });
      });
      return;
    }

    if (electorateId === 'rhein') {
      // Free Baron age 15 placement
      if (activePlayer.baronsInSupply <= 0) {
        alert('No barons in supply to place.');
        return;
      }
      this.callbacks.onRequestBoardTarget('Rhein Privilege: Select an empty aristocrat space on the board for your Baron (Age 15)', 'empty_aristocrat', (targetData) => {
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
        this.callbacks.onShowActionPrompt('Trier Privilege: No exhausted action cards are available to replay.');
        picker.innerHTML = '<p class="trier-empty-message">There are no exhausted Phase IV action cards. Cards with stock can be bought from the action panel.</p>';
        return;
      }
      this.callbacks.onShowActionPrompt('Trier Privilege: Select an exhausted action card to replay.');
      picker.innerHTML = `
        <span class="trier-picker-title">Choose an exhausted card to replay:</span>
        <div class="trier-picker-options">
          ${exhaustedCards.flatMap(cardId => {
            const card = CARD_UI_DATA[cardId];
            const permitChoices = cardId === 'permit'
              ? [{ side: 'baron', cost: 3 }, { side: 'couple', cost: 5 }]
              : [{ side: '', cost: card.cost }];
            return permitChoices.map(choice => `<button type="button" class="btn btn-sm btn-outline-primary btn-trier-card" data-card="${cardId}" data-permit-side="${choice.side}">
              ${card.name}${choice.side ? ` (${choice.side})` : ''} ($${choice.cost})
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
    // Immediate cards requiring no target:
    if (cardId === 'rival') {
      this.callbacks.onRequestConfirmation(
        'Take the Rival card?',
        'You will become the challenger for the Imperial Election. Your action phase ends immediately, so you cannot take any more action cards this round.',
        () => this.sendCardMove(cardId),
        { confirmLabel: 'Take' }
      );
      return;
    }

    const electionNote = data.rivalPlayer !== null
      ? ''
      : ' It only has an effect if a player takes the Rival card and an election is held this round.';
    const confirmationCards: Partial<Record<ActionCardId, { title: string; message: string }>> = {
      pope: {
        title: 'Buy the Pope card?',
        message: 'Confirm that you want to buy the Pope card. It gives you 1 extra vote (not tied to any electorate) in the Emperor Election (Phase VI).' + electionNote
      },
      church_influence: {
        title: 'Buy Church Influence?',
        message: 'Confirm that you want to buy the Church Influence card. Before the Emperor Election (Phase VI), you choose an Archdiocese: each aristocrat and knight matching its elector’s color adds a vote for that elector’s owner.' + electionNote
      },
      excommunication: {
        title: 'Buy Excommunication?',
        message: 'Confirm that you want to buy the Excommunication card. Before the Emperor Election (Phase VI), you choose a secular electorate; its elector does not vote.' + electionNote
      },
      indulgence: {
        title: 'Buy Indulgence?',
        message: 'Confirm that you want to buy the Indulgence card. You gain 1 Victory Point immediately.'
      }
    };
    const confirmation = confirmationCards[cardId];
    if (confirmation) {
      this.callbacks.onRequestConfirmation(
        confirmation.title,
        confirmation.message,
        () => this.sendCardMove(cardId),
        { tone: 'info', confirmLabel: 'Buy' }
      );
      return;
    }

    if (cardId === 'gray_eminence') {
      this.sendCardMove(cardId);
      return;
    }

    // Permit: place baron or couple on secular space
    if (cardId === 'permit') {
      const side = permitSide || 'baron';
      this.callbacks.onRequestBoardTarget(
        `Permit: Select an empty space on the board to place your ${side.toUpperCase()} (Age 15)`,
        'empty_aristocrat',
        (targetData) => {
          this.sendCardMove('permit', { ...targetData, side });
        }
      );
      return;
    }

    // Ordinance: place city
    if (cardId === 'ordinance') {
      if (activePlayer.citiesInSupply <= 0) {
        alert('No cities in supply to place.');
        return;
      }
      this.callbacks.onRequestBoardTarget('Ordinance: Select an empty city space on the board', 'empty_city', (targetData) => {
        this.sendCardMove('ordinance', targetData);
      });
      return;
    }

    // Doctor: de-age own noble or age opponent
    if (cardId === 'doctor') {
      this.callbacks.onRequestBoardTarget('Doctor: Select an eligible noble or the Emperor on the throne to de-age (-10 yrs) or age an opponent (+10 yrs)', 'doctor', (targetData) => {
        this.sendCardMove('doctor', targetData);
      });
      return;
    }

    // Promotion: promote knight to Baron
    if (cardId === 'promotion') {
      if (activePlayer.baronsInSupply <= 0) {
        alert('No barons in supply to promote.');
        return;
      }
      this.callbacks.onRequestBoardTarget('Promotion: Select one of your knights on an aristocrat space to promote to Baron', 'own_knight_aristocrat', (targetData) => {
        this.sendCardMove('promotion', targetData);
      });
      return;
    }

    // Foreign King's Daughter: flip own Baron to Couple
    if (cardId === 'foreign_kings_daughter') {
      this.callbacks.onRequestBoardTarget("Foreign Princess: Select one of your Barons or a Baron Elector in a secular electorate to marry and flip to Couple", 'own_baron', (targetData) => {
        this.sendCardMove('foreign_kings_daughter', targetData);
      });
      return;
    }

    // Move: move noble to another electorate
    if (cardId === 'move') {
      this.callbacks.onRequestBoardTarget('Move Card (Step 1/2): Select one of your nobles on the board to move', 'own_noble', (fromData) => {
        // Step 2: Target space in another electorate
        this.callbacks.onRequestBoardTarget(
          'Move Card (Step 2/2): Select an open aristocrat space in ANOTHER electorate',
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

    // Knight card: place knight
    if (cardId === 'knight') {
      this.startKnightPlacement(data);
      return;
    }
  }

  private startKnightPlacement(data: GameData): void {
    this.callbacks.onRequestBoardTarget('Recruit Knight: Select an empty aristocrat or castle space on the board', 'empty_knight_target', (targetData) => {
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
    this.callbacks.onRequestBoardTarget('Move Knight: Select one of your knights on the board', 'own_knight', (fromData) => {
      this.callbacks.onRequestBoardTarget('Move Knight: Select an empty aristocrat or castle space', 'empty_knight_target', (toData) => {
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

  private renderTieBreakDecision(data: GameData, decision: PendingDecision, activeSeat?: number): void {
    const tiedPlayers = (decision.data?.tiedPlayers as number[]) || [];
    const electorateId = decision.data?.electorate as ElectorateId;
    const tiedScore = decision.data?.tiedScore ?? '';
    const electorateName = ELECTORATE_SHORT_NAMES[electorateId] || electorateId;
    const choosingNoble = decision.data?.stage === 'choose_noble';
    const chosenPlayer = Number(decision.data?.chosenPlayer);
    const canChoose = activeSeat === undefined || (choosingNoble
      ? activeSeat === chosenPlayer
      : activeSeat === data.emperorPlayer);
    const eligibleNobles = (decision.data?.eligibleNobles as { spaceIndex: number; side: string; age: number }[]) || [];

    this.container.innerHTML = `
      <div class="actions-panel decision-panel tiebreak-panel">
        <div class="panel-header">
          <div>
            <h3>👑 Imperial Decision: Tie-Break</h3>
            <span class="panel-subtitle">Phase V: New Electors in <strong>${electorateName}</strong></span>
          </div>
        </div>

        <div class="decision-content">
          <p class="decision-prompt">
            Multiple noble families are tied with <strong>${tiedScore} Power Point${tiedScore === 1 ? '' : 's'}</strong> in <strong>${electorateName}</strong>.
            ${choosingNoble
              ? `Player ${data.players[chosenPlayer]?.color.toUpperCase()} must choose which aristocrat claims the title of Elector (+2 VP).`
              : 'The Emperor must decide which family claims the title of Elector (+2 VP)!'}
          </p>

          ${
            canChoose
              ? `
            <div class="tiebreak-player-choices">
              ${choosingNoble
                ? eligibleNobles.map((noble) => {
                    const p = data.players[chosenPlayer];
                    const hex = PLAYER_HEX[p.color];
                    const tint = PLAYER_BG_TINT[p.color];
                    return `
                    <button class="btn btn-tiebreak-choice btn-choose-tiebreak-noble" data-space-index="${noble.spaceIndex}"
                            style="border-left: 6px solid ${hex}; background: ${tint};">
                      <div class="tiebreak-choice-left">
                        <span class="player-dot" style="background: ${hex};"></span>
                        <div class="tiebreak-choice-name">
                          <span class="choice-title">${noble.side === 'couple' ? 'Couple' : 'Baron'} (Age ${noble.age})</span>
                          <span class="choice-sub">${noble.spaceIndex === -1 ? 'Gray Eminence space' : `Aristocrat space ${noble.spaceIndex + 1}`}</span>
                        </div>
                      </div>
                      <span class="choice-action">Choose Elector 👑</span>
                    </button>`;
                  }).join('')
                : tiedPlayers
                .map((pIdx) => {
                  const p = data.players[pIdx];
                  const hex = PLAYER_HEX[p.color];
                  const tint = PLAYER_BG_TINT[p.color];
                  return `
                    <button class="btn btn-tiebreak-choice btn-choose-tiebreak" data-player="${pIdx}"
                            style="border-left: 6px solid ${hex}; background: ${tint};">
                      <div class="tiebreak-choice-left">
                        <span class="player-dot" style="background: ${hex};"></span>
                        <div class="tiebreak-choice-name">
                          <span class="choice-title">${p.name}</span>
                          <span class="choice-sub">${p.victoryPoints} VP | $${p.thalers} | ${p.baronsInSupply} Barons in supply</span>
                        </div>
                      </div>
                      <span class="choice-action">Appoint Elector 👑</span>
                    </button>
                  `;
                })
                .join('')}
            </div>
          `
              : `
            <div class="waiting-box">
              ${choosingNoble
                ? `Waiting for Player ${data.players[chosenPlayer]?.color.toUpperCase()} to choose an aristocrat...`
                : `Waiting for Emperor Player ${data.emperorPlayer + 1} (${data.players[data.emperorPlayer]?.color.toUpperCase()}) to break the tie...`}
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

  private renderSecretVoteDecision(data: GameData, decision: PendingDecision, activeSeat?: number): void {
    const voter = activeSeat !== undefined ? activeSeat : decision.activePlayers[0];
    const voterPlayer = data.players[voter];
    const isMyTurn = activeSeat === undefined || decision.activePlayers.includes(activeSeat);
    const myVoteSubmitted = activeSeat !== undefined && voterPlayer?.vote !== null;

    const emp = data.players[data.emperorPlayer];
    const rival = data.players[data.rivalPlayer!];
    const empHex = PLAYER_HEX[emp.color];
    const rivalHex = PLAYER_HEX[rival.color];
    const voterHex = voterPlayer ? PLAYER_HEX[voterPlayer.color] : '#fff';
    const voterTint = voterPlayer ? PLAYER_BG_TINT[voterPlayer.color] : 'rgba(255,255,255,0.1)';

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
            <h3>🗳️ Phase VI: Imperial Secret Ballot</h3>
            <span class="panel-subtitle">A Rival challenges the throne! All electors cast their vote.</span>
          </div>
        </div>

        <div class="decision-content">
          <p class="decision-prompt">
            The Imperial Throne is contested! Electors cast their votes for their territories.
            <strong>Back the winning candidate to score +1 Victory Point!</strong>
            ${data.excommunicatedElectorate ? `<br/><br/><strong>${data.electorates[data.excommunicatedElectorate].name}</strong> is excommunicated; its elector does not vote.` : ''}
            ${data.churchInfluenceElectorate ? `<br/><br/>Church Influence affects <strong>${data.electorates[data.churchInfluenceElectorate].name}</strong>, adding votes for its elector’s color-matched nobles and knights.` : ''}
          </p>

          <!-- Candidate matchup cards -->
          <div class="candidates-comparison-panel">
            <div class="candidate-box-panel emp-side" style="border-top: 4px solid ${empHex};">
              <div class="candidate-role">👑 Reigning Emperor</div>
              <div class="candidate-title" style="color: ${empHex};">${emp.name}</div>
              <div class="candidate-sub">${emperorVotes} vote${emperorVotes === 1 ? '' : 's'} to cast</div>
              <div class="candidate-vp">${emp.victoryPoints} Victory Point${emp.victoryPoints === 1 ? '' : 's'}</div>
            </div>

            <div class="vs-divider-panel">VS</div>

            <div class="candidate-box-panel rival-side" style="border-top: 4px solid ${rivalHex};">
              <div class="candidate-role">⚔️ Imperial Rival</div>
              <div class="candidate-title" style="color: ${rivalHex};">${rival.name}</div>
              <div class="candidate-sub">${rivalVotes} vote${rivalVotes === 1 ? '' : 's'} to cast</div>
              <div class="candidate-vp">${rival.victoryPoints} Victory Point${rival.victoryPoints === 1 ? '' : 's'}</div>
            </div>
          </div>

          ${otherVoters.length > 0 ? `
            <div class="voting-power-panel">
              <span class="sub-label">Other players’ voting power:</span>
              <div class="voting-power-list">
                ${otherVoters.map(player => `
                  <div class="voting-power-item" style="border-left-color: ${PLAYER_HEX[player.color]};">
                    <span>${player.name}</span>
                    <strong>${voteWeights[player.id]} vote${voteWeights[player.id] === 1 ? '' : 's'}</strong>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <!-- Active voter banner -->
          <div class="voter-badge-banner" style="border-left: 4px solid ${voterHex}; background: ${voterTint};">
            <span class="player-dot" style="background: ${voterHex};"></span>
            <span>Casting Ballot as: <strong>${voterPlayer?.name ?? `Player ${voter + 1}`}</strong></span>
          </div>

          <!-- Vote buttons -->
          ${
            isMyTurn && !myVoteSubmitted
              ? `
            <div class="vote-action-buttons-panel">
              <button class="btn btn-vote-choice btn-vote-emp btn-cast-vote" data-vote="emperor" style="border-left: 6px solid ${empHex};">
                <span class="vote-choice-icon">👑</span>
                <div class="vote-choice-text">
                  <span class="vote-choice-title">Vote for Emperor</span>
                  <span class="vote-choice-sub">Support ${emp.name}</span>
                </div>
              </button>

              <button class="btn btn-vote-choice btn-vote-rival btn-cast-vote" data-vote="rival" style="border-left: 6px solid ${rivalHex};">
                <span class="vote-choice-icon">⚔️</span>
                <div class="vote-choice-text">
                  <span class="vote-choice-title">Vote for Rival</span>
                  <span class="vote-choice-sub">Support ${rival.name}</span>
                </div>
              </button>
            </div>
          `
              : `
            <div class="waiting-box">
              ${myVoteSubmitted ? '✅ Your secret vote has been cast. Waiting for other electors...' : `Waiting for ${voterPlayer?.name ?? `Player ${voter + 1}`} to vote...`}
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

  private renderElectionCardDecision(data: GameData, decision: PendingDecision, activeSeat?: number): void {
    const owner = decision.activePlayers[0];
    const isMyTurn = activeSeat === undefined || decision.activePlayers.includes(activeSeat);
    const choices = decision.data?.choices as { cardId: 'church_influence' | 'excommunication'; owner: number; electorateIds: ElectorateId[] }[];
    const index = decision.data?.index as number;
    const choice = choices?.[index];
    const cardName = choice?.cardId === 'church_influence' ? 'Church Influence' : 'Excommunication';
    const chosenElectorates = (decision.data?.chosenElectorates as ElectorateId[] | undefined) ?? [];
    const targetIds = (choice?.electorateIds ?? []).filter(id => {
      if (chosenElectorates.includes(id)) return false;
      return true;
    });
    const targets = targetIds.map(id => data.electorates[id]).filter(Boolean);
    const isChurchInfluence = choice?.cardId === 'church_influence';

    this.container.innerHTML = `
      <div class="actions-panel decision-panel election-panel">
        <div class="panel-header">
          <div>
            <h3>${isChurchInfluence ? '✝ Church Influence' : '✝ Excommunication'}</h3>
            <span class="panel-subtitle">${data.players[owner]?.name ?? `Player ${owner + 1}`} must choose before the Imperial Election.</span>
          </div>
        </div>
        <div class="decision-content">
          <p class="decision-prompt">${isChurchInfluence
          ? `Choose an Archdiocese. Each matching-color aristocrat and knight there will add a vote for its elector’s owner. If it has no elector, the card has no effect.${data.players.length === 2 ? ' With 2 players, a card need not be used, so your opponent’s Archdioceses are not offered.' : ''}`
            : `Choose a secular electorate. Its elector will be excluded from this election. If it has no elector, the card has no effect.${data.players.length === 2 ? ' With 2 players, a card need not be used, so your own Electors are not offered.' : ''}`}
            ${choices.length > 1 ? '<br/><br/>Choices are made clockwise from the current Emperor. Each card must affect a different electorate.' : ''}
          </p>
          ${isMyTurn ? `
            <div class="excommunication-target-list">
              ${targets.map(elect => `
                <button class="btn btn-outline-primary btn-excommunication-target btn-election-card-target" data-electorate="${elect.id}">
                  <span>${elect.name}</span>
                  <small>${elect.elector ? data.players[elect.elector.player].name : 'No elector'}</small>
                </button>
              `).join('')}
            </div>
          ` : `<div class="waiting-box">Waiting for ${data.players[owner]?.name ?? `Player ${owner + 1}`} to choose an electorate for ${cardName}...</div>`}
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

  private renderEmperorSuccessionDecision(data: GameData, decision: PendingDecision, activeSeat?: number): void {
    const emperor = decision.activePlayers[0];
    const isMyTurn = activeSeat === undefined || decision.activePlayers.includes(activeSeat);
    this.container.innerHTML = `
      <div class="actions-panel decision-panel">
        <div class="panel-header">
          <div>
            <h3>👑 Choose a Successor</h3>
            <span class="panel-subtitle">The Emperor has died of old age.</span>
          </div>
        </div>
        <div class="decision-content">
          <p class="decision-prompt">${isMyTurn
            ? 'Select one of your highlighted aristocrats on the board to take the throne. Electors cannot be chosen, and the aristocrat keeps their current life stage.'
            : `Waiting for ${data.players[emperor]?.name ?? `Player ${emperor + 1}`} to choose an aristocrat for the throne...`}</p>
        </div>
      </div>
    `;
  }

  private renderDethronedEmperorDecision(data: GameData, decision: PendingDecision, activeSeat?: number): void {
    const player = decision.activePlayers[0];
    const isMyTurn = activeSeat === undefined || decision.activePlayers.includes(activeSeat);
    const noble = decision.data?.noble as Aristocrat | undefined;
    const nobleStatus = noble ? `${noble.age}-year-old ${noble.side === 'couple' ? 'married Couple' : 'Baron'}` : 'former Emperor';
    this.container.innerHTML = `
      <div class="actions-panel decision-panel">
        <div class="panel-header">
          <div>
            <h3>👑 Move the Former Emperor (${nobleStatus})</h3>
            <span class="panel-subtitle">The new Emperor has chosen a noble for the throne.</span>
          </div>
        </div>
        <div class="decision-content">
          <p class="decision-prompt">${isMyTurn
            ? `Choose an electorate and space for your ${nobleStatus} former Emperor to move to.`
            : `Waiting for ${data.players[player]?.name ?? `Player ${player + 1}`} to choose an electorate...`}</p>
        </div>
      </div>
    `;
  }

  private renderMarriageDecision(data: GameData, decision: PendingDecision, activeSeat?: number): void {
    const isRespondStep = decision.data?.step === 'respond';

    if (isRespondStep) {
      const proposingPlayerId = decision.data?.proposingPlayer as number;
      const targetPlayerId = decision.data?.targetPlayer as number;
      const electorateId = decision.data?.electorate as ElectorateId;

      const proposer = data.players[proposingPlayerId];
      const targetPlayer = data.players[targetPlayerId];
      const proposerHex = proposer ? PLAYER_HEX[proposer.color] : '#fff';
      const proposerTint = proposer ? PLAYER_BG_TINT[proposer.color] : 'rgba(255,255,255,0.1)';
      const eName = data.electorates[electorateId]?.name || electorateId;
      const targetBaron = data.electorates[electorateId]?.aristocratSpaces[decision.data?.spaceIndex as number];
      const baronAge = targetBaron && 'side' in targetBaron ? targetBaron.age : undefined;

      const isMyTurn = activeSeat === undefined || activeSeat === targetPlayerId;

      this.container.innerHTML = `
        <div class="actions-panel decision-panel marriage-panel">
          <div class="panel-header">
            <div>
              <h3>💍 Phase III: Royal Marriage Proposal</h3>
              <span class="panel-subtitle">An imperial marriage proposal has arrived!</span>
            </div>
          </div>

          <div class="decision-content">
            <div class="marriage-proposer-card" style="border-left: 4px solid ${proposerHex}; background: ${proposerTint};">
              <span class="player-dot" style="background: ${proposerHex};"></span>
              <span>Proposed by: <strong>${proposer?.name ?? `Player ${proposingPlayerId + 1}`} ${proposer?.victoryPoints ?? 0} VP</strong></span>
            </div>

            <p class="decision-prompt">
              Player ${proposingPlayerId + 1} proposes to marry their Daughter to your <strong>${baronAge === undefined ? 'Baron' : `${baronAge}-year-old Baron`} in ${eName}</strong>!
              <br/><br/>
              • <strong>Accept:</strong> Your Baron flips to a <strong>Couple</strong> (doubling its power to 2 PP in ${eName}). Player ${proposingPlayerId + 1} gains <strong>+1 VP</strong>.
              <br/>
              • <strong>Decline:</strong> Proposal is rejected. The Daughter enters a convent and Player ${proposingPlayerId + 1} receives <strong>+$1</strong>.
            </p>

            ${
              isMyTurn
                ? `
              <div class="marriage-action-buttons">
                <button class="btn btn-marriage-choice btn-marriage-accept">
                  <span class="marriage-choice-icon">💍</span>
                  <div class="marriage-choice-text">
                    <span class="choice-title">Accept Marriage Offer</span>
                    <span class="choice-sub">Flip your Baron to a Couple (2 PP) in ${eName}</span>
                  </div>
                </button>

                <button class="btn btn-marriage-choice btn-marriage-decline">
                  <span class="marriage-choice-icon">❌</span>
                  <div class="marriage-choice-text">
                    <span class="choice-title">Decline Proposal</span>
                    <span class="choice-sub">Reject the offer (daughter goes to convent)</span>
                  </div>
                </button>
              </div>
            `
                : `
              <div class="waiting-box">
                Waiting for Player ${targetPlayerId + 1} (${targetPlayer?.color.toUpperCase()}) to accept or decline the marriage proposal...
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
    const playerHex = activePlayer ? PLAYER_HEX[activePlayer.color] : '#fff';
    const playerTint = activePlayer ? PLAYER_BG_TINT[activePlayer.color] : 'rgba(255,255,255,0.1)';
    const isMyTurn = activeSeat === undefined || decision.activePlayers.includes(activeSeat);

    // Find all eligible opponent Barons across electorates
    const eligibleBarons: { electorateId: ElectorateId; spaceIndex: number; noble: Aristocrat }[] = [];
    for (const [eId, electorate] of Object.entries(data.electorates) as [ElectorateId, GameData['electorates'][ElectorateId]][]) {
      if (electorate.isClosed) continue;
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && 'side' in piece && piece.side === 'baron' && piece.player !== activePlayerId) {
          eligibleBarons.push({
            electorateId: eId,
            spaceIndex: idx,
            noble: piece as Aristocrat
          });
        }
      });
    }

    this.container.innerHTML = `
      <div class="actions-panel decision-panel marriage-panel">
        <div class="panel-header">
          <div>
            <h3>💍 Phase III: Royal Daughter</h3>
            <span class="panel-subtitle">Propose marriage or send to a convent</span>
          </div>
        </div>

        <div class="decision-content">
          <div class="marriage-proposer-card" style="border-left: 4px solid ${playerHex}; background: ${playerTint};">
            <span class="player-dot" style="background: ${playerHex};"></span>
            <span>Active Dynasty: <strong>${activePlayer?.name ?? `Player ${activePlayerId + 1}`}</strong></span>
          </div>

          <p class="decision-prompt">
            A Daughter has been born to your dynasty!
            <br/><br/>
            • <strong>Propose Marriage:</strong> Click on an opponent's Baron on the board (highlighted in gold) or from the list below. If accepted, you gain <strong>+1 VP</strong> and their Baron becomes a Couple.
            <br/>
            • <strong>Convent:</strong> Send her to a convent to collect <strong>+$1</strong> immediately.
          </p>

          ${
            isMyTurn
              ? `
            <div class="marriage-action-buttons">
              <button class="btn btn-marriage-choice btn-convent-action">
                <span class="marriage-choice-icon">⛪</span>
                <div class="marriage-choice-text">
                  <span class="choice-title">Send Daughter to Convent</span>
                  <span class="choice-sub">Gain +$1 (current: $${activePlayer.thalers}/${thalerCap(activePlayer)})</span>
                </div>
              </button>
            </div>

            <div class="eligible-barons-section">
              <h4 class="sub-section-title">Eligible Opponent Barons on the Board:</h4>
              ${
                eligibleBarons.length > 0
                  ? `
                <div class="eligible-barons-list">
                  ${eligibleBarons
                    .map((item) => {
                      const opponent = data.players[item.noble.player];
                      const oppHex = opponent ? PLAYER_HEX[opponent.color] : '#fff';
                      const eShort = ELECTORATE_SHORT_NAMES[item.electorateId] || item.electorateId;
                      return `
                      <button class="btn btn-propose-target"
                              data-electorate="${item.electorateId}"
                              data-space="${item.spaceIndex}"
                              data-target="${item.noble.player}"
                              style="border-left: 4px solid ${oppHex};">
                        <div class="baron-target-info">
                          <span class="baron-loc">🏰 ${eShort}</span>
                          <span class="baron-owner" style="color: ${oppHex};">${opponent.name}</span>
                          <span class="baron-vp">${opponent.victoryPoints} VP</span>
                          <span class="baron-age">Age ${item.noble.age}</span>
                        </div>
                        <span class="propose-badge">Propose 💍</span>
                      </button>
                    `;
                    })
                    .join('')}
                </div>
              `
                  : `<div class="none-text">No opponent Barons currently on the board.</div>`
              }
            </div>
          `
              : `
            <div class="waiting-box">
              Waiting for Player ${activePlayerId + 1} (${activePlayer?.color.toUpperCase()}) to choose between marriage proposal and convent...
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
