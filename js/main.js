import {
  GLASSES_DURATION_MS,
  SAFE_INDICES,
  TURN_DURATION_SEC,
} from './constants.js';
import { GameEventBus } from './events.js';
import { LudoEngine, getTrackIndex } from './engine.js';
import { chooseBestMove, getHintMove } from './ai.js';
import { SoundManager } from './audio.js';
import { Board2D } from './board2d.js';
import { UIController } from './ui.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class LudoGameApp {
  constructor() {
    this.events = new GameEventBus();
    this.engine = new LudoEngine(this.events);
    this.audio = new SoundManager();

    this.boardCanvas = document.getElementById('board-2d-canvas');
    this.board = new Board2D(this.boardCanvas, {
      onTokenClick: (tokenId) => this.handleTokenSelection(tokenId),
    });

    this.ui = new UIController({
      onTokenStyleChange: (styleId) => {
        this.audio.playClick();
        this.board.setTokenStyle(styleId);
      },
      onStartMatch: (configs, opts) => {
        this.audio.playClick();
        this.startMatch(configs, opts);
      },
      onRollClick: (color) => this.handleRollRequest(color),
      onToggleHint: () => {
        this.audio.playClick();
        this.hintEnabled = !this.hintEnabled;
        this.ui.setHintState(this.hintEnabled);
        this._refreshMoveHighlights();
      },
      onToggleMute: () => {
        const muted = this.audio.toggleMute();
        this.ui.setMuteState(muted);
      },
      onPause: () => {
        this.audio.playClick();
        this.paused = true;
        this.ui.showPause();
      },
      onResume: () => {
        this.audio.playClick();
        this.paused = false;
        this.ui.hidePause();
      },
      onRestartToSetup: () => {
        this.audio.playClick();
        this.resetToSetup();
      },
      onShareResult: () => this.handleShareResult(),
    });

    this.isBusy = false;
    this.paused = false;
    this.hintEnabled = true;
    this.matchGeneration = 0;

    this.turnSecondsLeft = TURN_DURATION_SEC;
    this.turnTimerInterval = null;
    this.lastTickSec = null;
    this.pendingCaptures = [];
    this.lastPodium = null;

    this.ui.setHintState(this.hintEnabled);
    this.ui.setMuteState(this.audio.muted);

    this._subscribeEngineEvents();
  }

  _subscribeEngineEvents() {
    this.events.on('onCapture', (detail) => {
      this.pendingCaptures.push(detail);
    });

    this.events.on('onPlayerFinished', ({ player, titleInfo }) => {
      this.ui.showToast(
        `${player.name} finished ${titleInfo.rankLabel}! (${titleInfo.badge} ${titleInfo.title})`,
        'win',
        3000
      );
    });
  }

  startMatch(playerConfigs, opts = {}) {
    this.matchGeneration += 1;
    this.paused = false;
    this.isBusy = false;
    this.pendingCaptures = [];
    this.lastPodium = null;
    this._stopTurnTimer();

    this.ui.clearAllCornerGlasses();
    this.ui.resetAllDiceFaces();

    if (opts.tokenStyle) {
      this.board.setTokenStyle(opts.tokenStyle);
    }

    const state = this.engine.initMatch(playerConfigs, { mode: opts.mode || 'classic' });
    this.board.syncTokensForMatch(state.players);
    this.board.resize();
    this.ui.updatePlayersHUD(state);

    this.ui.showToast(
      `${opts.mode === 'quick' ? '⚡ Quick' : '👑 Classic'} Match Started!`,
      'info',
      1800
    );
    this._prepareTurn(this.matchGeneration);
  }

  resetToSetup() {
    this.matchGeneration += 1;
    this.paused = false;
    this.isBusy = false;
    this._stopTurnTimer();
    this.board.clearHighlights();
    this.ui.clearAllCornerGlasses();
    this.ui.hidePause();
    this.ui.showSetup();
  }

  _prepareTurn(gen) {
    if (gen !== this.matchGeneration) return;
    const state = this.engine.state;
    if (!state || state.phase === 'GAME_OVER') return;

    const player = this.engine.getCurrentPlayer();
    this.board.updatePlayersState(state.players);
    this.ui.updatePlayersHUD(state);
    this.board.clearHighlights();

    if (player.type === 'ai') {
      this.ui.setTurnStatus(`${player.name} (Bot) rolling...`);
      this._startTurnTimer(gen);
      setTimeout(() => {
        if (gen === this.matchGeneration && !this.paused && !this.isBusy) {
          this._executeRoll(gen);
        }
      }, 450);
    } else {
      this.ui.setTurnStatus(`${player.name}'s turn — Tap your Dice!`);
      this._startTurnTimer(gen);
    }
  }

  handleRollRequest(clickedColor) {
    const state = this.engine.state;
    if (!state || this.isBusy || this.paused) return;
    if (state.phase !== 'WAIT_ROLL') return;

    const current = this.engine.getCurrentPlayer();
    if (!current || current.type !== 'human') return;
    if (clickedColor && clickedColor !== current.color) return;

    this._executeRoll(this.matchGeneration);
  }

  async _executeRoll(gen) {
    if (gen !== this.matchGeneration || this.isBusy) return;
    const state = this.engine.state;
    if (!state || state.phase !== 'WAIT_ROLL') return;

    const rollingPlayer = this.engine.getCurrentPlayer();
    this.isBusy = true;
    this._stopTurnTimer();
    this.ui.updatePlayersHUD(state);
    this.ui.setTurnStatus(`${rollingPlayer.name} rolling...`);
    this.audio.playDiceRoll();

    const rollResult = this.engine.dispatch({ type: 'ROLL_DICE' });
    if (!rollResult) {
      this.isBusy = false;
      return;
    }

    await this.ui.animatePlayerDiceRoll(rollingPlayer.color, rollResult.value);
    if (gen !== this.matchGeneration) return;

    this.ui.setTurnStatus(`${rollingPlayer.name} rolled ${rollResult.value}!`);
    await sleep(120);
    if (gen !== this.matchGeneration) return;

    if (rollResult.threeSixesForfeit) {
      this.audio.playThreeSixes();
      this.ui.showToast(`Three 6s! ${rollingPlayer.name}'s turn lost!`, 'warn', 2400);
      await sleep(680);
      this.isBusy = false;
      this._prepareTurn(gen);
      return;
    }

    if (rollResult.validMoves.length === 0) {
      this.ui.showToast(`${rollingPlayer.name}: No valid moves`, 'info', 1500);
      await sleep(460);
      this.isBusy = false;
      this._prepareTurn(gen);
      return;
    }

    // Auto-move when only 1 valid move exists
    if (rollResult.validMoves.length === 1) {
      await sleep(150);
      if (gen !== this.matchGeneration) return;
      await this._executeMove(gen, rollResult.validMoves[0].tokenId);
      return;
    }

    if (rollingPlayer.type === 'ai') {
      await sleep(280);
      if (gen !== this.matchGeneration) return;
      const best = chooseBestMove(this.engine.state, rollingPlayer.index, rollingPlayer.difficulty);
      if (best) {
        await this._executeMove(gen, best.tokenId);
      } else {
        this.isBusy = false;
        this._prepareTurn(gen);
      }
      return;
    }

    // Human picks from glowing tokens
    this.isBusy = false;
    this._refreshMoveHighlights();
    this.ui.setTurnStatus(`${rollingPlayer.name}: Tap a glowing token (${rollResult.value})`);
    this._startTurnTimer(gen);
  }

  _refreshMoveHighlights() {
    const state = this.engine.state;
    if (!state || state.phase !== 'WAIT_MOVE') {
      this.board.clearHighlights();
      return;
    }
    const current = this.engine.getCurrentPlayer();
    if (!current || current.type !== 'human') {
      this.board.clearHighlights();
      return;
    }
    const hintMove = this.hintEnabled ? getHintMove(state, current.index) : null;
    this.board.highlightValidMoves(
      state.players,
      state.validMoves,
      hintMove ? hintMove.tokenId : null
    );
  }

  handleTokenSelection(tokenId) {
    const state = this.engine.state;
    if (!state || this.isBusy || this.paused) return;
    if (state.phase !== 'WAIT_MOVE') return;
    const current = this.engine.getCurrentPlayer();
    if (!current || current.type !== 'human') return;

    const valid = state.validMoves.some((m) => m.tokenId === tokenId);
    if (!valid) return;

    this._executeMove(this.matchGeneration, tokenId);
  }

  async _executeMove(gen, tokenId) {
    if (gen !== this.matchGeneration) return;
    const state = this.engine.state;
    const moveInfo = state.validMoves.find((m) => m.tokenId === tokenId);
    if (!moveInfo) return;

    this.isBusy = true;
    this._stopTurnTimer();
    this.board.clearHighlights();
    this.pendingCaptures = [];

    const token = this.engine.getTokenById(tokenId);
    const moverColor = token.color;
    const moverSlot = token.slot;

    const moveRes = this.engine.dispatch({ type: 'MOVE_TOKEN', tokenId });
    if (!moveRes) {
      this.isBusy = false;
      return;
    }

    const capturesToAnimate = [...this.pendingCaptures];
    this.pendingCaptures = [];

    this.board.updatePlayersState(this.engine.state.players);

    if (moveInfo.isOpen) {
      this.audio.playOpenToken();
    }

    await this.board.animateTokenMove(
      tokenId,
      moverColor,
      moverSlot,
      moveInfo.fromProgress,
      moveRes.steps,
      (stepIdx) => {
        if (!moveInfo.isOpen) {
          this.audio.playHop(stepIdx);
        }
      }
    );
    if (gen !== this.matchGeneration) return;

    if (capturesToAnimate.length > 0) {
      this.audio.playSadAww();
      setTimeout(() => {
        if (gen === this.matchGeneration) this.audio.playSwagChime();
      }, 220);

      const flyPromises = [];
      for (const cap of capturesToAnimate) {
        this.ui.showToast(`💥 ${cap.capturerName} cut ${cap.victimName}! 😎`, 'capture', 2600);
        this.ui.triggerCornerCry(cap.victimColor);
        this.ui.triggerCornerGlasses(cap.capturerColor, GLASSES_DURATION_MS);
        flyPromises.push(this.board.animateCaptureReturn(cap));
      }
      await Promise.all(flyPromises);
      if (gen !== this.matchGeneration) return;
    } else if (moveInfo.isFinish) {
      this.audio.playHomeFinish();
      this.ui.showToast(`🏠 ${this.engine.state.players[token.playerIndex].name} entered HOME!`, 'win', 2000);
    } else {
      const landedIdx = getTrackIndex(moverColor, moveInfo.toProgress);
      if (landedIdx !== null && SAFE_INDICES.has(landedIdx) && !moveInfo.isOpen) {
        this.audio.playSafeStar();
      }
    }

    this.board.updatePlayersState(this.engine.state.players);
    this.ui.updatePlayersHUD(this.engine.state);

    if (moveRes.gameOver) {
      this.lastPodium = moveRes.podium;
      this.isBusy = false;
      this.audio.playVictory();
      this.board.launchWinConfetti();
      setTimeout(() => {
        if (gen === this.matchGeneration) {
          this.ui.showResults(moveRes.podium);
        }
      }, 650);
      return;
    }

    if (moveRes.bonusTurn) {
      const current = this.engine.getCurrentPlayer();
      this.ui.showToast(`⚡ Bonus Turn for ${current.name}!`, 'info', 1400);
    }

    this.isBusy = false;
    this._prepareTurn(gen);
  }

  _startTurnTimer(gen) {
    this._stopTurnTimer();
    this.turnSecondsLeft = TURN_DURATION_SEC;
    this.lastTickSec = null;
    const current = this.engine.getCurrentPlayer();
    if (current) {
      this.ui.updateTurnTimer(current.color, this.turnSecondsLeft, TURN_DURATION_SEC);
    }

    this.turnTimerInterval = setInterval(() => {
      if (gen !== this.matchGeneration) {
        this._stopTurnTimer();
        return;
      }
      if (this.paused || this.isBusy) return;

      const active = this.engine.getCurrentPlayer();
      if (!active) return;

      this.turnSecondsLeft -= 0.25;
      this.ui.updateTurnTimer(active.color, this.turnSecondsLeft, TURN_DURATION_SEC);

      const ceilSec = Math.ceil(this.turnSecondsLeft);
      if (active.type === 'human' && ceilSec <= 5 && ceilSec >= 1 && ceilSec !== this.lastTickSec) {
        this.lastTickSec = ceilSec;
        this.audio.playTick();
      }

      if (this.turnSecondsLeft <= 0) {
        this._stopTurnTimer();
        this._handleTurnTimeout(gen);
      }
    }, 250);
  }

  _stopTurnTimer() {
    if (this.turnTimerInterval) {
      clearInterval(this.turnTimerInterval);
      this.turnTimerInterval = null;
    }
  }

  _handleTurnTimeout(gen) {
    if (gen !== this.matchGeneration || this.isBusy || this.paused) return;
    const state = this.engine.state;
    if (!state || state.phase === 'GAME_OVER') return;

    const current = this.engine.getCurrentPlayer();
    if (state.phase === 'WAIT_ROLL') {
      this.ui.showToast(`⏱️ Time up! Auto-rolling for ${current.name}`, 'warn', 1700);
      this._executeRoll(gen);
    } else if (state.phase === 'WAIT_MOVE' && state.validMoves.length > 0) {
      const pick = chooseBestMove(state, current.index, 'medium') || state.validMoves[0];
      this.ui.showToast(`⏱️ Time up! Auto-moving for ${current.name}`, 'warn', 1700);
      this._executeMove(gen, pick.tokenId);
    } else {
      this.engine.dispatch({ type: 'FORCE_PASS_TURN', reason: 'timeout' });
      this._prepareTurn(gen);
    }
  }

  async handleShareResult() {
    if (!this.lastPodium) return;
    const lines = [
      '🎲 LUDO ROYALE RESULTS (Dev: Abid Sherani · Tipul)',
      ...this.lastPodium.map(
        (p) => `${p.rankIcon} ${p.rankLabel}: ${p.name} — ${p.badge} ${p.title} (${p.captures} captures)`
      ),
    ];
    const text = lines.join('\n');

    if (navigator.share) {
      try {
        await navigator.share({ title: 'Ludo Royale Results', text });
        this.ui.setShareFeedback('Result shared!');
        return;
      } catch {
        // Fallback below
      }
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        this.ui.setShareFeedback('Result copied to clipboard!');
        return;
      } catch {
        // Fallback below
      }
    }

    this.ui.setShareFeedback('Result ready to screenshot & share!');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__ludoApp = new LudoGameApp();

  const splash = document.getElementById('splash-screen');
  if (splash) {
    const dismissSplash = () => {
      if (splash.classList.contains('fade-out')) return;
      splash.classList.add('fade-out');
      setTimeout(() => splash.remove(), 480);
    };
    const timer = setTimeout(dismissSplash, 2300);
    splash.addEventListener('click', () => {
      clearTimeout(timer);
      dismissSplash();
    });
  }

  if ('serviceWorker' in navigator && location.hostname !== 'appassets.androidplatform.net') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
});
