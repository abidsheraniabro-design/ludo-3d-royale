import {
  COLOR_META,
  STAR_INDICES,
  TRACK_CELLS,
} from './constants.js';
import { getTokenBoardCoord } from './engine.js';

export class Board2D {
  constructor(canvasEl, callbacks = {}) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.callbacks = callbacks; // { onTokenClick(tokenId) }

    this.players = [];
    this.tokenStyle = 'baby';
    this.validMoves = [];
    this.hintTokenId = null;

    this.animOverrides = new Map();
    this.skipLayoutTokenIds = new Set();
    this.shockwaves = [];
    this.cryPopups = []; // [{ col, row, startTime, duration }]
    this.confetti = [];
    this.hitTargets = [];

    this.boardSize = 600;
    this.cellSize = 40;
    this.dpr = 1;

    this._bindEvents();
    this.resize();
    this._loop();
  }

  setTokenStyle(styleId) {
    this.tokenStyle = styleId || 'baby';
  }

  syncTokensForMatch(players) {
    this.players = players;
    this.validMoves = [];
    this.hintTokenId = null;
    this.animOverrides.clear();
    this.skipLayoutTokenIds.clear();
    this.cryPopups = [];
  }

  updatePlayersState(players) {
    this.players = players;
  }

  highlightValidMoves(players, validMoves, hintTokenId = null) {
    this.players = players;
    this.validMoves = validMoves || [];
    this.hintTokenId = hintTokenId;
  }

  clearHighlights() {
    this.validMoves = [];
    this.hintTokenId = null;
  }

  /**
   * Unity Canvas Scaler equivalent (1080x1920, Match=0 width-based -> 1036x1036 = 95.93% ≈ 96% width).
   * Guarantees strict 1:1 square aspect ratio.
   */
  resize() {
    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 640;

    // 1036 / 1080 = 0.95926 (96% of screen width)
    const targetByWidth = Math.floor(vw * (1036 / 1080));
    const parent = this.canvas.parentElement?.parentElement;
    const availH = parent ? parent.clientHeight : vh * 0.62;
    const size = Math.max(220, Math.min(targetByWidth, Math.floor(availH > 180 ? availH : vh * 0.65)));

    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.boardSize = size;
    this.cellSize = size / 15;

    this.canvas.style.width = `${size}px`;
    this.canvas.style.height = `${size}px`;
    this.canvas.width = Math.floor(size * this.dpr);
    this.canvas.height = Math.floor(size * this.dpr);
  }

  _bindEvents() {
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.validMoves.length === 0) return;
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      const movableSet = new Set(this.validMoves.map((m) => m.tokenId));
      let bestHit = null;
      let bestDist = Infinity;

      for (let i = this.hitTargets.length - 1; i >= 0; i--) {
        const t = this.hitTargets[i];
        if (!movableSet.has(t.tokenId)) continue;
        const d = Math.hypot(px - t.x, py - t.y);
        if (d <= t.r * 1.45 && d < bestDist) {
          bestDist = d;
          bestHit = t.tokenId;
        }
      }

      if (bestHit && this.callbacks.onTokenClick) {
        this.callbacks.onTokenClick(bestHit);
      }
    });
  }

  async animateTokenMove(tokenId, color, slot, fromProgress, steps, onStepHop) {
    if (!steps || steps.length === 0) return;
    this.skipLayoutTokenIds.add(tokenId);

    let prevCoord = getTokenBoardCoord(color, fromProgress, slot);
    const isOpening = steps.length === 1 && fromProgress === -1;

    for (let i = 0; i < steps.length; i++) {
      const nextProgress = steps[i];
      const nextCoord = getTokenBoardCoord(color, nextProgress, slot);
      if (onStepHop) onStepHop(i, nextProgress);

      const duration = isOpening ? 270 : 128;
      const maxLift = isOpening ? this.cellSize * 0.85 : this.cellSize * 0.45;
      const startTime = performance.now();

      await new Promise((resolve) => {
        const tick = (now) => {
          const t = Math.min(1, (now - startTime) / duration);
          const col = prevCoord.col + (nextCoord.col - prevCoord.col) * t;
          const row = prevCoord.row + (nextCoord.row - prevCoord.row) * t;
          const arc = Math.sin(t * Math.PI);
          this.animOverrides.set(tokenId, {
            col,
            row,
            lift: arc * maxLift,
            scale: 1 + arc * 0.18,
          });
          if (t >= 1) {
            resolve();
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      });

      prevCoord = nextCoord;
    }

    this.animOverrides.delete(tokenId);
    this.skipLayoutTokenIds.delete(tokenId);
  }

  showTokenCryPopup(coord) {
    this.cryPopups.push({
      col: coord.col,
      row: coord.row,
      startTime: performance.now(),
      duration: 2100,
    });
  }

  animateCaptureReturn(captureDetail) {
    const startCoord = captureDetail.coord;
    const endCoord = COLOR_META[captureDetail.victimColor].baseSlots[captureDetail.victimSlot];

    this.shockwaves.push({
      col: startCoord.col,
      row: startCoord.row,
      startTime: performance.now(),
      duration: 520,
    });
    this.showTokenCryPopup(startCoord);

    this.skipLayoutTokenIds.add(captureDetail.victimTokenId);
    const startTime = performance.now();
    const duration = 480;

    return new Promise((resolve) => {
      const tick = (now) => {
        const t = Math.min(1, (now - startTime) / duration);
        const ease = 1 - Math.pow(1 - t, 2);
        const col = startCoord.col + (endCoord.col - startCoord.col) * ease;
        const row = startCoord.row + (endCoord.row - startCoord.row) * ease;
        const arc = Math.sin(t * Math.PI);
        this.animOverrides.set(captureDetail.victimTokenId, {
          col,
          row,
          lift: arc * this.cellSize * 1.25,
          scale: 1 + arc * 0.24,
        });
        if (t >= 1) {
          this.animOverrides.delete(captureDetail.victimTokenId);
          this.skipLayoutTokenIds.delete(captureDetail.victimTokenId);
          resolve();
        } else {
          requestAnimationFrame(tick);
        }
      };
      requestAnimationFrame(tick);
    });
  }

  launchWinConfetti() {
    const palette = ['#ef4444', '#22c55e', '#facc15', '#3b82f6', '#00f5d4', '#ffffff'];
    const cx = this.boardSize * 0.5;
    const cy = this.boardSize * 0.45;
    for (let i = 0; i < 90; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.2 + Math.random() * 5.2;
      this.confetti.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 3.5,
        w: 6 + Math.random() * 6,
        h: 4 + Math.random() * 5,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 0.25,
        color: palette[i % palette.length],
        life: 0,
        maxLife: 135,
      });
    }
  }

  _loop() {
    this._draw();
    requestAnimationFrame(() => this._loop());
  }

  _draw() {
    const ctx = this.ctx;
    const S = this.boardSize;
    const C = this.cellSize;
    const now = performance.now();

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, S, S);

    // 1. Base background
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, S, S);

    // 2. 52 outer track cells
    const startColorByIndex = { 0: 'red', 13: 'green', 26: 'yellow', 39: 'blue' };
    const arrowByTrackIndex = {
      50: { color: COLOR_META.red.hex, dir: 'right' },
      11: { color: COLOR_META.green.hex, dir: 'down' },
      24: { color: COLOR_META.yellow.hex, dir: 'left' },
      37: { color: COLOR_META.blue.hex, dir: 'up' },
    };

    TRACK_CELLS.forEach((cell, idx) => {
      const x = cell.col * C;
      const y = cell.row * C;

      if (startColorByIndex[idx]) {
        ctx.fillStyle = COLOR_META[startColorByIndex[idx]].hex;
      } else {
        ctx.fillStyle = '#f8fafc';
      }
      ctx.fillRect(x, y, C, C);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 0.85;
      ctx.strokeRect(x, y, C, C);

      if (startColorByIndex[idx]) {
        this._drawStar(x + C / 2, y + C / 2, C * 0.34, 'rgba(255,255,255,0.92)', false);
      } else if (STAR_INDICES.has(idx)) {
        this._drawStar(x + C / 2, y + C / 2, C * 0.34, '#475569', true);
      } else if (arrowByTrackIndex[idx]) {
        this._drawArrow(x + C / 2, y + C / 2, C * 0.28, arrowByTrackIndex[idx].dir, arrowByTrackIndex[idx].color);
      }
    });

    // 3. 4 colored home stretches
    for (const color of ['red', 'green', 'yellow', 'blue']) {
      const meta = COLOR_META[color];
      for (const cell of meta.homeStretch) {
        const x = cell.col * C;
        const y = cell.row * C;
        ctx.fillStyle = meta.hex;
        ctx.fillRect(x, y, C, C);
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 0.85;
        ctx.strokeRect(x, y, C, C);
      }
    }

    // 4. 4 Corner Yards (6x6)
    const yards = [
      { color: 'red', col: 0, row: 0 },
      { color: 'green', col: 9, row: 0 },
      { color: 'yellow', col: 9, row: 9 },
      { color: 'blue', col: 0, row: 9 },
    ];
    for (const ySpec of yards) {
      const meta = COLOR_META[ySpec.color];
      const x = ySpec.col * C;
      const y = ySpec.row * C;
      const w = 6 * C;

      ctx.fillStyle = meta.hex;
      ctx.fillRect(x, y, w, w);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x, y, w, w);

      const pad = C * 0.96;
      this._roundRect(ctx, x + pad, y + pad, w - pad * 2, w - pad * 2, C * 0.28);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 1;
      ctx.stroke();

      for (const slot of meta.baseSlots) {
        const cx = (slot.col + 0.5) * C;
        const cy = (slot.row + 0.5) * C;
        ctx.beginPath();
        ctx.arc(cx, cy, C * 0.44, 0, Math.PI * 2);
        ctx.fillStyle = meta.hex;
        ctx.fill();
        ctx.strokeStyle = meta.darkHex;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }

    // 5. Center 3x3 Home Triangles
    this._drawCenterTriangles(ctx, C);

    // 6. Glowing Target Rings for valid moves
    for (const move of this.validMoves) {
      const tokColor = move.tokenId.split('_')[0];
      const dest = getTokenBoardCoord(tokColor, move.toProgress, 0);
      const dx = (dest.col + 0.5) * C;
      const dy = (dest.row + 0.5) * C;
      const isHint = move.tokenId === this.hintTokenId;
      const pulse = 1 + Math.sin(now * 0.008) * 0.13;

      ctx.beginPath();
      ctx.arc(dx, dy, C * 0.36 * pulse, 0, Math.PI * 2);
      ctx.strokeStyle = isHint ? '#00f5d4' : '#facc15';
      ctx.lineWidth = isHint ? 3 : 2.3;
      ctx.stroke();
    }

    // 7. Shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      const t = (now - sw.startTime) / sw.duration;
      if (t >= 1) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc((sw.col + 0.5) * C, (sw.row + 0.5) * C, C * (0.4 + t * 1.4), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(239, 68, 68, ${1 - t})`;
      ctx.lineWidth = 3.5 * (1 - t);
      ctx.stroke();
    }

    // 8. Draw Cute Baby Tokens + Optional Small Semi-Transparent Name Labels
    this._drawAllTokens(ctx, C, now);

    // 9. Crying Baby Emoji Popups (👶😭) above captured token cell
    for (let i = this.cryPopups.length - 1; i >= 0; i--) {
      const pop = this.cryPopups[i];
      const t = (now - pop.startTime) / pop.duration;
      if (t >= 1) {
        this.cryPopups.splice(i, 1);
        continue;
      }
      const px = (pop.col + 0.5) * C + Math.sin(t * 28) * (1 - t) * 5;
      const py = (pop.row + 0.2) * C - t * C * 1.5;
      const alpha = t < 0.7 ? 1 : Math.max(0, 1 - (t - 0.7) / 0.3);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(C * 0.95)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('👶😭', px, py);
      ctx.restore();
    }

    // 10. Win Confetti
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const p = this.confetti[i];
      p.life += 1;
      p.vy += 0.14;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vRot;
      if (p.life >= p.maxLife || p.y > S + 20) {
        this.confetti.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawCenterTriangles(ctx, C) {
    const x0 = 6 * C;
    const y0 = 6 * C;
    const x1 = 9 * C;
    const y1 = 9 * C;
    const cx = 7.5 * C;
    const cy = 7.5 * C;

    const tris = [
      { color: COLOR_META.red.hex, pts: [[x0, y0], [x0, y1], [cx, cy]] },
      { color: COLOR_META.green.hex, pts: [[x0, y0], [x1, y0], [cx, cy]] },
      { color: COLOR_META.yellow.hex, pts: [[x1, y0], [x1, y1], [cx, cy]] },
      { color: COLOR_META.blue.hex, pts: [[x0, y1], [x1, y1], [cx, cy]] },
    ];

    for (const tri of tris) {
      ctx.beginPath();
      ctx.moveTo(tri.pts[0][0], tri.pts[0][1]);
      ctx.lineTo(tri.pts[1][0], tri.pts[1][1]);
      ctx.lineTo(tri.pts[2][0], tri.pts[2][1]);
      ctx.closePath();
      ctx.fillStyle = tri.color;
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }

  _drawAllTokens(ctx, C, now) {
    this.hitTargets = [];
    const movableSet = new Set(this.validMoves.map((m) => m.tokenId));
    const cellGroups = new Map();
    const animatedTokens = [];

    for (const player of this.players) {
      for (const tok of player.tokens) {
        if (this.skipLayoutTokenIds.has(tok.id) && this.animOverrides.has(tok.id)) {
          animatedTokens.push({ tok, player });
          continue;
        }
        const coord = getTokenBoardCoord(tok.color, tok.progress, tok.slot);
        const key = `${coord.col.toFixed(2)},${coord.row.toFixed(2)}`;
        if (!cellGroups.has(key)) cellGroups.set(key, []);
        cellGroups.get(key).push({ tok, player, coord });
      }
    }

    const drawQueue = [];

    for (const items of cellGroups.values()) {
      const count = items.length;
      const offsets =
        count === 1
          ? [[0, 0]]
          : count === 2
          ? [[-0.17, -0.06], [0.17, 0.06]]
          : count === 3
          ? [[-0.17, -0.14], [0.17, -0.14], [0, 0.16]]
          : [[-0.17, -0.16], [0.17, -0.16], [-0.17, 0.16], [0.17, 0.16]];
      const scale = count === 1 ? 1.0 : count === 2 ? 0.85 : 0.74;

      items.forEach(({ tok, player, coord }, i) => {
        const [ox, oy] = offsets[i % offsets.length];
        drawQueue.push({
          tok,
          player,
          x: (coord.col + 0.5 + ox) * C,
          y: (coord.row + 0.5 + oy) * C,
          lift: 0,
          scale,
          isMovable: movableSet.has(tok.id),
          isHint: tok.id === this.hintTokenId,
        });
      });
    }

    for (const { tok, player } of animatedTokens) {
      const anim = this.animOverrides.get(tok.id);
      drawQueue.push({
        tok,
        player,
        x: (anim.col + 0.5) * C,
        y: (anim.row + 0.5) * C,
        lift: anim.lift,
        scale: anim.scale,
        isMovable: false,
        isHint: false,
        isMoving: true,
      });
    }

    drawQueue.sort((a, b) => Number(a.isMovable || a.isMoving) - Number(b.isMovable || b.isMoving));

    for (const item of drawQueue) {
      const radius = C * 0.40 * item.scale;
      const drawY = item.y - item.lift;

      // Ground drop shadow
      ctx.beginPath();
      ctx.ellipse(item.x, item.y + radius * 0.42, radius * 0.86, radius * 0.4, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.fill();

      // Glowing ring on valid moves
      if (item.isMovable) {
        const pulse = 1 + Math.sin(now * 0.009) * 0.16;
        ctx.beginPath();
        ctx.arc(item.x, drawY, radius * 1.32 * pulse, 0, Math.PI * 2);
        ctx.strokeStyle = item.isHint ? '#00f5d4' : '#ffcf33';
        ctx.lineWidth = item.isHint ? 3.2 : 2.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(item.x, drawY, radius * 1.16 * pulse, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Draw Cute Chubby Baby Token!
      this._drawCuteBabyToken(ctx, item.x, drawY, radius, COLOR_META[item.tok.color]);

      // Empty Name Rule: ONLY render floating name label if tokenLabel is non-empty!
      if (item.player.tokenLabel) {
        const labelY = drawY - radius * 1.32;
        this._drawTokenNameTag(ctx, item.x, labelY, item.player.tokenLabel, COLOR_META[item.tok.color]);
      }

      this.hitTargets.push({
        tokenId: item.tok.id,
        x: item.x,
        y: drawY,
        r: Math.max(radius * 1.3, 17),
      });
    }
  }

  /**
   * Cute, chubby baby-faced avatar token with big sparkling eyes, rosy cheeks, and colored baby hood.
   */
  _drawCuteBabyToken(ctx, x, y, r, meta) {
    ctx.save();

    // 1. Colored chubby baby hoodie / ears
    ctx.beginPath();
    ctx.arc(x - r * 0.72, y - r * 0.38, r * 0.32, 0, Math.PI * 2);
    ctx.arc(x + r * 0.72, y - r * 0.38, r * 0.32, 0, Math.PI * 2);
    ctx.fillStyle = meta.hex;
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Outer colored chubby circle hood
    ctx.beginPath();
    ctx.arc(x, y, r * 0.98, 0, Math.PI * 2);
    const hoodGrad = ctx.createRadialGradient(x - r * 0.25, y - r * 0.3, r * 0.1, x, y, r);
    hoodGrad.addColorStop(0, meta.lightHex);
    hoodGrad.addColorStop(1, meta.hex);
    ctx.fillStyle = hoodGrad;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 2. Chubby baby face (warm soft peach)
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.08, r * 0.74, r * 0.68, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe2c6';
    ctx.fill();
    ctx.strokeStyle = meta.darkHex;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // 3. Cute little baby hair curl on forehead
    ctx.beginPath();
    ctx.arc(x, y - r * 0.44, r * 0.22, Math.PI * 0.1, Math.PI * 1.15);
    ctx.strokeStyle = '#6d4c41';
    ctx.lineWidth = Math.max(1.4, r * 0.14);
    ctx.lineCap = 'round';
    ctx.stroke();

    // 4. Rosy chubby cheeks
    ctx.fillStyle = 'rgba(255, 110, 140, 0.55)';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.42, y + r * 0.22, r * 0.16, r * 0.10, 0, 0, Math.PI * 2);
    ctx.ellipse(x + r * 0.42, y + r * 0.22, r * 0.16, r * 0.10, 0, 0, Math.PI * 2);
    ctx.fill();

    // 5. Big adorable sparkling eyes
    const eyeOffsets = [-r * 0.27, r * 0.27];
    const eyeY = y + r * 0.03;
    const eyeR = r * 0.20;
    for (const ex of eyeOffsets) {
      // Dark iris
      ctx.beginPath();
      ctx.arc(x + ex, eyeY, eyeR, 0, Math.PI * 2);
      ctx.fillStyle = '#111827';
      ctx.fill();

      // Big white catchlight
      ctx.beginPath();
      ctx.arc(x + ex - eyeR * 0.28, eyeY - eyeR * 0.3, eyeR * 0.38, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // Tiny second sparkle dot
      ctx.beginPath();
      ctx.arc(x + ex + eyeR * 0.3, eyeY + eyeR * 0.28, eyeR * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    // 6. Sweet tiny baby smile
    ctx.beginPath();
    ctx.arc(x, y + r * 0.27, r * 0.18, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = Math.max(1.2, r * 0.11);
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.restore();
  }

  _drawTokenNameTag(ctx, x, y, name, meta) {
    const label = (name || '').slice(0, 10);
    if (!label) return;
    ctx.save();
    ctx.font = `700 ${Math.max(7.5, Math.floor(this.cellSize * 0.21))}px system-ui, sans-serif`;
    const textW = ctx.measureText(label).width;
    const padX = 4;
    const pillW = textW + padX * 2;
    const pillH = Math.max(10, Math.floor(this.cellSize * 0.28));
    const px = Math.max(2, Math.min(this.boardSize - pillW - 2, x - pillW / 2));
    const py = Math.max(2, Math.min(this.boardSize - pillH - 2, y - pillH / 2));

    this._roundRect(ctx, px, py, pillW, pillH, 4);
    ctx.fillStyle = 'rgba(7, 17, 40, 0.58)'; // Very small, semi-transparent label
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 0.7;
    ctx.stroke();

    ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, px + pillW / 2, py + pillH / 2 + 0.4);
    ctx.restore();
  }

  _drawStar(cx, cy, r, color, outlineOnly = false) {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? r : r * 0.44;
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    if (outlineOnly) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.restore();
  }

  _drawArrow(cx, cy, size, dir, color) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    const rotMap = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };
    ctx.rotate(rotMap[dir] || 0);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-size, 0);
    ctx.lineTo(size * 0.85, 0);
    ctx.moveTo(size * 0.25, -size * 0.6);
    ctx.lineTo(size * 0.9, 0);
    ctx.lineTo(size * 0.25, size * 0.6);
    ctx.stroke();
    ctx.restore();
  }

  _roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
}
