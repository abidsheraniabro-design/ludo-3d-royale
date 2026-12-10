import {
  COLOR_META,
  GLASSES_DURATION_MS,
  SEATS_BY_COUNT,
  TOKEN_STYLES,
  TURN_DURATION_SEC,
} from './constants.js';

const PIP_MAP = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

function renderDicePipsHTML(value) {
  const active = new Set(PIP_MAP[value] || []);
  let html = '';
  for (let i = 0; i < 9; i++) {
    const isRedOne = value === 1 && i === 4;
    html += `<span class="dice-pip ${active.has(i) ? 'on' : ''} ${isRedOne ? 'pip-one' : ''}"></span>`;
  }
  return html;
}

export class UIController {
  constructor(handlers) {
    this.handlers = handlers;

    // Setup Modal
    this.setupModal = document.getElementById('setup-modal');
    this.tokenBtns = Array.from(document.querySelectorAll('[data-token-style]'));
    this.modeBtns = Array.from(document.querySelectorAll('[data-game-mode]'));
    this.countBtns = Array.from(document.querySelectorAll('[data-player-count]'));
    this.playerRowsContainer = document.getElementById('setup-player-rows');
    this.startMatchBtn = document.getElementById('start-match-btn');

    // Game Screen & Per-Player Dice Docks
    this.gameLayer = document.getElementById('game-layer');
    this.docks = new Map();
    for (const color of ['red', 'green', 'blue', 'yellow']) {
      this.docks.set(color, document.getElementById(`dock-${color}`));
    }

    this.statusBarText = document.getElementById('status-bar-text');
    this.toastBanner = document.getElementById('toast-banner');

    // Top controls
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
    this.selectedTokenStyle = 'pin';
    this.selectedMode = 'classic';
    this.selectedCount = 2;
    this.seatConfigs = this._defaultSeatConfigs(2);

    this.glassesTimers = new Map();
    this.toastTimeout = null;

    this._bindEvents();
    this.renderSetupRows();
    this._startGlassesTick();
  }

  _defaultSeatConfigs(count) {
    const seats = SEATS_BY_COUNT[count];
    return seats.map((color, idx) => ({
      index: idx,
      color,
      name: '',
      confirmedName: null,
      skipped: false,
      type: idx === 0 ? 'human' : 'ai',
      difficulty: 'medium',
    }));
  }

  _bindEvents() {
    this.tokenBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedTokenStyle = btn.dataset.tokenStyle;
        this.tokenBtns.forEach((b) => b.classList.toggle('active', b === btn));
        this.handlers.onTokenStyleChange(this.selectedTokenStyle);
      });
    });

    this.modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedMode = btn.dataset.gameMode;
        this.modeBtns.forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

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
      this.handlers.onStartMatch(finalConfigs, {
        mode: this.selectedMode,
        tokenStyle: this.selectedTokenStyle,
      });
    });

    // Each player's own dice button triggers roll for THAT player's color
    for (const [color, dockEl] of this.docks.entries()) {
      const diceBtn = dockEl.querySelector('.player-dice-btn');
      if (diceBtn) {
        diceBtn.addEventListener('click', () => this.handlers.onRollClick(color));
      }
    }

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
            <span>${meta.name} (${defaultName})</span>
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
            maxlength="12"
            class="setup-name-input"
            placeholder="Name (${defaultName})"
            value="${this._escapeHtml(cfg.confirmedName || cfg.name)}"
          />
          <button type="button" class="btn-ok">OK / Confirm</button>
          <button type="button" class="btn-skip">Skip</button>
        </div>
        <div class="setup-saved-note">
          ${
            cfg.confirmedName
              ? `Saved on tokens: <strong>${this._escapeHtml(cfg.confirmedName)}</strong>${cfg.skipped ? ' (Default)' : ' ✓'}`
              : `Tap OK to lock name, or Skip for "${defaultName}"`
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
        noteEl.innerHTML = `Tap OK to lock name, or Skip for "${defaultName}"`;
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
    this.gameLayer.classList.add('hidden');
    this.resultsModal.classList.add('hidden');
  }

  hideSetup() {
    this.setupModal.classList.add('hidden');
    this.gameLayer.classList.remove('hidden');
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
    const totalTokens = state.players[0]?.tokens.length || 4;

    for (const [color, dock] of this.docks.entries()) {
      const player = state.players.find((p) => p.color === color);
      dock.classList.toggle('seat-empty', !player);
      dock.classList.remove('is-active-turn', 'is-finished', 'can-roll');

      if (!player) continue;

      const isTurn = player.index === state.currentTurnIndex && state.phase !== 'GAME_OVER';
      dock.classList.toggle('is-active-turn', isTurn);
      dock.classList.toggle('is-finished', player.finished);

      const homeCount = player.tokens.filter((t) => t.progress === 56).length;
      dock.querySelector('.dock-name').textContent = player.name;
      dock.querySelector('.dock-sub').textContent =
        `${player.type === 'ai' ? 'BOT' : 'HUMAN'} · 🏠${homeCount}/${totalTokens} · ⚔️${player.captures}`;

      const diceBtn = dock.querySelector('.player-dice-btn');
      const canHumanRoll = isTurn && state.phase === 'WAIT_ROLL' && player.type === 'human';
      dock.classList.toggle('can-roll', canHumanRoll);
      diceBtn.disabled = !canHumanRoll;

      if (!isTurn) {
        const fill = dock.querySelector('.dock-timer-fill');
        if (fill) fill.style.width = '0%';
      }
    }
  }

  setPlayerDiceValue(color, value) {
    const dock = this.docks.get(color);
    if (!dock) return;
    const faceEl = dock.querySelector('.dice-face-grid');
    if (!faceEl) return;
    faceEl.innerHTML = renderDicePipsHTML(value);
  }

  resetAllDiceFaces() {
    for (const color of ['red', 'green', 'blue', 'yellow']) {
      this.setPlayerDiceValue(color, 1);
    }
  }

  async animatePlayerDiceRoll(color, finalValue) {
    const dock = this.docks.get(color);
    if (!dock) return;
    const diceBtn = dock.querySelector('.player-dice-btn');
    const faceEl = dock.querySelector('.dice-face-grid');
    if (!diceBtn || !faceEl) return;

    diceBtn.classList.add('rolling');
    const frames = [1, 4, 2, 6, 3, 5, 2, 4, finalValue];
    for (let i = 0; i < frames.length; i++) {
      faceEl.innerHTML = renderDicePipsHTML(frames[i]);
      await new Promise((r) => setTimeout(r, 48));
    }
    diceBtn.classList.remove('rolling');
    faceEl.innerHTML = renderDicePipsHTML(finalValue);
  }

  setTurnStatus(text) {
    this.statusBarText.textContent = text;
  }

  updateTurnTimer(activeColor, secondsLeft, totalSeconds = TURN_DURATION_SEC) {
    const dock = this.docks.get(activeColor);
    if (!dock) return;
    const fill = dock.querySelector('.dock-timer-fill');
    if (!fill) return;
    const pct = Math.max(0, Math.min(100, (secondsLeft / totalSeconds) * 100));
    fill.style.width = `${pct}%`;
    fill.classList.toggle('urgent', secondsLeft <= 6);
  }

  /**
   * Big crying emoji 😭 / 😢 popping up above victim's corner dock with shake + fade.
   */
  triggerCornerCry(color) {
    const dock = this.docks.get(color);
    if (!dock) return;
    const slot = dock.querySelector('.dock-reaction-slot');
    if (!slot) return;

    const cryEl = document.createElement('div');
    cryEl.className = 'reaction-cry-pop';
    cryEl.innerHTML = `<span>😭</span><small>😢 Ouch!</small>`;
    slot.appendChild(cryEl);
    setTimeout(() => cryEl.remove(), 2500);
  }

  /**
   * Cool glasses 😎 above capturer's corner dock for exact 25 seconds with countdown ring.
   */
  triggerCornerGlasses(color, durationMs = GLASSES_DURATION_MS) {
    const dock = this.docks.get(color);
    if (!dock) return;
    const slot = dock.querySelector('.dock-reaction-slot');
    if (!slot) return;

    const prev = slot.querySelector('.reaction-glasses-badge');
    if (prev) prev.remove();

    const badge = document.createElement('div');
    badge.className = 'reaction-glasses-badge';
    badge.innerHTML = `
      <svg class="glasses-ring-svg" viewBox="0 0 36 36">
        <circle class="ring-bg" cx="18" cy="18" r="15.5"></circle>
        <circle class="ring-fg" cx="18" cy="18" r="15.5"></circle>
      </svg>
      <span class="glasses-emoji">😎</span>
      <span class="glasses-timer">25s</span>
    `;
    slot.appendChild(badge);

    const ringFg = badge.querySelector('.ring-fg');
    const timerTxt = badge.querySelector('.glasses-timer');
    const circumference = 2 * Math.PI * 15.5;
    ringFg.style.strokeDasharray = `${circumference}`;
    ringFg.style.strokeDashoffset = '0';

    this.glassesTimers.set(color, {
      badge,
      ringFg,
      timerTxt,
      circumference,
      durationMs,
      expiresAt: Date.now() + durationMs,
    });
  }

  clearAllCornerGlasses() {
    for (const item of this.glassesTimers.values()) {
      item.badge.remove();
    }
    this.glassesTimers.clear();
  }

  _startGlassesTick() {
    setInterval(() => {
      const now = Date.now();
      for (const [color, item] of this.glassesTimers.entries()) {
        const rem = Math.max(0, item.expiresAt - now);
        if (rem <= 0) {
          item.badge.remove();
          this.glassesTimers.delete(color);
        } else {
          const frac = rem / item.durationMs;
          item.ringFg.style.strokeDashoffset = `${item.circumference * (1 - frac)}`;
          item.timerTxt.textContent = `${Math.ceil(rem / 1000)}s`;
        }
      }
    }, 100);
  }

  showToast(message, variant = 'info', durationMs = 2200) {
    clearTimeout(this.toastTimeout);
    this.toastBanner.textContent = message;
    this.toastBanner.className = `toast-banner visible variant-${variant}`;
    this.toastTimeout = setTimeout(() => {
      this.toastBanner.classList.remove('visible');
    }, durationMs);
  }

  setMuteState(muted) {
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
  }

  setHintState(enabled) {
    this.hintBtn.classList.toggle('active', enabled);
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
}
