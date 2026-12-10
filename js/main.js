import { TURN_DURATION_SEC, GLASSES_DURATION_MS } from './constants.js';
import { GameEventBus } from './events.js';
import { LudoEngine } from './engine.js';
import { chooseBestMove, getHintMove } from './ai.js';
import { SoundManager } from './audio.js';
import { Board3D } from './board3d.js';
import { UIController } from './ui.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class LudoGameApp {
  constructor() {
    this.events = new GameEventBus();
    this.engine = new LudoEngine(this.events);
    this.audio = new SoundManager();

    this.boardContainer = document.getElementById('board-3d-container');
    this.board = new Board3D(this.boardContainer, {
      onDiceClick: () => this.handleRollRequest(),
      onTokenClick: (tokenId) => this.handleTokenSelection(tokenId),
    });

    this.ui = new UIController({
      onStartMatch: (configs) => this.startMatch(configs),
      onRollClick: () => this.handleRollRequest(),
      onToggleCamera: () => {
        this.audio.playClick();
        const mode = this.board.toggleCameraView();
        this.ui.setCameraLabel(mode);
      },
      onZoom: (factor) => {
        this.audio.playClick();
        this.board.zoomCamera(factor);
      },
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
    this.pendingCaptures = [];
    this.lastPodium = null;

    this.ui.setHintState(this.hintEnabled);
    this.ui.setMuteState(this.audio.muted);
    this.ui.setCameraLabel(this.board.cameraMode);

    this._subscribeEngineEvents();
  }

  _subscribeEngineEvents() {
    // Capture event: queued during move calculation and visually fired on impact
    this.events.on('onCapture', (detail) => {
      this.pendingCaptures.push(detail);
    });

    this.events.on('onPlayerFinished', ({ player, titleInfo }) => {
      this.ui.showToast(
        `${player.name} finished ${titleInfo.rankLabel}! (${titleInfo.badge} ${titleInfo.title})`,
        'win',
        3200
      );
    });
  }

  startMatch(playerConfigs) {
    this.matchGeneration += 1;
    this.paused = false;
    this.isBusy = false;
    this.pendingCaptures = [];
    this.lastPodium = null;
    this._stopTurnTimer();

    this.ui.clearAllAvatarGlasses();
    this.board.clearCornerGlasses();

    const state = this.engine.initMatch(playerConfigs);
    this.board.syncTokensForMatch(state.players);
    this.ui.updatePlayersHUD(state);

    this.ui.showToast('Match Started! Roll the dice!', 'info', 2000);
    this._prepareTurn(this.matchGeneration);
  }

  resetToSetup() {
    this.matchGeneration += 1;
    this.paused = false;
    this.isBusy = false;
    this._stopTurnTimer();
    this.board.clearHighlights();
    this.board.clearCornerGlasses();
    this.ui.clearAllAvatarGlasses();
    this.ui.hidePause();
    this.ui.showSetup();
  }

  _prepareTurn(gen) {
    if (gen !== this.matchGeneration) return;
    const state = this.engine.state;
    if (!state || state.phase === 'GAME_OVER') return;

    const player = this.engine.getCurrentPlayer();
    this.ui.updatePlayersHUD(state);
    this.board.clearHighlights();

    if (player.type === 'ai') {
      this.ui.setRollButtonState(false, 'BOT TURN');
      this.board.setDiceHighlight(false);
      this.ui.setTurnStatus(`${player.name} (Bot) is thinking...`);
      this._startTurnTimer(gen);
      setTimeout(() => {
        if (gen === this.matchGeneration && !this.paused && !this.isBusy) {
          this._executeRoll(gen);
        }
      }, 520);
    } else {
      this.ui.setRollButtonState(true, 'ROLL DICE');
      this.board.setDiceHighlight(true, this._playerHex(player.color));
      this.ui.setTurnStatus(`${player.name}'s turn — Tap Dice to Roll!`);
      this._startTurnTimer(gen);
    }
  }

  _playerHex(color) {
    const map = {
      red: '#e53935',
      green: '#2e9e44',
      yellow: '#f5b400',
      blue: '#1e78e8',
    };
    return map[color] || '#f5b400';
  }

  handleRollRequest() {
    const state = this.engine.state;
    if (!state || this.isBusy || this.paused) return;
    if (state.phase !== 'WAIT_ROLL') return;
    const current = this.engine.getCurrentPlayer();
    if (!current || current.type !== 'human') return;

    this._executeRoll(this.matchGeneration);
  }

  async _executeRoll(gen) {
    if (gen !== this.matchGeneration || this.isBusy) return;
    const state = this.engine.state;
    if (!state || state.phase !== 'WAIT_ROLL') return;

    const rollingPlayer = this.engine.getCurrentPlayer();
    this.isBusy = true;
    this._stopTurnTimer();
    this.ui.setRollButtonState(false, 'ROLLING...');
    this.board.setDiceHighlight(false);
    this.ui.setTurnStatus(`${rollingPlayer.name} is rolling...`);
    this.audio.playDiceRoll();

    const rollResult = this.engine.dispatch({ type: 'ROLL_DICE' });
    if (!rollResult) {
      this.isBusy = false;
      return;
    }

    await this.board.animateDiceRoll(rollResult.value);
    if (gen !== this.matchGeneration) return;

    this.ui.setTurnStatus(`${rollingPlayer.name} rolled a ${rollResult.value}!`, rollResult.value);
    await sleep(180);
    if (gen !== this.matchGeneration) return;

    if (rollResult.threeSixesForfeit) {
      this.audio.playThreeSixes();
      this.ui.showToast(`Oops! ${rollingPlayer.name} rolled three 6s — Turn Lost!`, 'warn', 2600);
      await sleep(750);
      this.isBusy = false;
      this._prepareTurn(gen);
      return;
    }

    if (rollResult.validMoves.length === 0) {
      this.ui.showToast(`${rollingPlayer.name}: No valid moves!`, 'info', 1800);
      await sleep(550);
      this.isBusy = false;
      this._prepareTurn(gen);
      return;
    }

    // Auto-move if only 1 valid move exists
    if (rollResult.validMoves.length === 1) {
      this.ui.setTurnStatus(`Only 1 move — auto-moving ${rollingPlayer.name}'s token`, rollResult.value);
      await sleep(220);
      if (gen !== this.matchGeneration) return;
      await this._executeMove(gen, rollResult.validMoves[0].tokenId);
      return;
    }

    // Multiple valid moves
    if (rollingPlayer.type === 'ai') {
      this.ui.setTurnStatus(`${rollingPlayer.name} (Bot) choosing move...`, rollResult.value);
      await sleep(340);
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

    // Human choice
    this.isBusy = false;
    this._refreshMoveHighlights();
    this.ui.setTurnStatus(`Select a glowing token to move ${rollResult.value}`, rollResult.value);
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

    // Relayout other tokens on the board while this token animates
    this.board.layoutAllTokens(this.engine.state.players, new Set([tokenId]));

    // Animate token hop step-by-step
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

    // Fire capture reactions on impact (😭 for victim + sad "aww", 😎 for capturer 25s + swag chime)
    if (capturesToAnimate.length > 0) {
      this.audio.playSadAww();
      setTimeout(() => {
        if (gen === this.matchGeneration) this.audio.playSwagChime();
      }, 220);

      const flyPromises = [];
      for (const cap of capturesToAnimate) {
        this.ui.showToast(
          `💥 ${cap.capturerName} captured ${cap.victimName}! 😎`,
          'capture',
          2800
        );
        // Victim crying emoji 😭 / 😢
        this.ui.triggerAvatarCry(cap.victimColor);
        this.board.showCornerCryReaction(cap.victimColor);

        // Capturer cool glasses 😎 for exact 25 seconds
        this.ui.triggerAvatarGlasses(cap.capturerColor, GLASSES_DURATION_MS);
        this.board.showCornerGlassesReaction(cap.capturerColor, GLASSES_DURATION_MS);

        flyPromises.push(this.board.animateCaptureReturn(cap));
      }
      await Promise.all(flyPromises);
      if (gen !== this.matchGeneration) return;
    } else if (moveInfo.isFinish) {
      this.audio.playHomeFinish();
      this.ui.showToast(`🏠 ${this.engine.state.players[token.playerIndex].name} got a token HOME!`, 'win', 2200);
    }

    // Snap all tokens cleanly into clustered cell positions
    this.board.layoutAllTokens(this.engine.state.players);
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
      this.ui.showToast(`⚡ Bonus Roll for ${current.name}!`, 'info', 1600);
    }

    this.isBusy = false;
    this._prepareTurn(gen);
  }

  _startTurnTimer(gen) {
    this._stopTurnTimer();
    this.turnSecondsLeft = TURN_DURATION_SEC;
    this.ui.updateTurnTimer(this.turnSecondsLeft, TURN_DURATION_SEC);

    this.turnTimerInterval = setInterval(() => {
      if (gen !== this.matchGeneration) {
        this._stopTurnTimer();
        return;
      }
      if (this.paused || this.isBusy) return;

      this.turnSecondsLeft -= 0.25;
      this.ui.updateTurnTimer(this.turnSecondsLeft, TURN_DURATION_SEC);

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
      this.ui.showToast(`⏱️ Time up! Auto-rolling for ${current.name}`, 'warn', 1800);
      this._executeRoll(gen);
    } else if (state.phase === 'WAIT_MOVE' && state.validMoves.length > 0) {
      const pick = chooseBestMove(state, current.index, 'medium') || state.validMoves[0];
      this.ui.showToast(`⏱️ Time up! Auto-moving for ${current.name}`, 'warn', 1800);
      this._executeMove(gen, pick.tokenId);
    } else {
      this.engine.dispatch({ type: 'FORCE_PASS_TURN', reason: 'timeout' });
      this._prepareTurn(gen);
    }
  }

  async handleShareResult() {
    if (!this.lastPodium) return;
    const lines = [
      '🎲 3D LUDO CHAMPIONSHIP RESULTS',
      ...this.lastPodium.map(
        (p) => `${p.rankIcon} ${p.rankLabel}: ${p.name} — ${p.badge} ${p.title} (${p.captures} captures)`
      ),
    ];
    const text = lines.join('\n');

    if (navigator.share) {
      try {
        await navigator.share({ title: '3D Ludo Results', text });
        this.ui.setShareFeedback('Result shared!');
        return;
      } catch {
        // Fallback to clipboard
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
      setTimeout(() => splash.remove(), 500);
    };
    const timer = setTimeout(dismissSplash, 2450);
    splash.addEventListener('click', () => {
      clearTimeout(timer);
      dismissSplash();
    });
  }

  if ('serviceWorker' in navigator && location.hostname !== 'appassets.androidplatform.net') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
});
