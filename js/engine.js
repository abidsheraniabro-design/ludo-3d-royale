import {
  COLOR_META,
  SEATS_BY_COUNT,
  SAFE_INDICES,
  TRACK_CELLS,
  getTitleForRank,
} from './constants.js';
import {
  DiceService,
  createPlayerDiceState,
  ensurePlayerDiceState,
} from './dice.js';

export function getTrackIndex(color, progress) {
  if (progress < 0 || progress > 50) return null;
  return (COLOR_META[color].startIndex + progress) % 52;
}

export function getTokenBoardCoord(color, progress, slotIndex) {
  if (progress === -1) {
    return COLOR_META[color].baseSlots[slotIndex];
  }
  if (progress >= 0 && progress <= 50) {
    return TRACK_CELLS[getTrackIndex(color, progress)];
  }
  if (progress >= 51 && progress <= 55) {
    return COLOR_META[color].homeStretch[progress - 51];
  }
  return COLOR_META[color].homeFinish;
}

export class LudoEngine {
  constructor(eventBus, diceService = null) {
    this.events = eventBus;
    this.dice = diceService || new DiceService();
    this.state = null;
  }

  /**
   * Initialize a new match.
   * @param {Array<{name:string, type:'human'|'ai', difficulty?:'easy'|'medium'|'hard', color?:string}>} playerConfigs
   * @param {{mode?:'classic'|'quick'}} options
   */
  initMatch(playerConfigs, options = {}) {
    const mode = options.mode === 'quick' ? 'quick' : 'classic';
    const tokenSlots = mode === 'quick' ? [0, 1] : [0, 1, 2, 3];
    const count = Math.min(4, Math.max(2, playerConfigs.length));
    const seats = SEATS_BY_COUNT[count];

    const players = playerConfigs.slice(0, count).map((cfg, idx) => {
      const color = cfg.color && COLOR_META[cfg.color] ? cfg.color : seats[idx];
      const fallbackName = `Player ${idx + 1}`;
      const enteredName = (cfg.name || '').trim();
      return {
        index: idx,
        id: `p${idx}`,
        color,
        tokenLabel: enteredName, // Empty string when blank/skipped -> no floating label on token
        name: enteredName || fallbackName,
        type: cfg.type === 'ai' ? 'ai' : 'human',
        difficulty: cfg.difficulty || 'medium',
        finished: false,
        rank: null,
        captures: 0,
        timesCaptured: 0,
        ...createPlayerDiceState(),
        tokens: tokenSlots.map((slot) => ({
          id: `${color}_${slot}`,
          playerIndex: idx,
          color,
          slot,
          progress: mode === 'quick' && slot === 0 ? 0 : -1,
        })),
      };
    });

    this.state = {
      matchId: `ludo_${Date.now()}`,
      mode,
      playerCount: count,
      players,
      currentTurnIndex: 0,
      phase: 'WAIT_ROLL', // WAIT_ROLL | WAIT_MOVE | ANIMATING | GAME_OVER
      diceValue: null,
      consecutiveSixes: 0,
      validMoves: [], // array of { tokenId, fromProgress, toProgress, isOpen, isFinish, captures: [] }
      finishOrder: [], // array of playerIndex in order of finishing
      turnNumber: 1,
      moveHistory: [],
    };

    this.events.emit('onMatchStarted', { state: this.serialize() });
    this.events.emit('onTurnChanged', {
      playerIndex: this.state.currentTurnIndex,
      player: this.getCurrentPlayer(),
      turnNumber: this.state.turnNumber,
    });

    return this.state;
  }

  getCurrentPlayer() {
    if (!this.state) return null;
    return this.state.players[this.state.currentTurnIndex];
  }

  getAllTokens() {
    if (!this.state) return [];
    return this.state.players.flatMap((p) => p.tokens);
  }

  getTokenById(tokenId) {
    for (const p of this.state.players) {
      const t = p.tokens.find((tok) => tok.id === tokenId);
      if (t) return t;
    }
    return null;
  }

  getValidMoves(playerIndex = this.state.currentTurnIndex, diceValue = this.state.diceValue) {
    if (!this.state || diceValue == null) return [];
    const player = this.state.players[playerIndex];
    if (!player || player.finished) return [];

    const moves = [];
    for (const token of player.tokens) {
      if (token.progress === 56) continue;

      let toProgress = null;
      if (token.progress === -1) {
        if (diceValue === 6) toProgress = 0;
      } else if (token.progress + diceValue <= 56) {
        toProgress = token.progress + diceValue;
      }

      if (toProgress === null) continue;

      const captures = this._findCaptures(player.color, toProgress);
      moves.push({
        tokenId: token.id,
        slot: token.slot,
        fromProgress: token.progress,
        toProgress,
        isOpen: token.progress === -1 && toProgress === 0,
        isFinish: toProgress === 56,
        captures: captures.map((c) => c.id),
      });
    }
    return moves;
  }

  _findCaptures(moverColor, toProgress) {
    if (toProgress < 0 || toProgress > 50) return [];
    const targetTrackIdx = getTrackIndex(moverColor, toProgress);
    if (SAFE_INDICES.has(targetTrackIdx)) return [];

    const captured = [];
    for (const player of this.state.players) {
      if (player.color === moverColor) continue;
      for (const tok of player.tokens) {
        if (tok.progress >= 0 && tok.progress <= 50) {
          if (getTrackIndex(tok.color, tok.progress) === targetTrackIdx) {
            captured.push(tok);
          }
        }
      }
    }
    return captured;
  }

  /**
   * Dispatch a serializable game action (multiplayer-ready).
   */
  dispatch(action) {
    if (!this.state) throw new Error('Match not initialized');
    switch (action.type) {
      case 'ROLL_DICE':
        return this.rollDice(action.value);
      case 'MOVE_TOKEN':
        return this.moveToken(action.tokenId);
      case 'FORCE_PASS_TURN':
        return this.forcePassTurn(action.reason || 'timeout');
      default:
        throw new Error(`Unknown action type: ${action.type}`);
    }
  }

  rollDice(forcedValue = null) {
    if (!this.state || this.state.phase !== 'WAIT_ROLL') {
      return null;
    }

    const player = this.getCurrentPlayer();
    if (!player) return null;

    // The per-player stats are the source of truth; keep the legacy mirror in sync.
    if (Number.isFinite(this.state.consecutiveSixes)) {
      player.consecutiveSixes = Math.max(
        player.consecutiveSixes || 0,
        this.state.consecutiveSixes
      );
    }
    const sixExcluded =
      (player.consecutiveSixes || 0) >= this.dice.config.maxConsecutiveSixes;

    const value = this.dice.roll(player, this.state, {
      forcedValue,
      getMoves: (candidate) => this.getValidMoves(player.index, candidate),
      getTrackIndex,
    });

    this.state.consecutiveSixes = player.consecutiveSixes;
    this.state.diceValue = value;

    const validMoves = this.getValidMoves(player.index, value);
    this.state.validMoves = validMoves;

    if (validMoves.length === 0) {
      this.events.emit('onDiceRolled', {
        playerIndex: player.index,
        player,
        value,
        consecutiveSixes: this.state.consecutiveSixes,
        sixExcluded,
        validMoves: [],
      });
      this._advanceTurn();
      return { value, validMoves: [] };
    }

    this.state.phase = 'WAIT_MOVE';
    this.events.emit('onDiceRolled', {
      playerIndex: player.index,
      player,
      value,
      consecutiveSixes: this.state.consecutiveSixes,
      sixExcluded,
      validMoves,
    });

    return { value, validMoves };
  }

  moveToken(tokenId) {
    if (!this.state || this.state.phase !== 'WAIT_MOVE') {
      return null;
    }

    const move = this.state.validMoves.find((m) => m.tokenId === tokenId);
    if (!move) return null;

    const token = this.getTokenById(tokenId);
    const player = this.state.players[token.playerIndex];
    const diceValue = this.state.diceValue;

    // Build step-by-step path for smooth hop animation
    const steps = [];
    if (move.isOpen) {
      steps.push(0);
    } else {
      for (let p = move.fromProgress + 1; p <= move.toProgress; p++) {
        steps.push(p);
      }
    }

    // Apply move to token state
    token.progress = move.toProgress;
    if (move.isOpen) this.dice.onTokenOpened(player);

    // Process captures
    const capturedTokens = this._findCaptures(player.color, move.toProgress);
    const captureDetails = [];

    for (const victimTok of capturedTokens) {
      const victimPlayer = this.state.players[victimTok.playerIndex];
      const victimFromProgress = victimTok.progress;
      const trackIdx = getTrackIndex(victimTok.color, victimFromProgress);
      victimTok.progress = -1;
      player.captures += 1;
      victimPlayer.timesCaptured += 1;

      const detail = {
        capturerPlayerIndex: player.index,
        capturerColor: player.color,
        capturerName: player.name,
        capturerTokenId: token.id,
        victimPlayerIndex: victimPlayer.index,
        victimColor: victimPlayer.color,
        victimName: victimPlayer.name,
        victimTokenId: victimTok.id,
        victimSlot: victimTok.slot,
        victimFromProgress,
        trackIndex: trackIdx,
        coord: TRACK_CELLS[trackIdx],
      };
      captureDetails.push(detail);
      this.events.emit('onCapture', detail);
    }

    const didFinishToken = move.toProgress === 56;
    if (didFinishToken) {
      this.events.emit('onTokenFinished', {
        playerIndex: player.index,
        player,
        tokenId: token.id,
      });
    }

    this.state.moveHistory.push({
      turn: this.state.turnNumber,
      playerIndex: player.index,
      tokenId: token.id,
      diceValue,
      fromProgress: move.fromProgress,
      toProgress: move.toProgress,
      captures: captureDetails.map((c) => c.victimTokenId),
    });

    this.events.emit('onTokenMoved', {
      playerIndex: player.index,
      player,
      tokenId: token.id,
      color: token.color,
      slot: token.slot,
      fromProgress: move.fromProgress,
      toProgress: move.toProgress,
      steps,
      isOpen: move.isOpen,
      isFinish: didFinishToken,
      captures: captureDetails,
    });

    // Check if player has finished all 4 tokens
    const allTokensHome = player.tokens.every((t) => t.progress === 56);
    if (allTokensHome && !player.finished) {
      player.finished = true;
      this.state.finishOrder.push(player.index);
      player.rank = this.state.finishOrder.length;
      const titleInfo = getTitleForRank(player.rank, this.state.playerCount);

      this.events.emit('onPlayerFinished', {
        playerIndex: player.index,
        player,
        rank: player.rank,
        titleInfo,
      });

      // Check if match is complete (N - 1 players finished)
      const remaining = this.state.players.filter((p) => !p.finished);
      if (remaining.length <= 1) {
        if (remaining.length === 1) {
          const lastPlayer = remaining[0];
          lastPlayer.finished = true;
          this.state.finishOrder.push(lastPlayer.index);
          lastPlayer.rank = this.state.finishOrder.length;
        }
        this.state.phase = 'GAME_OVER';
        this.state.validMoves = [];

        const podium = this.getPodiumResults();
        this.events.emit('onGameOver', { podium });
        return {
          move,
          steps,
          captureDetails,
          bonusTurn: false,
          gameOver: true,
          podium,
        };
      }
    }

    // Bonus roll if rolled 6, captured an opponent, or reached home (and player didn't just finish)
    const bonusTurn =
      !player.finished && (diceValue === 6 || captureDetails.length > 0 || didFinishToken);

    if (bonusTurn) {
      this.state.phase = 'WAIT_ROLL';
      this.state.diceValue = null;
      this.state.validMoves = [];
      this.events.emit('onBonusRoll', {
        playerIndex: player.index,
        player,
        reason:
          captureDetails.length > 0 ? 'capture' : didFinishToken ? 'home' : 'six',
      });
    } else {
      this._advanceTurn();
    }

    return {
      move,
      steps,
      captureDetails,
      bonusTurn,
      gameOver: false,
    };
  }

  forcePassTurn(reason = 'timeout') {
    if (!this.state || this.state.phase === 'GAME_OVER') return;
    const player = this.getCurrentPlayer();
    this.events.emit('onTurnPassed', {
      playerIndex: player.index,
      player,
      reason,
    });
    this._advanceTurn();
  }

  _advanceTurn() {
    if (!this.state || this.state.phase === 'GAME_OVER') return;

    const total = this.state.playerCount;
    let nextIdx = (this.state.currentTurnIndex + 1) % total;
    let guard = 0;
    while (this.state.players[nextIdx].finished && guard < total) {
      nextIdx = (nextIdx + 1) % total;
      guard++;
    }

    this.state.currentTurnIndex = nextIdx;
    this.state.phase = 'WAIT_ROLL';
    this.state.diceValue = null;
    this.state.consecutiveSixes = this.state.players[nextIdx].consecutiveSixes || 0;
    this.state.validMoves = [];
    this.state.turnNumber += 1;

    this.events.emit('onTurnChanged', {
      playerIndex: nextIdx,
      player: this.state.players[nextIdx],
      turnNumber: this.state.turnNumber,
    });
  }

  getPodiumResults() {
    if (!this.state) return [];
    return this.state.finishOrder.map((playerIndex, idx) => {
      const rank = idx + 1;
      const player = this.state.players[playerIndex];
      const titleInfo = getTitleForRank(rank, this.state.playerCount);
      return {
        rank,
        playerIndex,
        name: player.name,
        tokenLabel: player.tokenLabel,
        color: player.color,
        type: player.type,
        captures: player.captures,
        timesCaptured: player.timesCaptured,
        ...titleInfo,
      };
    });
  }

  serialize() {
    return JSON.parse(JSON.stringify(this.state));
  }

  hydrate(serializedState) {
    this.state = JSON.parse(JSON.stringify(serializedState));

    // Fill dice fields missing from older save files.
    for (const player of this.state.players || []) {
      ensurePlayerDiceState(player);
      if (!Number.isFinite(player.captures)) player.captures = 0;
      if (!Number.isFinite(player.timesCaptured)) player.timesCaptured = 0;
    }

    const current = this.state.players?.[this.state.currentTurnIndex];
    this.state.consecutiveSixes = current?.consecutiveSixes || 0;
  }
}
