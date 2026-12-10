import test from 'node:test';
import assert from 'node:assert/strict';

import { GameEventBus } from '../js/events.js';
import { LudoEngine, getTrackIndex, getTokenBoardCoord } from '../js/engine.js';
import { chooseBestMove } from '../js/ai.js';
import { SAFE_INDICES, TRACK_CELLS, getTitleForRank } from '../js/constants.js';

test('Board track has 52 unique cells and valid safe zones', () => {
  assert.equal(TRACK_CELLS.length, 52);
  const keys = new Set(TRACK_CELLS.map((c) => `${c.col},${c.row}`));
  assert.equal(keys.size, 52);
  assert.equal(SAFE_INDICES.size, 8);
});

test('Empty Name Rule keeps tokenLabel empty when skipped or blank', () => {
  const bus = new GameEventBus();
  const engine = new LudoEngine(bus);
  engine.initMatch([
    { name: '', type: 'human' },
    { name: '  Ali  ', type: 'human' },
  ]);

  assert.equal(engine.state.players[0].tokenLabel, '');
  assert.equal(engine.state.players[1].tokenLabel, 'Ali');
});

test('Opening token requires rolling a 6 and grants bonus turn', () => {
  const bus = new GameEventBus();
  const engine = new LudoEngine(bus);
  engine.initMatch([
    { name: 'Ali', type: 'human' },
    { name: 'Bot', type: 'ai' },
  ]);

  const r1 = engine.rollDice(4);
  assert.equal(r1.validMoves.length, 0);
  assert.equal(engine.state.currentTurnIndex, 1);

  const r2 = engine.rollDice(6);
  assert.equal(r2.validMoves.length, 4);
  const m2 = engine.moveToken(r2.validMoves[0].tokenId);
  assert.equal(m2.bonusTurn, true);
  assert.equal(engine.state.currentTurnIndex, 1);
  assert.equal(engine.getTokenById(r2.validMoves[0].tokenId).progress, 0);
});

test('Quick mode starts with 2 tokens and 1 already open on Start cell', () => {
  const bus = new GameEventBus();
  const engine = new LudoEngine(bus);
  engine.initMatch(
    [
      { name: 'P1', type: 'human' },
      { name: 'P2', type: 'ai' },
    ],
    { mode: 'quick' }
  );

  assert.equal(engine.state.players[0].tokens.length, 2);
  assert.equal(engine.state.players[0].tokens[0].progress, 0);
  assert.equal(engine.state.players[0].tokens[1].progress, -1);

  const roll = engine.rollDice(3);
  assert.equal(roll.validMoves.length, 1);
  assert.equal(roll.validMoves[0].toProgress, 3);
});

test('Modified 6 Rule: after two consecutive 6s, third roll excludes 6 (1..5) and keeps turn', () => {
  const bus = new GameEventBus();
  const engine = new LudoEngine(bus);
  engine.initMatch([
    { name: 'P1', type: 'human' },
    { name: 'P2', type: 'human' },
  ]);

  const r1 = engine.rollDice(6);
  engine.moveToken(r1.validMoves[0].tokenId);
  assert.equal(engine.state.consecutiveSixes, 1);

  const r2 = engine.rollDice(6);
  engine.moveToken(r2.validMoves[1].tokenId);
  assert.equal(engine.state.consecutiveSixes, 2);
  assert.equal(engine.state.currentTurnIndex, 0);

  // Even over many random trials, 3rd roll when consecutiveSixes === 2 never produces 6 and keeps phase WAIT_MOVE
  for (let trial = 0; trial < 30; trial++) {
    engine.state.phase = 'WAIT_ROLL';
    engine.state.consecutiveSixes = 2;
    const r3 = engine.rollDice();
    assert.ok(r3.value >= 1 && r3.value <= 5, `Expected 1..5, got ${r3.value}`);
    assert.equal(engine.state.phase, 'WAIT_MOVE');
    assert.equal(engine.state.currentTurnIndex, 0);
  }
});

test('Capture on non-safe cell emits onCapture and resets victim token, while safe cell blocks capture', () => {
  const bus = new GameEventBus();
  const engine = new LudoEngine(bus);
  const captureEvents = [];
  bus.on('onCapture', (d) => captureEvents.push(d));

  engine.initMatch([
    { name: 'Attacker', type: 'human', color: 'red' },
    { name: 'Victim', type: 'human', color: 'yellow' },
  ]);

  const victimToken = engine.state.players[1].tokens[0];
  victimToken.progress = 2;
  const victimTrackIdx = getTrackIndex('yellow', 2);
  assert.equal(SAFE_INDICES.has(victimTrackIdx), false);

  const attackerToken = engine.state.players[0].tokens[0];
  attackerToken.progress = 25;
  const roll = engine.rollDice(3);
  const moveRes = engine.moveToken(roll.validMoves[0].tokenId);

  assert.equal(captureEvents.length, 1);
  assert.equal(captureEvents[0].capturerName, 'Attacker');
  assert.equal(captureEvents[0].victimName, 'Victim');
  assert.equal(victimToken.progress, -1);
  assert.equal(moveRes.bonusTurn, true);

  victimToken.progress = 8;
  attackerToken.progress = 31;
  const rollSafe = engine.rollDice(3);
  engine.moveToken(rollSafe.validMoves[0].tokenId);
  assert.equal(captureEvents.length, 1);
  assert.equal(victimToken.progress, 8);
});

test('Hard AI prioritizes capturing opponent over passive move', () => {
  const bus = new GameEventBus();
  const engine = new LudoEngine(bus);
  engine.initMatch([
    { name: 'Bot', type: 'ai', difficulty: 'hard', color: 'red' },
    { name: 'Opp', type: 'human', color: 'yellow' },
  ]);

  const botTokA = engine.state.players[0].tokens[0];
  const botTokB = engine.state.players[0].tokens[1];
  const oppTok = engine.state.players[1].tokens[0];

  botTokA.progress = 24;
  botTokB.progress = 5;
  oppTok.progress = 2;

  engine.rollDice(4);
  const best = chooseBestMove(engine.state, 0, 'hard');
  assert.equal(best.tokenId, botTokA.id);
});

test('End-game podium ranks and titles match specification', () => {
  assert.equal(getTitleForRank(1, 4).title, 'CONQUERER');
  assert.equal(getTitleForRank(1, 4).badge, '💎');
  assert.equal(getTitleForRank(2, 4).title, 'KING');
  assert.equal(getTitleForRank(2, 4).badge, '👑');
  assert.equal(getTitleForRank(3, 4).title, 'JUST WINNER');
  assert.equal(getTitleForRank(3, 4).badge, '🥈');
  assert.equal(getTitleForRank(4, 4).title, 'BEST OF LUCK BUDDY, NEXT TIME');
  assert.equal(getTitleForRank(4, 4).badge, '💪');

  assert.equal(getTitleForRank(1, 2).title, 'CONQUERER');
  assert.equal(getTitleForRank(2, 2).title, 'BEST OF LUCK BUDDY, NEXT TIME');

  const bus = new GameEventBus();
  const engine = new LudoEngine(bus);
  let podiumRes = null;
  bus.on('onGameOver', ({ podium }) => {
    podiumRes = podium;
  });

  engine.initMatch([
    { name: 'Winner', type: 'human' },
    { name: 'Runner', type: 'human' },
  ]);

  const p0 = engine.state.players[0];
  p0.tokens[0].progress = 56;
  p0.tokens[1].progress = 56;
  p0.tokens[2].progress = 56;
  p0.tokens[3].progress = 54;

  const r = engine.rollDice(2);
  const m = engine.moveToken(r.validMoves[0].tokenId);
  assert.equal(m.gameOver, true);
  assert.equal(podiumRes.length, 2);
  assert.equal(podiumRes[0].name, 'Winner');
  assert.equal(podiumRes[0].title, 'CONQUERER');
  assert.equal(podiumRes[1].name, 'Runner');
  assert.equal(podiumRes[1].title, 'BEST OF LUCK BUDDY, NEXT TIME');

  const finishCoord = getTokenBoardCoord('blue', 56, 0);
  assert.ok(finishCoord && typeof finishCoord.col === 'number');
});
