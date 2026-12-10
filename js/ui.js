import {
  COLOR_META,
  GLASSES_DURATION_MS,
  SEATS_BY_COUNT,
  TURN_DURATION_SEC,
} from './constants.js';

export class UIController {
  constructor(handlers) {
    this.handlers = handlers;

    // Setup Screen
    this.setupModal = document.getElementById('setup-modal');
    this.countBtns = Array.from(document.querySelectorAll('[data-player-count]'));
    this.playerRowsContainer = document.getElementById('setup-player-rows');
    this.startMatchBtn = document.getElementById('start-match-btn');

    // HUD
    this.hudLayer = document.getElementById('hud-layer');
    this.avatarCards = new Map();
    for (const color of ['red', 'green', 'yellow', 'blue']) {
      this.avatarCards.set(color, document.getElementById(`avatar-${color}`));
    }
    this.turnNameEl = document.getElementById('turn-player-name');
    this.turnBadgeEl = document.getElementById('turn-color-dot');
    this.turnStatusEl = document.getElementById('turn-status-text');
    this.turnTimerFill = document.getElementById('turn-timer-fill');
    this.turnTimerSecEl = document.getElementById('turn-timer-sec');

    this.rollBtn = document.getElementById('roll-dice-btn');
    this.diceReadoutEl = document.getElementById('dice-readout');
    this.scoreboardEl = document.getElementById('scoreboard-list');
    this.toastBanner = document.getElementById('toast-banner');

    // Top controls
    this.cameraBtn = document.getElementById('btn-camera');
    this.zoomInBtn = document.getElementById('btn-zoom-in');
    this.zoomOutBtn = document.getElementById('btn-zoom-out');
    this.hintBtn = document.getElementById('btn-hint');
    this.muteBtn = document.getElementById('btn-mute');
    this.pauseBtn = document.getElementById('btn-pause');
    this.restartBtn = document.getElementById('btn-restart');

    // Modals
    this.pauseModal = document.getElementById('pause-modal');
    this.resumeBtn = document.getElementById('btn-resume');
    this.pauseRestartBtn = document.getElementById('btn-pause-restart');
    this.confirmRestartModal = document.getElementById('confirm-restart-modal');
    this.confirmRestartYes = document.getElementById('btn-confirm-restart-yes');
    this.confirmRestartNo = document.getElementById('btn-confirm-restart-no');

    // Results / Podium
    this.resultsModal = document.getElementById('results-modal');
    this.podiumContainer = document.getElementById('podium-cards');
    this.playAgainBtn = document.getElementById('btn-play-again');
    this.shareResultBtn = document.getElementById('btn-share-result');
    this.shareFeedbackEl = document.getElementById('share-feedback');

    // Setup state
    this.selectedCount = 4;
    this.seatConfigs = this._defaultSeatConfigs(4);
    this.avatarGlassesTimers = new Map();
    this.glassesInterval = null;
    this.toastTimeout = null;

    this._bindEvents();
    this.renderSetupRows();
    this._startAvatarGlassesTick();
  }

  _defaultSeatConfigs(count) {
    const seats = SEATS_BY_COUNT[count];
    return seats.map((color, idx) => ({
      index: idx,
      color,
      name: '',
      confirmedName: null, // set when OK or Skip is pressed
      skipped: false,
      type: idx === 0 ? 'human' : 'ai',
      difficulty: 'medium',
    }));
  }

  _bindEvents() {
    this.countBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const count = Number(btn.dataset.playerCount);
        this.selectedCount = count;
        this.countBtns.forEach((b) => b.classList.toggle('active', b === btn));
        this.seatConfigs = this._defaultSeatConfigs(count);
        this.renderSetupRows();
      });
    });

    this.startMatchBtn.addEventListener('click', () => {
      // Finalize any unconfirmed inputs cleanly using typed value or default "Player N"
      const finalConfigs = this.seatConfigs.map((cfg, idx) => {
        const defaultName = `Player ${idx + 1}`;
        const chosen = cfg.confirmedName || (cfg.name || '').trim() || defaultName;
        return {
          color: cfg.color,
          name: chosen,
          type: cfg.type,
          difficulty: cfg.difficulty,
        };
      });
      this.hideSetup();
      this.handlers.onStartMatch(finalConfigs);
    });

    this.rollBtn.addEventListener('click', () => this.handlers.onRollClick());
    this.cameraBtn.addEventListener('click', () => this.handlers.onToggleCamera());
    this.zoomInBtn.addEventListener('click', () => this.handlers.onZoom(0.86));
    this.zoomOutBtn.addEventListener('click', () => this.handlers.onZoom(1.16));
    this.hintBtn.addEventListener('click', () => this.handlers.onToggleHint());
    this.muteBtn.addEventListener('click', () => this.handlers.onToggleMute());
    this.pauseBtn.addEventListener('click', () => this.handlers.onPause());
    this.resumeBtn.addEventListener('click', () => this.handlers.onResume());
    this.restartBtn.addEventListener('click', () => this.showRestartConfirm());
    this.pauseRestartBtn.addEventListener('click', () => {
      this.hidePause();
      this.showRestartConfirm();
    });
    this.confirmRestartNo.addEventListener('click', () => this.hideRestartConfirm());
    this.confirmRestartYes.addEventListener('click', () => {
      this.hideRestartConfirm();
      this.handlers.onRestartToSetup();
    });

    this.playAgainBtn.addEventListener('click', () => {
      this.hideResults();
      this.showSetup();
    });
    this.shareResultBtn.addEventListener('click', () => this.handlers.onShareResult());
  }

  renderSetupRows() {
    this.playerRowsContainer.innerHTML = '';

    this.seatConfigs.forEach((cfg, idx) => {
      const meta = COLOR_META[cfg.color];
      const defaultName = `Player ${idx + 1}`;
      const row = document.createElement('div');
      row.className = `setup-row color-${cfg.color} ${cfg.confirmedName ? 'is-confirmed' : ''}`;

      row.innerHTML = `
        <div class="setup-row-top">
          <div class="setup-seat-label">
            <span class="seat-dot" style="background:${meta.hex}"></span>
            <span>${meta.name}</span>
          </div>
          <div class="setup-type-controls">
            <select class="setup-select type-select" aria-label="${meta.name} controller">
              <option value="human" ${cfg.type === 'human' ? 'selected' : ''}>Human</option>
              <option value="ai" ${cfg.type === 'ai' ? 'selected' : ''}>AI Bot</option>
            </select>
            <select class="setup-select diff-select ${cfg.type === 'ai' ? '' : 'hidden'}" aria-label="${meta.name} AI difficulty">
              <option value="easy" ${cfg.difficulty === 'easy' ? 'selected' : ''}>Easy</option>
              <option value="medium" ${cfg.difficulty === 'medium' ? 'selected' : ''}>Medium</option>
              <option value="hard" ${cfg.difficulty === 'hard' ? 'selected' : ''}>Hard</option>
            </select>
          </div>
        </div>
        <div class="setup-name-bar">
          <input
            type="text"
            maxlength="14"
            class="setup-name-input"
            placeholder="Enter name (${defaultName})"
            value="${this._escapeAttr(cfg.confirmedName || cfg.name)}"
          />
          <button type="button" class="btn-ok">OK / Confirm</button>
          <button type="button" class="btn-skip">Skip</button>
        </div>
        <div class="setup-saved-note">
          ${
            cfg.confirmedName
              ? `Saved on tokens: <strong>${this._escapeHtml(cfg.confirmedName)}</strong>${cfg.skipped ? ' (Default)' : ''}`
              : `Tap OK to lock name onto tokens, or Skip for "${defaultName}"`
          }
        </div>
      `;

      const typeSelect = row.querySelector('.type-select');
      const diffSelect = row.querySelector('.diff-select');
      const nameInput = row.querySelector('.setup-name-input');
      const okBtn = row.querySelector('.btn-ok');
      const skipBtn = row.querySelector('.btn-skip');
      const noteEl = row.querySelector('.setup-saved-note');

      typeSelect.addEventListener('change', () => {
        cfg.type = typeSelect.value;
        diffSelect.classList.toggle('hidden', cfg.type !== 'ai');
      });

      diffSelect.addEventListener('change', () => {
        cfg.difficulty = diffSelect.value;
      });

      nameInput.addEventListener('input', () => {
        cfg.name = nameInput.value;
        cfg.confirmedName = null;
        cfg.skipped = false;
        row.classList.remove('is-confirmed');
        noteEl.innerHTML = `Tap OK to lock name onto tokens, or Skip for "${defaultName}"`;
      });

      okBtn.addEventListener('click', () => {
        const val = nameInput.value.trim() || defaultName;
        cfg.name = val;
        cfg.confirmedName = val;
        cfg.skipped = false;
        nameInput.value = val;
        row.classList.add('is-confirmed');
        noteEl.innerHTML = `Saved on tokens: <strong>${this._escapeHtml(val)}</strong> ✓`;
      });

      skipBtn.addEventListener('click', () => {
        cfg.name = defaultName;
        cfg.confirmedName = defaultName;
        cfg.skipped = true;
        nameInput.value = defaultName;
        row.classList.add('is-confirmed');
        noteEl.innerHTML = `Skipped — using <strong>${defaultName}</strong> ✓`;
      });

      this.playerRowsContainer.appendChild(row);
    });
  }

  showSetup() {
    this.setupModal.classList.remove('hidden');
    this.hudLayer.classList.add('hidden');
    this.resultsModal.classList.add('hidden');
  }

  hideSetup() {
    this.setupModal.classList.add('hidden');
    this.hudLayer.classList.remove('hidden');
  }

  showPause() {
    this.pauseModal.classList.remove('hidden');
  }

  hidePause() {
    this.pauseModal.classList.add('hidden');
  }

  showRestartConfirm() {
    this.confirmRestartModal.classList.remove('hidden');
  }

  hideRestartConfirm() {
    this.confirmRestartModal.classList.add('hidden');
  }

  updatePlayersHUD(state) {
    // Reset all 4 corner cards first
    for (const [color, card] of this.avatarCards.entries()) {
      card.classList.add('seat-inactive');
      card.classList.remove('is-active-turn', 'is-finished');
      const player = state.players.find((p) => p.color === color);
      if (!player) continue;

      card.classList.remove('seat-inactive');
      card.classList.toggle('is-active-turn', player.index === state.currentTurnIndex && state.phase !== 'GAME_OVER');
      card.classList.toggle('is-finished', player.finished);

      const homeCount = player.tokens.filter((t) => t.progress === 56).length;
      card.querySelector('.avatar-name').textContent = player.name;
      card.querySelector('.avatar-type').textContent =
        player.type === 'ai' ? `BOT (${player.difficulty.toUpperCase()})` : 'HUMAN';
      card.querySelector('.avatar-score').textContent = `🏠 ${homeCount}/4 · ⚔️ ${player.captures}`;
    }

    // Scoreboard strip
    this.scoreboardEl.innerHTML = '';
    for (const p of state.players) {
      const homeCount = p.tokens.filter((t) => t.progress === 56).length;
      const pill = document.createElement('div');
      pill.className = `score-pill color-${p.color} ${p.index === state.currentTurnIndex ? 'active' : ''}`;
      pill.innerHTML = `
        <span class="score-dot" style="background:${COLOR_META[p.color].hex}"></span>
        <span class="score-name">${this._escapeHtml(p.name)}</span>
        <span class="score-vals">${homeCount}/4</span>
      `;
      this.scoreboardEl.appendChild(pill);
    }

    const current = state.players[state.currentTurnIndex];
    if (current) {
      this.turnNameEl.textContent = current.name;
      this.turnBadgeEl.style.background = COLOR_META[current.color].hex;
    }
  }

  setTurnStatus(text, diceValue = null) {
    this.turnStatusEl.textContent = text;
    if (diceValue !== null) {
      this.diceReadoutEl.textContent = `${diceValue}`;
      this.diceReadoutEl.classList.add('has-val');
    } else {
      this.diceReadoutEl.textContent = '🎲';
      this.diceReadoutEl.classList.remove('has-val');
    }
  }

  setRollButtonState(enabled, label = 'ROLL DICE') {
    this.rollBtn.disabled = !enabled;
    this.rollBtn.querySelector('.roll-btn-label').textContent = label;
  }

  updateTurnTimer(secondsLeft, totalSeconds = TURN_DURATION_SEC) {
    const pct = Math.max(0, Math.min(100, (secondsLeft / totalSeconds) * 100));
    this.turnTimerFill.style.width = `${pct}%`;
    this.turnTimerFill.classList.toggle('urgent', secondsLeft <= 6);
    this.turnTimerSecEl.textContent = `${Math.max(0, Math.ceil(secondsLeft))}s`;
  }

  /**
   * Show big crying emoji 😭 / 😢 popping up above victim's player avatar with shake + fade.
   */
  triggerAvatarCry(color) {
    const card = this.avatarCards.get(color);
    if (!card) return;
    const slot = card.querySelector('.avatar-reaction-slot');
    if (!slot) return;

    const cryEl = document.createElement('div');
    cryEl.className = 'avatar-cry-pop';
    cryEl.textContent = '😭';
    slot.appendChild(cryEl);
    setTimeout(() => cryEl.remove(), 2500);
  }

  /**
   * Show Cool Glasses 😎 above capturer's avatar for exactly 25 seconds with timer ring.
   */
  triggerAvatarGlasses(color, durationMs = GLASSES_DURATION_MS) {
    const card = this.avatarCards.get(color);
    if (!card) return;
    const slot = card.querySelector('.avatar-reaction-slot');
    if (!slot) return;

    // Remove previous glasses badge if any
    const prev = slot.querySelector('.avatar-glasses-badge');
    if (prev) prev.remove();

    const badge = document.createElement('div');
    badge.className = 'avatar-glasses-badge';
    badge.innerHTML = `
      <svg class="avatar-glasses-ring" viewBox="0 0 36 36">
        <circle class="ring-bg" cx="18" cy="18" r="15.5"></circle>
        <circle class="ring-fg" cx="18" cy="18" r="15.5"></circle>
      </svg>
      <span class="avatar-glasses-emoji">😎</span>
      <span class="avatar-glasses-timer">25s</span>
    `;
    slot.appendChild(badge);

    const ringFg = badge.querySelector('.ring-fg');
    const timerTxt = badge.querySelector('.avatar-glasses-timer');
    const circumference = 2 * Math.PI * 15.5;
    ringFg.style.strokeDasharray = `${circumference}`;
    ringFg.style.strokeDashoffset = '0';

    this.avatarGlassesTimers.set(color, {
      badge,
      ringFg,
      timerTxt,
      circumference,
      durationMs,
      expiresAt: Date.now() + durationMs,
    });
  }

  clearAllAvatarGlasses() {
    for (const item of this.avatarGlassesTimers.values()) {
      item.badge.remove();
    }
    this.avatarGlassesTimers.clear();
  }

  _startAvatarGlassesTick() {
    this.glassesInterval = setInterval(() => {
      const now = Date.now();
      for (const [color, item] of this.avatarGlassesTimers.entries()) {
        const rem = Math.max(0, item.expiresAt - now);
        if (rem <= 0) {
          item.badge.remove();
          this.avatarGlassesTimers.delete(color);
        } else {
          const frac = rem / item.durationMs;
          item.ringFg.style.strokeDashoffset = `${item.circumference * (1 - frac)}`;
          item.timerTxt.textContent = `${Math.ceil(rem / 1000)}s`;
        }
      }
    }, 100);
  }

  showToast(message, variant = 'info', durationMs = 2400) {
    clearTimeout(this.toastTimeout);
    this.toastBanner.textContent = message;
    this.toastBanner.className = `toast-banner visible variant-${variant}`;
    this.toastTimeout = setTimeout(() => {
      this.toastBanner.classList.remove('visible');
    }, durationMs);
  }

  setMuteState(muted) {
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
    this.muteBtn.title = muted ? 'Unmute Sound' : 'Mute Sound';
  }

  setHintState(enabled) {
    this.hintBtn.classList.toggle('active', enabled);
  }

  setCameraLabel(mode) {
    this.cameraBtn.textContent = mode === 'top' ? '📐 3D' : '🧭 Top';
  }

  showResults(podium) {
    this.podiumContainer.innerHTML = '';
    this.shareFeedbackEl.textContent = '';

    podium.forEach((entry, i) => {
      const card = document.createElement('div');
      card.className = `podium-card tier-${entry.tier}`;
      card.style.animationDelay = `${i * 0.14}s`;
      const meta = COLOR_META[entry.color];

      card.innerHTML = `
        <div class="podium-rank-col">
          <span class="podium-rank-icon">${entry.rankIcon}</span>
          <span class="podium-rank-text">${entry.rankLabel}</span>
        </div>
        <div class="podium-main-col">
          <div class="podium-title-row">
            <span class="podium-badge">${entry.badge}</span>
            <span class="podium-title">${this._escapeHtml(entry.title)}</span>
          </div>
          <div class="podium-subtitle">${this._escapeHtml(entry.subtitle)}</div>
          <div class="podium-player-row">
            <span class="podium-color-dot" style="background:${meta.hex}"></span>
            <span class="podium-player-name">${this._escapeHtml(entry.name)}</span>
            <span class="podium-stats">⚔️ ${entry.captures} captures</span>
          </div>
        </div>
      `;
      this.podiumContainer.appendChild(card);
    });

    this.resultsModal.classList.remove('hidden');
  }

  hideResults() {
    this.resultsModal.classList.add('hidden');
  }

  setShareFeedback(msg) {
    this.shareFeedbackEl.textContent = msg;
  }

  _escapeHtml(str) {
    return String(str)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  _escapeAttr(str) {
    return this._escapeHtml(str);
  }
}
