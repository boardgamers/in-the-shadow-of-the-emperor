export interface TutorialSectionMeta {
  id: 'basics' | 'intrigue';
  title: string;
  description: string;
}

export type TutorialChapterId =
  | 'actions-and-power'
  | 'knights-and-privileges'
  | 'cities-and-income'
  | 'aging-and-doctor'
  | 'descendants-and-marriage'
  | 'imperial-election';

export interface TutorialChapterMeta {
  id: TutorialChapterId;
  version: number;
  title: string;
  description: string;
  section: TutorialSectionMeta['id'];
}

export const TUTORIAL_SECTIONS: TutorialSectionMeta[] = [
  {
    id: 'basics',
    title: 'Foundations of the Empire',
    description: 'Learn the seven Electorates, Power Points, action cards, knights, castles, and Electorate privileges.'
  },
  {
    id: 'intrigue',
    title: 'Dynasties, Aging & the Throne',
    description: 'Master aging, the Doctor, blue-vs-pink descendants, royal marriages, and Imperial elections.'
  }
];

export const TUTORIAL_CHAPTERS: TutorialChapterMeta[] = [
  {
    id: 'actions-and-power',
    version: 2,
    title: 'Actions & Power Points',
    description: 'Deploy a knight, build a city, win an Elector seat, and break a Phase V tie as Emperor.',
    section: 'basics'
  },
  {
    id: 'knights-and-privileges',
    version: 1,
    title: 'Knights, Castles & Privileges',
    description: 'Use free Electorate privileges, push rival knights, garrison castles, and deploy the Gray Eminence.',
    section: 'basics'
  },
  {
    id: 'cities-and-income',
    version: 1,
    title: 'Cities, Income & Taxes',
    description: 'Build your 3rd city for +2 VP, tax foreign cities as Elector, and collect full Phase I income.',
    section: 'basics'
  },
  {
    id: 'aging-and-doctor',
    version: 1,
    title: 'Aging & the Doctor',
    description: 'Protect your 45-year-old Electors from aging, eliminate a rival Elector with Doctor, and claim Mainz.',
    section: 'intrigue'
  },
  {
    id: 'descendants-and-marriage',
    version: 1,
    title: 'Sons, Daughters & Marriage',
    description: 'Compare blue and pink cards for Phase III descendants, place a Son, and arrange royal marriages.',
    section: 'intrigue'
  },
  {
    id: 'imperial-election',
    version: 2,
    title: 'The Imperial Election',
    description: 'Prepare election cards, challenge the Emperor as Rival, win the secret ballot, and claim the Emperor’s reward.',
    section: 'intrigue'
  }
];

export function isTutorialChapterId(id: string): id is TutorialChapterId {
  return TUTORIAL_CHAPTERS.some((chapter) => chapter.id === id);
}

export function getTutorialChapterMeta(id: TutorialChapterId): TutorialChapterMeta {
  return TUTORIAL_CHAPTERS.find((chapter) => chapter.id === id)!;
}
