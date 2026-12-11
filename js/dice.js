// Central dice rules for Sangat Ludo.
// All probabilities below are normalized, so the final 1-6 weights always total 100%.

import { SAFE_INDICES } from './constants.js';

export class DiceConfig {
  constructor(overrides = {}) {
    Object.assign(
      this,
      {
        baseSixChance: 1 / 6,

        // 1. Dry spell
        drySpellTurns: 12,
        drySpellSixChance: 0.4,

        // 2. Consecutive sixes
        maxConsecutiveSixes: 2,

        // 3. Stuck at home
        stuckAtHomeTurns: 3,
        stuckAtHomeSixChance: 0.35,
        stuckAtHomeLongTurns: 5,
        stuckAtHomeLongSixChance: 0.5,

        // 4. Dead-turn protection
        deadTurnLimit: 3,

        // 5. Pity timer (3+ of your tokens cut)
        pityCapturedTokens: 3,
        pityMaxBoost: 0.15,

        // 6. Comeback (only for players far behind)
        comebackProgressGap: 20,
        comebackSixBoost: 0.05,

        // Safety cap for stacked six bonuses
        maxSixChance: 0.55,

        // Tap-to-roll animation window
        diceAnimationMinMs: 500,
        diceAnimationMaxMs: 800,
      },
      overrides
    );
  }
}

export function createPlayerDiceState() {
  return {
    turnsWithoutSix: 0,
    consecutiveSixes: 0,
    turnsStuckAtHome: 0,
    deadTurns: 0,
  };
}

export function ensurePlayerDiceState(player) {
  if (!player) return null;
  const safeInt = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

  player.turnsWithoutSix = safeInt(player.turnsWithoutSix);
  player.consecutiveSixes = safeInt(player.consecutiveSixes);
  player.turnsStuckAtHome = safeInt(player.turnsStuckAtHome);
  player.deadTurns = safeInt(player.deadTurns);
  return player;
}

/**
 * Normalize any positive weights so they sum to exactly 1 (100%).
 * @param {number[]} weights
 * @returns {number[]}
 */
export function normalizeWeights(weights) {
  if (!Array.isArray(weights) || weights.length === 0) {
    throw new Error('weights must be a non-empty array');
  }
  const sanitized = weights.map((weight) =>
    Number.isFinite(weight) && weight > 0 ? weight : 0
  );
  const total = sanitized.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) {
    throw new Error('weights must contain at least one positive value');
  }
  return sanitized.map((weight) => weight / total);
}

/**
 * Cryptographically secure integer in [min, max] (inclusive), without modulo bias.
 */
export function secureRandomInt(min, max) {
  const lo = Math.ceil(min);
  const hi = Math.floor(max);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) {
    throw new Error(`Invalid random range: ${min}..${max}`);
  }

  const range = hi - lo + 1;
  const cryptoObj = globalThis.crypto;

  // Very old WebViews may not expose crypto; keep the game playable there.
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    return lo + Math.floor(Math.random() * range);
  }

  const maxUint = 0x100000000;
  const limit = Math.floor(maxUint / range) * range;
  const buffer = new Uint32Array(1);
  let value;

  do {
    cryptoObj.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= limit);

  return lo + (value % range);
}

/**
 * Cryptographically secure float in [0, 1).
 */
export function secureRandomFloat() {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    return Math.random();
  }
  const buffer = new Uint32Array(1);
  cryptoObj.getRandomValues(buffer);
  return buffer[0] / 0x100000000;
}

/**
 * Pick a value from 1..N using normalized weights.
 * @param {number[]} weights weights for values 1..N
 * @param {() => number} random returns [0, 1)
 */
export function weightedRandom(weights, random = secureRandomFloat) {
  const probabilities = normalizeWeights(weights);
  let roll = Number(random());
  if (!Number.isFinite(roll)) roll = 0;
  roll = Math.min(Math.max(roll, 0), 0.9999999999999999);

  let cumulative = 0;
  for (let i = 0; i < probabilities.length; i++) {
    cumulative += probabilities[i];
    if (roll < cumulative) return i + 1;
  }

  // Floating-point fallback: return the last value with non-zero probability.
  for (let i = probabilities.length - 1; i >= 0; i--) {
    if (probabilities[i] > 0) return i + 1;
  }
  return 1;
}

export class DiceService {
  constructor(config = new DiceConfig(), options = {}) {
    this.config = config;
    this.randomInt = options.randomInt || secureRandomInt;
    this.randomFloat = options.randomFloat || secureRandomFloat;
  }

  _allowedValues(stats) {
    return stats.consecutiveSixes >= this.config.maxConsecutiveSixes
      ? [1, 2, 3, 4, 5]
      : [1, 2, 3, 4, 5, 6];
  }

  _progressScore(player) {
    if (!player || !Array.isArray(player.tokens)) return 0;
    return player.tokens.reduce(
      (sum, token) => sum + Math.max(0, Math.min(56, token.progress || 0)),
      0
    );
  }

  _isFarBehind(player, state) {
    if (!state || !Array.isArray(state.players)) return false;
    const rivals = state.players.filter((other) => other !== player && !other.finished);
    if (rivals.length === 0) return false;

    const myScore = this._progressScore(player);
    const bestRival = Math.max(...rivals.map((other) => this._progressScore(other)));
    return bestRival - myScore >= this.config.comebackProgressGap;
  }

  _isFavorableMove(player, move, options) {
    if (!move) return false;
    if (Array.isArray(move.captures) && move.captures.length > 0) return true;

    const toProgress = move.toProgress;
    if (toProgress >= 51 && toProgress <= 55) return true; // safe home stretch
    if (toProgress >= 0 && toProgress <= 50) {
      const trackIndex =
        typeof options.getTrackIndex === 'function'
          ? options.getTrackIndex(player.color, toProgress)
          : null;
      if (trackIndex != null) return SAFE_INDICES.has(trackIndex);
    }
    return false;
  }

  _buildProbabilities(player, state, stats, allowed, options) {
    const config = this.config;
    const weights = [0, 0, 0, 0, 0, 0];
    const sixAllowed = allowed.includes(6);

    let sixChance = 0;
    if (sixAllowed) {
      sixChance = config.baseSixChance;

      if (stats.turnsWithoutSix >= config.drySpellTurns) {
        sixChance = Math.max(sixChance, config.drySpellSixChance);
      }

      if (stats.turnsStuckAtHome >= config.stuckAtHomeLongTurns) {
        sixChance = Math.max(sixChance, config.stuckAtHomeLongSixChance);
      } else if (stats.turnsStuckAtHome >= config.stuckAtHomeTurns) {
        sixChance = Math.max(sixChance, config.stuckAtHomeSixChance);
      }

      if (this._isFarBehind(player, state)) {
        sixChance += config.comebackSixBoost;
      }
      sixChance = Math.min(sixChance, config.maxSixChance);
    }

    if (sixAllowed) {
      const otherChance = (1 - sixChance) / 5;
      for (let value = 1; value <= 5; value++) weights[value - 1] = otherChance;
      weights[5] = sixChance;
    } else {
      // Consecutive-six rule: only 1-5, split evenly.
      for (let value = 1; value <= 5; value++) weights[value - 1] = 1 / 5;
    }

    // Pity timer: raise capture/safe-zone numbers by at most +15 percentage points.
    if (
      player.timesCaptured >= config.pityCapturedTokens &&
      typeof options.getMoves === 'function'
    ) {
      const favorable = allowed.filter((value) =>
        (options.getMoves(value) || []).some((move) =>
          this._isFavorableMove(player, move, options)
        )
      );

      if (favorable.length > 0 && favorable.length < allowed.length) {
        const favorableMass = favorable.reduce((sum, value) => sum + weights[value - 1], 0);
        if (favorableMass > 0 && favorableMass < 1) {
          const targetMass = Math.min(1, favorableMass + config.pityMaxBoost);
          const favorableScale = targetMass / favorableMass;
          const otherScale = (1 - targetMass) / (1 - favorableMass);

          for (let value = 1; value <= 6; value++) {
            weights[value - 1] *= favorable.includes(value)
              ? favorableScale
              : otherScale;
          }
        }
      }
    }

    return normalizeWeights(weights);
  }

  /**
   * Probabilities [p1..p6] for the player's next roll (already normalized).
   */
  getProbabilities(player, state = null, options = {}) {
    const stats = ensurePlayerDiceState(player);
    if (!stats) throw new Error('player is required');
    const allowed = this._allowedValues(stats);
    return this._buildProbabilities(player, state, stats, allowed, options);
  }

  /**
   * Roll for one player. Mutates only that player's dice stats.
   *
   * @param {object} player
   * @param {object} state
   * @param {{forcedValue?: number, getMoves?: (value:number)=>Array, getTrackIndex?: Function}} options
   * @returns {number} value 1..6
   */
  roll(player, state, options = {}) {
    const stats = ensurePlayerDiceState(player);
    if (!stats) throw new Error('player is required');

    // Backward compatibility with older saved mirrors of this counter.
    if (state && Number.isFinite(state.consecutiveSixes)) {
      stats.consecutiveSixes = Math.max(stats.consecutiveSixes, state.consecutiveSixes);
    }

    const allowed = this._allowedValues(stats);
    const getMoves =
      typeof options.getMoves === 'function' ? options.getMoves : () => [];

    let value;
    if (options.forcedValue != null) {
      const forced = Math.max(1, Math.min(6, Math.floor(options.forcedValue)));
      value = allowed.includes(forced) ? forced : allowed[allowed.length - 1];
    } else if (stats.deadTurns >= this.config.deadTurnLimit) {
      const movable = allowed.filter((candidate) => getMoves(candidate).length > 0);

      if (movable.length > 0) {
        // Dead-turn protection: guarantee at least one legal move.
        value = movable[this.randomInt(0, movable.length - 1)];
      } else {
        const probabilities = this._buildProbabilities(
          player,
          state,
          stats,
          allowed,
          options
        );
        value = weightedRandom(probabilities, () => this.randomFloat());
      }
    } else {
      const probabilities = this._buildProbabilities(
        player,
        state,
        stats,
        allowed,
        options
      );
      value = weightedRandom(probabilities, () => this.randomFloat());
    }

    const moves = getMoves(value) || [];

    if (value === 6) {
      stats.turnsWithoutSix = 0;
      stats.consecutiveSixes += 1;
    } else {
      stats.turnsWithoutSix += 1;
      stats.consecutiveSixes = 0;
    }

    const hasTokenOut = Array.isArray(player.tokens)
      ? player.tokens.some((token) => token.progress >= 0)
      : false;
    stats.turnsStuckAtHome = hasTokenOut ? 0 : stats.turnsStuckAtHome + 1;

    stats.deadTurns = moves.length === 0 ? stats.deadTurns + 1 : 0;

    return value;
  }

  // Called by the engine when a token actually leaves home.
  onTokenOpened(player) {
    const stats = ensurePlayerDiceState(player);
    if (stats) stats.turnsStuckAtHome = 0;
  }
}
