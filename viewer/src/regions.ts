import regionsJson from '../pic153824-regions.json';
import type { BoardRegionsFile, ElectorateId, RegionData } from './types.js';

const fileData = regionsJson as unknown as BoardRegionsFile;

export const BOARD_WIDTH = fileData.board.width || 946;
export const BOARD_HEIGHT = fileData.board.height || 653;

export const REGIONS: RegionData[] = fileData.regions;

const regionMap = new Map<string, RegionData>();
for (const region of REGIONS) {
  regionMap.set(region.id, region);
}

export function getRegionById(id: string): RegionData | undefined {
  return regionMap.get(id);
}

export function getThroneRegion(): RegionData | undefined {
  return regionMap.get('throne');
}

export function getSpaceRegion(
  electorateId: ElectorateId,
  spaceType: 'elector' | 'privilege' | 'aristocrat' | 'city' | 'castle',
  spaceIndex = 0
): RegionData | undefined {
  if (spaceType === 'elector') {
    return regionMap.get(`${electorateId}-elector`);
  }
  if (spaceType === 'privilege') {
    return regionMap.get(`${electorateId}-privilege`);
  }
  if (spaceType === 'aristocrat') {
    return regionMap.get(`${electorateId}-aristocrat-${spaceIndex + 1}`);
  }
  if (spaceType === 'city') {
    return regionMap.get(`${electorateId}-city-${spaceIndex + 1}`);
  }
  if (spaceType === 'castle') {
    return regionMap.get(`${electorateId}-castle-${spaceIndex + 1}`);
  }
  return undefined;
}

export interface ElectorateRegionGroup {
  elector?: RegionData;
  privilege?: RegionData;
  aristocrats: RegionData[];
  cities: RegionData[];
  castles: RegionData[];
}

export function getElectorateRegions(electorateId: ElectorateId): ElectorateRegionGroup {
  const result: ElectorateRegionGroup = {
    aristocrats: [],
    cities: [],
    castles: []
  };

  result.elector = regionMap.get(`${electorateId}-elector`);
  result.privilege = regionMap.get(`${electorateId}-privilege`);

  for (let i = 1; i <= 6; i++) {
    const reg = regionMap.get(`${electorateId}-aristocrat-${i}`);
    if (reg) result.aristocrats.push(reg);
  }
  for (let i = 1; i <= 4; i++) {
    const reg = regionMap.get(`${electorateId}-city-${i}`);
    if (reg) result.cities.push(reg);
  }
  for (let i = 1; i <= 3; i++) {
    const reg = regionMap.get(`${electorateId}-castle-${i}`);
    if (reg) result.castles.push(reg);
  }

  return result;
}
