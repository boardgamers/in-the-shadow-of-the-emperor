import { t } from './i18n.js';
import type { MessageKey } from './locales/en.js';
import type { ActionCardId, ElectorateId, GamePhase, PlayerColor } from './types.js';

export const PLAYER_HEX: Record<PlayerColor, string> = {
  red: '#e11d48',
  blue: '#2563eb',
  yellow: '#eab308',
  green: '#16a34a'
};

export const PLAYER_BG_TINT: Record<PlayerColor, string> = {
  red: 'rgba(225, 29, 72, 0.15)',
  blue: 'rgba(37, 99, 235, 0.15)',
  yellow: 'rgba(234, 179, 8, 0.15)',
  green: 'rgba(22, 163, 74, 0.15)'
};

export function getColorName(color: PlayerColor): string {
  return t(`common.color.${color}` as MessageKey);
}

export function getElectorateName(id: ElectorateId): string {
  return t(`electorate.${id}.full` as MessageKey);
}

export function getElectorateShortName(id: ElectorateId): string {
  return t(`electorate.${id}.short` as MessageKey);
}

export function getPrivilegeDescription(id: ElectorateId): string {
  return t(`privilege.${id}` as MessageKey);
}

export interface CardUIDefinition {
  id: ActionCardId;
  name: string;
  cost: number;
  color: 'blue' | 'pink' | 'neutral';
  colorLabel: string;
  description: string;
  tooltip: string;
}

const CARD_STATIC_META: Record<ActionCardId, { cost: number; color: 'blue' | 'pink' | 'neutral' }> = {
  rival: { cost: 0, color: 'neutral' },
  doctor: { cost: 1, color: 'blue' },
  move: { cost: 1, color: 'blue' },
  pope: { cost: 1, color: 'blue' },
  church_influence: { cost: 2, color: 'blue' },
  excommunication: { cost: 1, color: 'blue' },
  indulgence: { cost: 2, color: 'blue' },
  permit: { cost: 3, color: 'pink' },
  ordinance: { cost: 4, color: 'pink' },
  promotion: { cost: 2, color: 'pink' },
  foreign_kings_daughter: { cost: 2, color: 'pink' },
  knight: { cost: 1, color: 'neutral' },
  gray_eminence: { cost: 0, color: 'pink' }
};

export function getCardColor(id: ActionCardId): 'blue' | 'pink' | 'neutral' {
  return CARD_STATIC_META[id]?.color ?? 'neutral';
}

export function getCardUIData(id: ActionCardId): CardUIDefinition {
  const meta = CARD_STATIC_META[id];
  return {
    id,
    cost: meta.cost,
    color: meta.color,
    colorLabel: t(`card.color.${meta.color}` as MessageKey),
    name: t(`card.${id}.name` as MessageKey),
    description: t(`card.${id}.desc` as MessageKey),
    tooltip: t(`card.${id}.tooltip` as MessageKey)
  };
}

const PHASE_SUMMARY_COUNTS: Partial<Record<GamePhase, number>> = {
  phase_1_income: 4,
  phase_2_aging: 3,
  phase_3_descendants: 4,
  phase_4_actions: 3,
  phase_5_new_electors: 3,
  phase_6_elect_emperor: 3,
  phase_7_emperor_action: 2,
  phase_8_end_of_round: 3
};

export function getPhaseSummary(phase: GamePhase): string[] {
  const count = PHASE_SUMMARY_COUNTS[phase] ?? 0;
  const items: string[] = [];
  for (let i = 1; i <= count; i++) {
    items.push(t(`phaseSummary.${phase}.${i}` as MessageKey));
  }
  return items;
}

const PHASE_ICONS: Record<GamePhase, string> = {
  setup: '⚙️',
  manual_setup: '⚙️',
  phase_1_income: '💰',
  phase_2_aging: '⏳',
  phase_3_descendants: '👶',
  phase_4_actions: '⚔️',
  phase_5_new_electors: '👑',
  phase_6_elect_emperor: '🗳️',
  phase_7_emperor_action: '🏛️',
  phase_8_end_of_round: '📜',
  game_ended: '🏆'
};

export function getPhaseTitle(phase: GamePhase): { title: string; subtitle: string; icon: string } {
  return {
    title: t(`phase.${phase}.title` as MessageKey),
    subtitle: t(`phase.${phase}.subtitle` as MessageKey),
    icon: PHASE_ICONS[phase] ?? '🎲'
  };
}
