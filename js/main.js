import { GLASSES_DURATION_MS, SAFE_INDICES } from './constants.js';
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
      onStartMatch: (configs, opts) => {
        this.audio.playClick();
        this.startMatch(configs, opts);
      },
      onDiceClick: (color) => this.handleRollRequest(color),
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
        this._clearAiRollTimeout();
        this.ui.showPause();
      },
      onResume: () => {
        this.audio.playClick();
        this.paused = false;
        this.ui.hidePause();
        const state = this.engine.state;
        if (state && state.phase === 'WAIT_ROLL') {
          this._prepareTurn(this.matchGeneration);
        }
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
    this.aiRollTimeout = null;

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
      const label = player.tokenLabel || player.name;
      this.ui.showToast(
        `${label} finished ${titleInfo.rankLabel}! (${titleInfo.badge} ${titleInfo.title})`,
        'win',
        3000
      );
    });
  }

  startMatch(playerConfigs, opts = {}) {
    this.matchGeneration += 1;
    this.paused = false;
    this.isBusy = false;
    this._clearAiRollTimeout();
    this.pendingCaptures = [];
    this.lastPodium = null;
    this.ui.clearAllCornerGlasses();
    this.ui.resetDiceValues(1);

    const state = this.engine.initMatch(playerConfigs, { mode: opts.mode || 'classic' });
    this.board.syncTokensForMatch(state.players);
    this.board.resize();
    this.ui.updatePlayersHUD(state);

    this.ui.showToast(
      `${opts.mode === 'quick' ? '⚡ Quick' : '👑 Classic'} Match Started!`,
      'info',
      1700
    );
    this._prepareTurn(this.matchGeneration);
  }

  resetToSetup() {
    this.matchGeneration += 1;
    this.paused = false;
    this.isBusy = false;
    this._clearAiRollTimeout();
    this.board.clearHighlights();
    this.ui.clearAllCornerGlasses();
    this.ui.hidePause();
    this.ui.showSetup();
  }

  _clearAiRollTimeout() {
    if (this.aiRollTimeout) {
      clearTimeout(this.aiRollTimeout);
      this.aiRollTimeout = null;
    }
  }

  _prepareTurn(gen) {
    if (gen !== this.matchGeneration) return;
    const state = this.engine.state;
    if (!state || state.phase === 'GAME_OVER') return;
    this._clearAiRollTimeout();

    const player = this.engine.getCurrentPlayer();
    const label = player.tokenLabel || player.name;
    this.board.updatePlayersState(state.players);
    this.ui.updatePlayersHUD(state);
    this.board.clearHighlights();

    if (player.type === 'ai') {
      this.ui.setTurnStatus(`${label} (Bot) rolling...`);
      this.aiRollTimeout = setTimeout(() => {
        this.aiRollTimeout = null;
        if (gen === this.matchGeneration && !this.paused && !this.isBusy) {
          this._executeRoll(gen);
        }
      }, 430);
    } else {
      this.ui.setTurnStatus(`${label}'s turn — Tap your dice!`);
    }
  }

  handleRollRequest(color = null) {
    const state = this.engine.state;
    if (!state || this.isBusy || this.paused) return;
    if (state.phase !== 'WAIT_ROLL') return;

    const current = this.engine.getCurrentPlayer();
    if (!current || current.type !== 'human') return;
    if (color && current.color !== color) return;

    this._executeRoll(this.matchGeneration);
  }

  async _executeRoll(gen) {
    if (gen !== this.matchGeneration || this.isBusy) return;
    const state = this.engine.state;
    if (!state || state.phase !== 'WAIT_ROLL') return;

    const rollingPlayer = this.engine.getCurrentPlayer();
    const label = rollingPlayer.tokenLabel || rollingPlayer.name;
    this.isBusy = true;
    this.ui.updatePlayersHUD(state);
    this.ui.setTurnStatus(`${label} rolling...`);
    this.audio.playDiceRoll();

    const rollResult = this.engine.dispatch({ type: 'ROLL_DICE' });
    if (!rollResult) {
      this.isBusy = false;
      return;
    }
    this.ui.updatePlayersHUD(this.engine.state);

    await this.ui.animatePlayerDiceRoll(rollingPlayer.color, rollResult.value);
    if (gen !== this.matchGeneration) return;

    this.ui.setTurnStatus(`${label} rolled ${rollResult.value}!`);
    if (rollResult.value === 6) {
      this.audio.playSixMeme();
      this.ui.showToast('😎 Abhi maza aayega na bhidu!', 'win', 1800);
    }
    await sleep(120);
    if (gen !== this.matchGeneration) return;

    if (rollResult.validMoves.length === 0) {
      this.ui.showToast(`${label}: No valid moves`, 'info', 1400);
      await sleep(450);
      this.isBusy = false;
      this._prepareTurn(gen);
      return;
    }

    // Auto-move if only 1 valid move exists
    if (rollResult.validMoves.length === 1) {
      await sleep(140);
      if (gen !== this.matchGeneration) return;
      await this._executeMove(gen, rollResult.validMoves[0].tokenId);
      return;
    }

    if (rollingPlayer.type === 'ai') {
      await sleep(270);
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

    this.isBusy = false;
    this._refreshMoveHighlights();
    this.ui.setTurnStatus(`${label}: Tap a glowing token (${rollResult.value})`);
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
      // Soft baby crying sound + swag chime for capturer
      this.audio.playBabyCry();
      setTimeout(() => {
        if (gen === this.matchGeneration) this.audio.playSwagChime();
      }, 320);

      const flyPromises = [];
      for (const cap of capturesToAnimate) {
        const capName = cap.capturerName;
        const vicName = cap.victimName;
        this.ui.showToast(`👶😭 ${capName} caught ${vicName}! 😎`, 'capture', 2500);
        // 👶😭 on victim Player Box + on captured token cell (handled inside animateCaptureReturn)
        this.ui.triggerCornerCry(cap.victimColor);
        // 😎 on capturer Player Box for exact 25s (hidden timer!)
        this.ui.triggerCornerGlasses(cap.capturerColor, GLASSES_DURATION_MS);
        flyPromises.push(this.board.animateCaptureReturn(cap));
      }
      await Promise.all(flyPromises);
      if (gen !== this.matchGeneration) return;
    } else if (moveInfo.isFinish) {
      this.audio.playHomeFinish();
      const mover = this.engine.state.players[token.playerIndex];
      this.ui.showToast(`🏠 ${mover.tokenLabel || mover.name} reached HOME!`, 'win', 2000);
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
      this.board.launchWinConfetti();
      setTimeout(() => {
        if (gen === this.matchGeneration) {
          this.ui.showResults(moveRes.podium, (entry) => {
            if (entry.tier === 'encouraging') {
              this.audio.playSoftApplause();
            } else {
              this.audio.playApplauseAndCheer();
            }
          });
        }
      }, 550);
      return;
    }

    if (moveRes.bonusTurn) {
      const current = this.engine.getCurrentPlayer();
      this.ui.showToast(`⚡ Bonus Turn for ${current.tokenLabel || current.name}!`, 'info', 1350);
    }

    this.isBusy = false;
    this._prepareTurn(gen);
  }

  async handleShareResult() {
    if (!this.lastPodium) return;
    const lines = [
      '☕ SANGAT LUDO RESULTS (Dev: Abid Sherani · Tipul)',
      ...this.lastPodium.map(
        (p) => `${p.rankIcon} ${p.rankLabel}: ${p.tokenLabel || p.name} — ${p.badge} ${p.title}`
      ),
    ];
    const text = lines.join('\n');

    if (navigator.share) {
      try {
        await navigator.share({ title: 'Sangat Ludo Results', text });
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
