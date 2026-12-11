import test from 'node:test';
import assert from 'node:assert/strict';

import { GameEventBus } from '../js/events.js';
import { LudoEngine } from '../js/engine.js';
import {
  DiceConfig,
  DiceService,
  createPlayerDiceState,
  normalizeWeights,
  secureRandomFloat,
  secureRandomInt,
  weightedRandom,
} from '../js/dice.js';

const approx = (actual, expected, epsilon = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `expected ${expected}, got ${actual}`
  );
};

function makePlayer(overrides = {}) {
  return {
    index: 0,
    color: 'red',
    type: 'human',
    finished: false,
    captures: 0,
    timesCaptured: 0,
    tokens: Array.from({ length: 4 }, (_, slot) => ({
      id: `red_${slot}`,
      progress: -1,
    })),
    ...createPlayerDiceState(),
    ...overrides,
  };
}

function makeState(players) {
  return {
    players,
    currentTurnIndex: 0,
    phase: 'WAIT_ROLL',
    consecutiveSixes: players[0]?.consecutiveSixes || 0,
  };
}

const MOVE = { captures: [], toProgress: 1, fromProgress: 0 };

test('DiceConfig holds every requested limit', () => {
  const config = new DiceConfig();
  assert.equal(config.drySpellTurns, 12);
  assert.equal(config.drySpellSixChance, 0.4);
  assert.equal(config.maxConsecutiveSixes, 2);
  assert.equal(config.stuckAtHomeTurns, 3);
  assert.equal(config.stuckAtHomeSixChance, 0.35);
  assert.equal(config.stuckAtHomeLongTurns, 5);
  assert.equal(config.stuckAtHomeLongSixChance, 0.5);
  assert.equal(config.deadTurnLimit, 3);
  assert.equal(config.pityCapturedTokens, 3);
  assert.equal(config.pityMaxBoost, 0.15);
  assert.ok(config.diceAnimationMinMs >= 500);
  assert.ok(config.diceAnimationMaxMs <= 800);
});

test('normalizeWeights always totals 100%', () => {
  const equal = normalizeWeights([1, 1, 1, 1, 1, 1]);
  approx(equal.reduce((sum, value) => sum + value, 0), 1);
  equal.forEach((probability) => approx(probability, 1 / 6));

  const mixed = normalizeWeights([0, 2, 0, 3, 0, 5]);
  approx(mixed.reduce((sum, value) => sum + value, 0), 1);
  approx(mixed[1], 0.2);
  approx(mixed[3], 0.3);
  approx(mixed[5], 0.5);

  assert.throws(() => normalizeWeights([0, 0, 0]));
});

test('weightedRandom picks according to normalized weights', () => {
  assert.equal(weightedRandom([0, 0, 0, 0, 0, 5], () => 0.5), 6);
  assert.equal(weightedRandom([5, 0, 0, 0, 0, 0], () => 0.5), 1);
  assert.equal(weightedRandom([1, 1, 0, 0, 0, 0], () => 0.0), 1);
  assert.equal(weightedRandom([1, 1, 0, 0, 0, 0], () => 0.49), 1);
  assert.equal(weightedRandom([1, 1, 0, 0, 0, 0], () => 0.5), 2);
  assert.equal(weightedRandom([1, 1, 0, 0, 0, 0], () => 0.999), 2);
});

test('secure random helpers stay in range', () => {
  for (let i = 0; i < 100; i++) {
    const value = secureRandomInt(1, 6);
    assert.ok(value >= 1 && value <= 6);
    const float = secureRandomFloat();
    assert.ok(float >= 0 && float < 1);
  }
});

test('Dry spell raises 6 chance to 40% after 12 six-less turns', () => {
  const service = new DiceService();
  const player = makePlayer({ turnsWithoutSix: 12 });
  const probabilities = service.getProbabilities(player, makeState([player]), {
    getMoves: () => [],
  });
  approx(probabilities[5], 0.4);

  const almost = makePlayer({ turnsWithoutSix: 11 });
  const almostProbabilities = service.getProbabilities(almost, makeState([almost]), {
    getMoves: () => [],
  });
  approx(almostProbabilities[5], 1 / 6);

  // Resets on 6, increments on non-6.
  const state = makeState([player]);
  service.roll(player, state, { forcedValue: 5, getMoves: () => [MOVE] });
  assert.equal(player.turnsWithoutSix, 13);
  service.roll(player, state, { forcedValue: 6, getMoves: () => [MOVE] });
  assert.equal(player.turnsWithoutSix, 0);
});

test('Consecutive sixes: third roll is 1-5 and does not cancel the turn', () => {
  const service = new DiceService(new DiceConfig(), {
    randomFloat: () => 0.999,
    randomInt: () => 0,
  });
  const player = makePlayer();
  const state = makeState([player]);

  assert.equal(service.roll(player, state, { getMoves: () => [MOVE] }), 6);
  assert.equal(player.consecutiveSixes, 1);
  assert.equal(service.roll(player, state, { getMoves: () => [MOVE] }), 6);
  assert.equal(player.consecutiveSixes, 2);

  const probabilities = service.getProbabilities(player, state, {
    getMoves: () => [MOVE],
  });
  assert.equal(probabilities[5], 0);

  const third = service.roll(player, state, { getMoves: () => [MOVE] });
  assert.ok(third >= 1 && third <= 5, `expected 1..5, got ${third}`);
  assert.equal(player.consecutiveSixes, 0);

  // Forced 6 is also clamped to 5 while the rule is active.
  player.consecutiveSixes = 2;
  assert.equal(
    service.roll(player, state, { forcedValue: 6, getMoves: () => [MOVE] }),
    5
  );
  assert.equal(player.consecutiveSixes, 0);
});

test('Stuck at home raises 6 chance after 3 and 5 turns and resets when a token opens', () => {
  const service = new DiceService();
  const player = makePlayer({ turnsStuckAtHome: 3 });
  const state = makeState([player]);

  approx(
    service.getProbabilities(player, state, { getMoves: () => [] })[5],
    0.35
  );

  player.turnsStuckAtHome = 5;
  approx(
    service.getProbabilities(player, state, { getMoves: () => [] })[5],
    0.5
  );

  service.onTokenOpened(player);
  assert.equal(player.turnsStuckAtHome, 0);

  // Once a token is out, rolls keep the counter at zero.
  player.turnsStuckAtHome = 4;
  player.tokens[0].progress = 0;
  service.roll(player, state, { forcedValue: 3, getMoves: () => [MOVE] });
  assert.equal(player.turnsStuckAtHome, 0);
});

test('Dead-turn limit forces the next roll to be movable after 3 dead rolls', () => {
  const service = new DiceService(new DiceConfig(), {
    randomInt: () => 0,
    randomFloat: () => 0.999,
  });
  const player = makePlayer({ deadTurns: 3 });
  const state = makeState([player]);

  const getMoves = (value) =>
    value === 2 || value === 5 ? [{ ...MOVE, toProgress: value }] : [];

  const value = service.roll(player, state, { getMoves });
  assert.ok(value === 2 || value === 5, `expected movable value, got ${value}`);
  assert.equal(player.deadTurns, 0);
});

test('Three dead rolls in a row arm the dead-turn protection', () => {
  const service = new DiceService(new DiceConfig(), {
    randomInt: () => 0,
    randomFloat: () => 0,
  });
  const player = makePlayer();
  const state = makeState([player]);

  for (let i = 0; i < 3; i++) {
    service.roll(player, state, { forcedValue: 1, getMoves: () => [] });
  }
  assert.equal(player.deadTurns, 3);

  const value = service.roll(player, state, {
    getMoves: (candidate) =>
      candidate === 4 ? [{ ...MOVE, toProgress: 4 }] : [],
  });
  assert.equal(value, 4);
  assert.equal(player.deadTurns, 0);
});

test('Pity timer boosts capture/safe values by at most 15 percentage points', () => {
  const service = new DiceService();
  const player = makePlayer({ timesCaptured: 3 });
  const state = makeState([player]);

  const getMoves = (value) =>
    value === 4 ? [{ captures: ['green_0'], toProgress: 20, fromProgress: 16 }] : [];

  const boosted = service.getProbabilities(player, state, {
    getMoves,
    getTrackIndex: () => 99,
  });
  approx(boosted[3], 1 / 6 + 0.15);
  approx(boosted.reduce((sum, value) => sum + value, 0), 1);

  const notYet = makePlayer({ timesCaptured: 2 });
  const normal = service.getProbabilities(notYet, makeState([notYet]), {
    getMoves,
    getTrackIndex: () => 99,
  });
  approx(normal[3], 1 / 6);
});

test('Comeback gives a small 6 boost only to the player far behind', () => {
  const service = new DiceService();
  const behind = makePlayer({ index: 0, color: 'red' });
  const leader = makePlayer({
    index: 1,
    color: 'green',
    tokens: Array.from({ length: 4 }, (_, slot) => ({
      id: `green_${slot}`,
      progress: 20,
    })),
  });
  const state = makeState([behind, leader]);

  const behindProbabilities = service.getProbabilities(behind, state, {
    getMoves: () => [],
  });
  approx(behindProbabilities[5], 1 / 6 + 0.05);

  const leaderProbabilities = service.getProbabilities(leader, state, {
    getMoves: () => [],
  });
  approx(leaderProbabilities[5], 1 / 6);
});

test('Dice stats are part of player state and survive serialize/hydrate', () => {
  const bus = new GameEventBus();
  const engine = new LudoEngine(bus);
  engine.initMatch([
    { name: 'Ali', type: 'human' },
    { name: 'Bot', type: 'ai' },
  ]);

  const player = engine.state.players[0];
  assert.equal(player.turnsWithoutSix, 0);
  assert.equal(player.consecutiveSixes, 0);
  assert.equal(player.turnsStuckAtHome, 0);
  assert.equal(player.deadTurns, 0);

  player.turnsWithoutSix = 7;
  player.consecutiveSixes = 1;
  player.turnsStuckAtHome = 4;
  player.deadTurns = 2;

  const saved = engine.serialize();
  const restored = new LudoEngine(bus);
  restored.hydrate(saved);
  const restoredPlayer = restored.state.players[0];

  assert.equal(restoredPlayer.turnsWithoutSix, 7);
  assert.equal(restoredPlayer.consecutiveSixes, 1);
  assert.equal(restoredPlayer.turnsStuckAtHome, 4);
  assert.equal(restoredPlayer.deadTurns, 2);

  // Older save files without dice fields get safe defaults.
  delete saved.players[0].turnsWithoutSix;
  delete saved.players[0].consecutiveSixes;
  delete saved.players[0].turnsStuckAtHome;
  delete saved.players[0].deadTurns;
  const migrated = new LudoEngine(bus);
  migrated.hydrate(saved);
  assert.equal(migrated.state.players[0].turnsWithoutSix, 0);
  assert.equal(migrated.state.players[0].consecutiveSixes, 0);
  assert.equal(migrated.state.players[0].turnsStuckAtHome, 0);
  assert.equal(migrated.state.players[0].deadTurns, 0);
});

test('Engine delegates rolling to DiceService and syncs per-player stats', () => {
  const bus = new GameEventBus();
  let observedPlayer = null;
  const fakeService = {
    config: new DiceConfig(),
    roll(player, state, options) {
      observedPlayer = player;
      assert.equal(state.players[0], player);
      assert.equal(typeof options.getMoves, 'function');
      player.consecutiveSixes += 1;
      return 6;
    },
    onTokenOpened() {},
  };

  const engine = new LudoEngine(bus, fakeService);
  engine.initMatch([
    { name: 'Ali', type: 'human' },
    { name: 'Bot', type: 'ai' },
  ]);

  const result = engine.rollDice();
  assert.equal(result.value, 6);
  assert.equal(observedPlayer, engine.state.players[0]);
  assert.equal(engine.state.players[0].consecutiveSixes, 1);
  assert.equal(engine.state.consecutiveSixes, 1);
});
