export type {
  PlayerColor,
  LifeStage,
  AristocratSide,
  ElectorateId,
  ElectorateCategory,
  CardColor,
  ActionCardId,
  Aristocrat,
  Knight,
  City,
  ElectorateState,
  PlayerState,
  GamePhase,
  GameLogItem,
  PendingDecision,
  GameData,
  Move
} from '../../engine/src/types.js';

export interface RegionSlot {
  id: string;
  x: number;
  y: number;
  label: string;
  type: string;
}

export interface RegionData {
  id: string;
  name: string;
  type: 'privilege' | 'elector' | 'aristocrat space' | 'city' | 'castle' | 'throne' | 'emperor action';
  color: string;
  centroid: { x: number; y: number };
  points: [number, number][];
  slots?: RegionSlot[];
  notes?: string;
}

export interface BoardRegionsFile {
  version: string;
  generatedFor: string;
  board: {
    image: string;
    width: number;
    height: number;
  };
  regions: RegionData[];
}
