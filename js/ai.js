import { SAFE_INDICES } from './constants.js';
import { getTrackIndex } from './engine.js';

function countThreatsAt(state, myColor, trackIdx) {
  if (trackIdx === null || SAFE_INDICES.has(trackIdx)) return 0;
  let threats = 0;
  for (const player of state.players) {
    if (player.color === myColor || player.finished) continue;
    for (const tok of player.tokens) {
      if (tok.progress >= 0 && tok.progress <= 50) {
        const oppIdx = getTrackIndex(tok.color, tok.progress);
        const dist = (trackIdx - oppIdx + 52) % 52;
        if (dist >= 1 && dist <= 6) {
          // Only a threat if opponent doesn't turn into their home stretch before reaching trackIdx
          if (tok.progress + dist <= 50) {
            threats += 1;
          }
        }
      }
    }
  }
  return threats;
}

export function scoreMove(state, playerIndex, move, difficulty = 'hard') {
  const player = state.players[playerIndex];
  const color = player.color;

  if (difficulty === 'easy') {
    let s = Math.random() * 25;
    if (move.isFinish) s += 18;
    if (move.captures.length > 0) s += 15;
    if (move.isOpen) s += 10;
    return s;
  }

  let score = 0;

  // 1. Capture opponents
  if (move.captures.length > 0) {
    let victimValue = 0;
    for (const vid of move.captures) {
      for (const p of state.players) {
        const vt = p.tokens.find((t) => t.id === vid);
        if (vt) victimValue += 80 + vt.progress * 1.4;
      }
    }
    score += difficulty === 'hard' ? victimValue * 1.3 : victimValue;
  }

  // 2. Reaching center Home
  if (move.isFinish) {
    score += 130;
  }

  // 3. Entering safe Home Stretch
  if (move.fromProgress <= 50 && move.toProgress >= 51 && move.toProgress < 56) {
    score += 85;
  } else if (move.toProgress >= 51 && move.toProgress < 56) {
    score += 32;
  }

  // 4. Opening a token from home base
  if (move.isOpen) {
    const activeCount = player.tokens.filter((t) => t.progress >= 0 && t.progress < 56).length;
    score += activeCount === 0 ? 110 : 55;
  }

  const fromIdx = getTrackIndex(color, move.fromProgress);
  const toIdx = getTrackIndex(color, move.toProgress);
  const fromSafe = fromIdx !== null && SAFE_INDICES.has(fromIdx);
  const toSafe = toIdx !== null && SAFE_INDICES.has(toIdx);

  // 5. Safe cell bonus
  if (toSafe) {
    score += 42;
  }

  // 6. Tactical threat analysis (stronger in Hard)
  const threatWeight = difficulty === 'hard' ? 1.0 : 0.45;
  const threatsBefore = fromIdx !== null ? countThreatsAt(state, color, fromIdx) : 0;
  const threatsAfter = toIdx !== null ? countThreatsAt(state, color, toIdx) : 0;

  if (threatsBefore > 0 && threatsAfter === 0) {
    score += (48 + move.fromProgress * 0.6) * threatWeight;
  } else if (threatsAfter > threatsBefore) {
    score -= (35 + move.toProgress * 0.5) * threatWeight;
  }

  // Avoid leaving a safe cell unless capturing or entering home stretch
  if (fromSafe && !toSafe && move.captures.length === 0 && move.toProgress <= 50) {
    score -= (threatsAfter > 0 ? 34 : 12) * threatWeight;
  }

  // 7. Prefer advancing tokens further along the board (or stacking with own token on safe/track)
  score += Math.max(0, move.toProgress) * 0.55;

  // Slight tie-breaker jitter for medium
  if (difficulty === 'medium') {
    score += Math.random() * 8;
  }

  return score;
}

export function chooseBestMove(state, playerIndex, difficulty = 'medium') {
  const moves = state.validMoves;
  if (!moves || moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  let bestMove = moves[0];
  let bestScore = -Infinity;

  for (const move of moves) {
    const s = scoreMove(state, playerIndex, move, difficulty);
    if (s > bestScore) {
      bestScore = s;
      bestMove = move;
    }
  }
  return bestMove;
}

export function getHintMove(state, playerIndex) {
  return chooseBestMove(state, playerIndex, 'hard');
}
