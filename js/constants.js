// Board geometry, colors, safe zones, and end-game title definitions

export const COLORS = ['red', 'green', 'yellow', 'blue'];

export const COLOR_META = {
  red: {
    name: 'Red',
    hex: '#e53935',
    darkHex: '#9e1c1a',
    lightHex: '#ffcdd2',
    num: 0xe53935,
    darkNum: 0x9e1c1a,
    lightNum: 0xff8a80,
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
    homeFinish: { col: 6.18, row: 7 },
  },
  green: {
    name: 'Green',
    hex: '#2e9e44',
    darkHex: '#186327',
    lightHex: '#c8e6c9',
    num: 0x2e9e44,
    darkNum: 0x186327,
    lightNum: 0x81c784,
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
    homeFinish: { col: 7, row: 6.18 },
  },
  yellow: {
    name: 'Yellow',
    hex: '#f5b400',
    darkHex: '#a87800',
    lightHex: '#fff3b0',
    num: 0xf5b400,
    darkNum: 0xa87800,
    lightNum: 0xffe066,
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
    homeFinish: { col: 7.82, row: 7 },
  },
  blue: {
    name: 'Blue',
    hex: '#1e78e8',
    darkHex: '#0f4799',
    lightHex: '#bbdefb',
    num: 0x1e78e8,
    darkNum: 0x0f4799,
    lightNum: 0x64b5f6,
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
    homeFinish: { col: 7, row: 7.82 },
  },
};

// 52-cell outer loop in clockwise order starting at Red Start (1, 6)
export const TRACK_CELLS = [
  // 0..4: Red arm right
  { col: 1, row: 6 },
  { col: 2, row: 6 },
  { col: 3, row: 6 },
  { col: 4, row: 6 },
  { col: 5, row: 6 },
  // 5..10: Top arm up
  { col: 6, row: 5 },
  { col: 6, row: 4 },
  { col: 6, row: 3 },
  { col: 6, row: 2 },
  { col: 6, row: 1 },
  { col: 6, row: 0 },
  // 11: Top middle
  { col: 7, row: 0 },
  // 12..17: Top arm down (13 = Green Start)
  { col: 8, row: 0 },
  { col: 8, row: 1 },
  { col: 8, row: 2 },
  { col: 8, row: 3 },
  { col: 8, row: 4 },
  { col: 8, row: 5 },
  // 18..23: Right arm right
  { col: 9, row: 6 },
  { col: 10, row: 6 },
  { col: 11, row: 6 },
  { col: 12, row: 6 },
  { col: 13, row: 6 },
  { col: 14, row: 6 },
  // 24: Right middle
  { col: 14, row: 7 },
  // 25..30: Right arm left (26 = Yellow Start)
  { col: 14, row: 8 },
  { col: 13, row: 8 },
  { col: 12, row: 8 },
  { col: 11, row: 8 },
  { col: 10, row: 8 },
  { col: 9, row: 8 },
  // 31..36: Bottom arm down
  { col: 8, row: 9 },
  { col: 8, row: 10 },
  { col: 8, row: 11 },
  { col: 8, row: 12 },
  { col: 8, row: 13 },
  { col: 8, row: 14 },
  // 37: Bottom middle
  { col: 7, row: 14 },
  // 38..43: Bottom arm up (39 = Blue Start)
  { col: 6, row: 14 },
  { col: 6, row: 13 },
  { col: 6, row: 12 },
  { col: 6, row: 11 },
  { col: 6, row: 10 },
  { col: 6, row: 9 },
  // 44..49: Left arm left
  { col: 5, row: 8 },
  { col: 4, row: 8 },
  { col: 3, row: 8 },
  { col: 2, row: 8 },
  { col: 1, row: 8 },
  { col: 0, row: 8 },
  // 50: Left middle
  { col: 0, row: 7 },
  // 51: Left arm wrap before Red start
  { col: 0, row: 6 },
];

// 4 colored starts + 4 star cells are safe from capture
export const STAR_INDICES = new Set([8, 21, 34, 47]);
export const START_INDICES = new Set([0, 13, 26, 39]);
export const SAFE_INDICES = new Set([...START_INDICES, ...STAR_INDICES]);

// Active color seats by player count (2-player places opposite corners)
export const SEATS_BY_COUNT = {
  2: ['red', 'yellow'],
  3: ['red', 'green', 'yellow'],
  4: ['red', 'green', 'yellow', 'blue'],
};

export const GLASSES_DURATION_MS = 25000; // Exact 25 seconds for 😎 reaction
export const TURN_DURATION_SEC = 25;

// End-game ranks & titles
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
