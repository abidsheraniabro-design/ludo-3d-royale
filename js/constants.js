// Board geometry, dark Ludo King color palette, safe zones, token styles, and titles

export const COLORS = ['blue', 'red', 'green', 'yellow'];

export const COLOR_META = {
  red: {
    name: 'Red',
    hex: '#c62828',
    darkHex: '#7f1414',
    lightHex: '#ef5350',
    startIndex: 0,
    corner: 'top-left',
    yardCenter: { col: 2.5, row: 2.5 },
    baseSlots: [
      { col: 1.5, row: 1.5 },
      { col: 3.5, row: 1.5 },
      { col: 1.5, row: 3.5 },
      { col: 3.5, row: 3.5 },
    ],
    homeStretch: [
      { col: 1, row: 7 },
      { col: 2, row: 7 },
      { col: 3, row: 7 },
      { col: 4, row: 7 },
      { col: 5, row: 7 },
    ],
    homeFinish: { col: 6.22, row: 7 },
  },
  green: {
    name: 'Green',
    hex: '#1b7a37',
    darkHex: '#0e4d21',
    lightHex: '#43a047',
    startIndex: 13,
    corner: 'top-right',
    yardCenter: { col: 11.5, row: 2.5 },
    baseSlots: [
      { col: 10.5, row: 1.5 },
      { col: 12.5, row: 1.5 },
      { col: 10.5, row: 3.5 },
      { col: 12.5, row: 3.5 },
    ],
    homeStretch: [
      { col: 7, row: 1 },
      { col: 7, row: 2 },
      { col: 7, row: 3 },
      { col: 7, row: 4 },
      { col: 7, row: 5 },
    ],
    homeFinish: { col: 7, row: 6.22 },
  },
  yellow: {
    name: 'Yellow',
    hex: '#d99b00',
    darkHex: '#8c6200',
    lightHex: '#ffca28',
    startIndex: 26,
    corner: 'bottom-right',
    yardCenter: { col: 11.5, row: 11.5 },
    baseSlots: [
      { col: 10.5, row: 10.5 },
      { col: 12.5, row: 10.5 },
      { col: 10.5, row: 12.5 },
      { col: 12.5, row: 12.5 },
    ],
    homeStretch: [
      { col: 13, row: 7 },
      { col: 12, row: 7 },
      { col: 11, row: 7 },
      { col: 10, row: 7 },
      { col: 9, row: 7 },
    ],
    homeFinish: { col: 7.78, row: 7 },
  },
  blue: {
    name: 'Blue',
    hex: '#1557b0',
    darkHex: '#0b3570',
    lightHex: '#2979ff',
    startIndex: 39,
    corner: 'bottom-left',
    yardCenter: { col: 2.5, row: 11.5 },
    baseSlots: [
      { col: 1.5, row: 10.5 },
      { col: 3.5, row: 10.5 },
      { col: 1.5, row: 12.5 },
      { col: 3.5, row: 12.5 },
    ],
    homeStretch: [
      { col: 7, row: 13 },
      { col: 7, row: 12 },
      { col: 7, row: 11 },
      { col: 7, row: 10 },
      { col: 7, row: 9 },
    ],
    homeFinish: { col: 7, row: 7.78 },
  },
};

// 52-cell outer loop in clockwise order starting at Red Start (1, 6)
export const TRACK_CELLS = [
  { col: 1, row: 6 },
  { col: 2, row: 6 },
  { col: 3, row: 6 },
  { col: 4, row: 6 },
  { col: 5, row: 6 },
  { col: 6, row: 5 },
  { col: 6, row: 4 },
  { col: 6, row: 3 },
  { col: 6, row: 2 },
  { col: 6, row: 1 },
  { col: 6, row: 0 },
  { col: 7, row: 0 },
  { col: 8, row: 0 },
  { col: 8, row: 1 },
  { col: 8, row: 2 },
  { col: 8, row: 3 },
  { col: 8, row: 4 },
  { col: 8, row: 5 },
  { col: 9, row: 6 },
  { col: 10, row: 6 },
  { col: 11, row: 6 },
  { col: 12, row: 6 },
  { col: 13, row: 6 },
  { col: 14, row: 6 },
  { col: 14, row: 7 },
  { col: 14, row: 8 },
  { col: 13, row: 8 },
  { col: 12, row: 8 },
  { col: 11, row: 8 },
  { col: 10, row: 8 },
  { col: 9, row: 8 },
  { col: 8, row: 9 },
  { col: 8, row: 10 },
  { col: 8, row: 11 },
  { col: 8, row: 12 },
  { col: 8, row: 13 },
  { col: 8, row: 14 },
  { col: 7, row: 14 },
  { col: 6, row: 14 },
  { col: 6, row: 13 },
  { col: 6, row: 12 },
  { col: 6, row: 11 },
  { col: 6, row: 10 },
  { col: 6, row: 9 },
  { col: 5, row: 8 },
  { col: 4, row: 8 },
  { col: 3, row: 8 },
  { col: 2, row: 8 },
  { col: 1, row: 8 },
  { col: 0, row: 8 },
  { col: 0, row: 7 },
  { col: 0, row: 6 },
];

export const STAR_INDICES = new Set([8, 21, 34, 47]);
export const START_INDICES = new Set([0, 13, 26, 39]);
export const SAFE_INDICES = new Set([...START_INDICES, ...STAR_INDICES]);

// Ludo King seat layout: Player 1 starts at Bottom-Left (Blue), opposite corner is Green (Top-Right)
export const SEATS_BY_COUNT = {
  2: ['blue', 'green'],
  3: ['blue', 'red', 'green'],
  4: ['blue', 'red', 'green', 'yellow'],
};

export const TOKEN_STYLES = [
  { id: 'pin', label: 'Classic Pin' },
  { id: 'disc', label: 'Star Disc' },
  { id: 'crown', label: 'Royal Crown' },
  { id: 'gem', label: 'Diamond Gem' },
];

export const GLASSES_DURATION_MS = 25000;
export const TURN_DURATION_SEC = 25;

export const RANK_TITLES = {
  1: {
    rankLabel: '1st',
    rankIcon: '🥇',
    title: 'CONQUERER',
    subtitle: 'Diamond Title',
    badge: '💎',
    tier: 'diamond',
  },
  2: {
    rankLabel: '2nd',
    rankIcon: '🥈',
    title: 'KING',
    subtitle: 'Golden Title',
    badge: '👑',
    tier: 'gold',
  },
  3: {
    rankLabel: '3rd',
    rankIcon: '🥉',
    title: 'JUST WINNER',
    subtitle: 'Silver Title',
    badge: '🥈',
    tier: 'silver',
  },
  last: {
    rankLabel: 'Last',
    rankIcon: '❌',
    title: 'BEST OF LUCK BUDDY, NEXT TIME',
    subtitle: 'Encouraging Badge',
    badge: '💪',
    tier: 'encouraging',
  },
};

export function getTitleForRank(rankNumber, totalPlayers) {
  if (rankNumber === totalPlayers) {
    return RANK_TITLES.last;
  }
  return RANK_TITLES[rankNumber] || RANK_TITLES.last;
}
