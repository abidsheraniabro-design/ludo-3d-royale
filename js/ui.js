import {
  COLOR_META,
  GLASSES_DURATION_MS,
  SEATS_BY_COUNT,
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
    this.modeBtns = Array.from(document.querySelectorAll('[data-game-mode]'));
    this.countBtns = Array.from(document.querySelectorAll('[data-player-count]'));
    this.playerRowsContainer = document.getElementById('setup-player-rows');
    this.startMatchBtn = document.getElementById('start-match-btn');

    // Game Screen & 4 Corner Player Boxes (each with its own dice)
    this.gameLayer = document.getElementById('game-layer');
    this.playerBoxes = new Map();
    for (const color of ['red', 'green', 'blue', 'yellow']) {
      this.playerBoxes.set(color, document.getElementById(`player-box-${color}`));
    }

    // Per-Player Dice Boxes (one beside each home corner)
    this.playerDice = new Map();
    for (const color of ['red', 'green', 'blue', 'yellow']) {
      const btn = document.getElementById(`dice-${color}`);
      this.playerDice.set(color, {
        btn,
        face: btn ? btn.querySelector('.dice-face-grid') : null,
      });
    }
    this.diceValues = new Map();
    this.statusBarText = document.getElementById('status-bar-text');
    this.toastBanner = document.getElementById('toast-banner');

    // Bottom tools + menu popover
    this.menuBtn = document.getElementById('btn-menu');
    this.gameMenu = document.getElementById('game-menu');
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

    this.selectedMode = 'classic';
    this.selectedCount = 4;
    this.seatConfigs = this._defaultSeatConfigs(4);

    // Hidden 25s timers for 😎 (NO visual clock or ring!)
    this.glassesTimeouts = new Map();
    this.podiumTimeouts = [];
    this.toastTimeout = null;

    this._bindEvents();
    this.renderSetupRows();
  }

  _defaultSeatConfigs(count) {
    const seats = SEATS_BY_COUNT[count];
    return seats.map((color, idx) => ({
      index: idx,
      color,
      name: '',
      confirmed: false,
      skipped: false,
      type: idx === 0 ? 'human' : 'ai',
      difficulty: 'medium',
    }));
  }

  _bindEvents() {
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
      // Empty Name Rule: if blank or skipped, name stays "" so no label renders above baby token
      const finalConfigs = this.seatConfigs.map((cfg) => ({
        color: cfg.color,
        name: cfg.skipped ? '' : (cfg.name || '').trim(),
        type: cfg.type,
        difficulty: cfg.difficulty,
      }));
      this.hideSetup();
      this.handlers.onStartMatch(finalConfigs, { mode: this.selectedMode });
    });

    for (const [color, dice] of this.playerDice.entries()) {
      this.diceValues.set(color, 1);
      if (dice.face) dice.face.innerHTML = renderDicePipsHTML(1);
      dice.btn.addEventListener('click', () => {
        if (!dice.btn.disabled) this.handlers.onDiceClick(color);
      });
    }

    this.menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleMenu();
    });
    document.addEventListener('pointerdown', (e) => {
      if (this.gameMenu.classList.contains('hidden')) return;
      if (this.gameMenu.contains(e.target) || this.menuBtn.contains(e.target)) return;
      this.hideMenu();
    });

    this.hintBtn.addEventListener('click', () => {
      this.hideMenu();
      this.handlers.onToggleHint();
    });
    this.muteBtn.addEventListener('click', () => {
      this.hideMenu();
      this.handlers.onToggleMute();
    });
    this.pauseBtn.addEventListener('click', () => {
      this.hideMenu();
      this.handlers.onPause();
    });
    this.resumeBtn.addEventListener('click', () => this.handlers.onResume());
    this.restartBtn.addEventListener('click', () => {
      this.hideMenu();
      this.showRestartConfirm();
    });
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

    this.seatConfigs.forEach((cfg) => {
      const meta = COLOR_META[cfg.color];
      const box = document.createElement('div');
      box.className = `setup-corner-box color-${cfg.color} ${cfg.confirmed ? 'is-confirmed' : ''}`;

      box.innerHTML = `
        <div class="setup-box-head">
          <span class="setup-color-pill" style="background:${meta.hex}">👶 ${meta.name}</span>
          <div class="setup-type-controls">
            <select class="setup-select type-select" aria-label="${meta.name} type">
              <option value="human" ${cfg.type === 'human' ? 'selected' : ''}>Human</option>
              <option value="ai" ${cfg.type === 'ai' ? 'selected' : ''}>Bot</option>
            </select>
            <select class="setup-select diff-select ${cfg.type === 'ai' ? '' : 'hidden'}" aria-label="${meta.name} bot level">
              <option value="easy" ${cfg.difficulty === 'easy' ? 'selected' : ''}>Easy</option>
              <option value="medium" ${cfg.difficulty === 'medium' ? 'selected' : ''}>Med</option>
              <option value="hard" ${cfg.difficulty === 'hard' ? 'selected' : ''}>Hard</option>
            </select>
          </div>
        </div>
        <div class="setup-name-bar">
          <input
            type="text"
            maxlength="10"
            class="setup-name-input"
            placeholder="Name (optional)"
            value="${this._escapeHtml(cfg.name)}"
          />
          <button type="button" class="btn-ok">OK</button>
          <button type="button" class="btn-skip">Skip</button>
        </div>
        <div class="setup-saved-note">
          ${
            cfg.confirmed
              ? cfg.name
                ? `Label: <strong>${this._escapeHtml(cfg.name)}</strong> ✓`
                : 'No label on token ✓'
              : 'Leave blank / Skip = no token label'
          }
        </div>
      `;

      const typeSelect = box.querySelector('.type-select');
      const diffSelect = box.querySelector('.diff-select');
      const nameInput = box.querySelector('.setup-name-input');
      const okBtn = box.querySelector('.btn-ok');
      const skipBtn = box.querySelector('.btn-skip');
      const noteEl = box.querySelector('.setup-saved-note');

      typeSelect.addEventListener('change', () => {
        cfg.type = typeSelect.value;
        diffSelect.classList.toggle('hidden', cfg.type !== 'ai');
      });

      diffSelect.addEventListener('change', () => {
        cfg.difficulty = diffSelect.value;
      });

      nameInput.addEventListener('input', () => {
        cfg.name = nameInput.value;
        cfg.confirmed = false;
        cfg.skipped = false;
        box.classList.remove('is-confirmed');
        noteEl.textContent = 'Leave blank / Skip = no token label';
      });

      okBtn.addEventListener('click', () => {
        const val = nameInput.value.trim();
        cfg.name = val;
        cfg.confirmed = true;
        cfg.skipped = !val;
        nameInput.value = val;
        box.classList.add('is-confirmed');
        noteEl.innerHTML = val
          ? `Label: <strong>${this._escapeHtml(val)}</strong> ✓`
          : 'No label on token ✓';
      });

      skipBtn.addEventListener('click', () => {
        cfg.name = '';
        cfg.confirmed = true;
        cfg.skipped = true;
        nameInput.value = '';
        box.classList.add('is-confirmed');
        noteEl.textContent = 'Skipped — no label on token ✓';
      });

      this.playerRowsContainer.appendChild(box);
    });
  }

  showSetup() {
    this.hideMenu();
    this.setupModal.classList.remove('hidden');
    this.gameLayer.classList.add('hidden');
    this.resultsModal.classList.add('hidden');
  }

  hideSetup() {
    this.setupModal.classList.add('hidden');
    this.gameLayer.classList.remove('hidden');
  }

  toggleMenu() {
    this.gameMenu.classList.toggle('hidden');
  }

  hideMenu() {
    this.gameMenu.classList.add('hidden');
  }

  showPause() {
    this.hideMenu();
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

    for (const [color, box] of this.playerBoxes.entries()) {
      const player = state.players.find((p) => p.color === color);
      box.classList.toggle('seat-empty', !player);
      box.classList.remove('is-active-turn', 'is-finished');

      if (!player) continue;

      const isTurn = player.index === state.currentTurnIndex && state.phase !== 'GAME_OVER';
      box.classList.toggle('is-active-turn', isTurn);
      box.classList.toggle('is-finished', player.finished);

      const homeCount = player.tokens.filter((t) => t.progress === 56).length;
      const boxTitle = player.tokenLabel || COLOR_META[color].name;
      box.querySelector('.pbox-name').textContent = boxTitle;
      box.querySelector('.pbox-sub').textContent =
        `${player.type === 'ai' ? 'BOT' : 'YOU'} · 🏠${homeCount}/${totalTokens}`;
    }

    for (const [color, dice] of this.playerDice.entries()) {
      const player = state.players.find((p) => p.color === color);
      dice.btn.classList.toggle('hidden', !player);
      const isActive =
        !!player && player.index === state.currentTurnIndex && state.phase !== 'GAME_OVER';
      const canRoll = isActive && state.phase === 'WAIT_ROLL' && player.type === 'human';
      dice.btn.disabled = !canRoll;
      dice.btn.classList.toggle('can-roll', canRoll);
    }
  }

  resetDiceValues(value = 1) {
    for (const [color, dice] of this.playerDice.entries()) {
      this.diceValues.set(color, value);
      if (dice.face) dice.face.innerHTML = renderDicePipsHTML(value);
    }
  }

  setPlayerDiceValue(color, value) {
    const dice = this.playerDice.get(color);
    if (!dice || !dice.face) return;
    this.diceValues.set(color, value);
    dice.face.innerHTML = renderDicePipsHTML(value);
  }

  async animatePlayerDiceRoll(color, finalValue) {
    const dice = this.playerDice.get(color);
    if (!dice || !dice.face) return;
    // 11 frames x 60ms = 660ms (inside the 0.5-0.8s spec).
    const frames = [1, 4, 2, 6, 3, 5, 1, 6, 2, 4, finalValue];
    dice.btn.classList.add('rolling');
    for (let i = 0; i < frames.length; i++) {
      dice.face.innerHTML = renderDicePipsHTML(frames[i]);
      await new Promise((r) => setTimeout(r, 60));
    }
    dice.btn.classList.remove('rolling');
    this.setPlayerDiceValue(color, finalValue);
  }

  setTurnStatus(text) {
    this.statusBarText.textContent = text;
  }

  /**
   * Big crying baby emoji (👶😭) popping over victim's Player Box with shake & fade-out.
   */
  triggerCornerCry(color) {
    const box = this.playerBoxes.get(color);
    if (!box) return;
    const slot = box.querySelector('.pbox-reaction-slot');
    if (!slot) return;

    const cryEl = document.createElement('div');
    cryEl.className = 'reaction-cry-pop';
    cryEl.textContent = '👶😭';
    slot.appendChild(cryEl);
    setTimeout(() => cryEl.remove(), 2400);
  }

  /**
   * Cool Glasses (😎) on capturer's Player Box for exact 25 seconds.
   * Hidden Timer Rule: NO visible timer, clock, or ring — fades out cleanly after 25s.
   */
  triggerCornerGlasses(color, durationMs = GLASSES_DURATION_MS) {
    const box = this.playerBoxes.get(color);
    if (!box) return;
    const slot = box.querySelector('.pbox-reaction-slot');
    if (!slot) return;

    const existing = this.glassesTimeouts.get(color);
    if (existing) {
      clearTimeout(existing.fadeTimer);
      clearTimeout(existing.removeTimer);
      existing.el.remove();
      this.glassesTimeouts.delete(color);
    }

    const glassesEl = document.createElement('div');
    glassesEl.className = 'reaction-glasses-only';
    glassesEl.textContent = '😎';
    slot.appendChild(glassesEl);

    const fadeDelay = Math.max(0, durationMs - 450);
    const fadeTimer = setTimeout(() => {
      glassesEl.classList.add('fade-out');
    }, fadeDelay);

    const removeTimer = setTimeout(() => {
      glassesEl.remove();
      this.glassesTimeouts.delete(color);
    }, durationMs);

    this.glassesTimeouts.set(color, { el: glassesEl, fadeTimer, removeTimer });
  }

  clearAllCornerGlasses() {
    for (const item of this.glassesTimeouts.values()) {
      clearTimeout(item.fadeTimer);
      clearTimeout(item.removeTimer);
      item.el.remove();
    }
    this.glassesTimeouts.clear();
  }

  showToast(message, variant = 'info', durationMs = 2100) {
    clearTimeout(this.toastTimeout);
    this.toastBanner.textContent = message;
    this.toastBanner.className = `toast-banner visible variant-${variant}`;
    this.toastTimeout = setTimeout(() => {
      this.toastBanner.classList.remove('visible');
    }, durationMs);
  }

  setMuteState(muted) {
    const icon = this.muteBtn.querySelector('.menu-icon');
    if (icon) icon.textContent = muted ? '🔇' : '🔊';
  }

  setHintState(enabled) {
    this.hintBtn.classList.toggle('active', enabled);
  }

  showResults(podium, onRevealEntry) {
    this.podiumTimeouts.forEach((t) => clearTimeout(t));
    this.podiumTimeouts = [];
    this.podiumContainer.innerHTML = '';
    this.shareFeedbackEl.textContent = '';
    this.resultsModal.classList.remove('hidden');

    podium.forEach((entry, i) => {
      const t = setTimeout(() => {
        const card = document.createElement('div');
        card.className = `podium-card tier-${entry.tier}`;
        const meta = COLOR_META[entry.color];
        const displayName = entry.tokenLabel || entry.name;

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
              <span class="podium-player-name">${this._escapeHtml(displayName)}</span>
              <span class="podium-stats">⚔️ ${entry.captures}</span>
            </div>
          </div>
        `;
        this.podiumContainer.appendChild(card);
        if (onRevealEntry) onRevealEntry(entry, i);
      }, i * 520);
      this.podiumTimeouts.push(t);
    });
  }

  hideResults() {
    this.podiumTimeouts.forEach((t) => clearTimeout(t));
    this.podiumTimeouts = [];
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
