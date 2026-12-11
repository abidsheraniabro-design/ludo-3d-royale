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
    this.tokenSprites = new Map();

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
    this.tokenSprites.clear();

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
    ctx.fillStyle = '#ffffff';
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
        ctx.fillStyle = '#ffffff';
      }
      ctx.fillRect(x, y, C, C);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(x, y, C, C);

      if (startColorByIndex[idx]) {
        this._drawStar(x + C / 2, y + C / 2, C * 0.34, 'rgba(255,255,255,0.92)', false);
      } else if (STAR_INDICES.has(idx)) {
        this._drawStar(x + C / 2, y + C / 2, C * 0.33, '#1f2937', true);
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
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 0.9;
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
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.fill();
        ctx.strokeStyle = meta.hex;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    }

    // 6. Center 3x3 Home Triangles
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

      // Soft ground drop shadow under the pin base
      ctx.save();
      ctx.translate(item.x, item.y + radius * 0.98);
      ctx.scale(1, 0.36);
      const groundShadow = ctx.createRadialGradient(
        0, 0, radius * 0.06,
        0, 0, radius * 0.84
      );
      groundShadow.addColorStop(0, 'rgba(0, 0, 0, 0.34)');
      groundShadow.addColorStop(0.52, 'rgba(0, 0, 0, 0.17)');
      groundShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.84, 0, Math.PI * 2);
      ctx.fillStyle = groundShadow;
      ctx.fill();
      ctx.restore();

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

      // Draw this player's own token design
      this._drawToken(ctx, item.x, drawY, radius, COLOR_META[item.tok.color]);

      // Empty Name Rule: ONLY render floating name label if tokenLabel is non-empty!
      if (item.player.tokenLabel) {
        const labelY = drawY - radius * 1.55;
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
   * Premium Google-Maps-pin token: circular head, tapered body, rounded tip,
   * thick silver rim, glossy colored face, white center, and colored base ring.
   * The geometry is identical for every color; only the palette changes.
   */
  _drawToken(ctx, x, y, r, meta) {
    // Cache each color/size as a sprite. The board repaints at 60fps, so
    // rebuilding every gradient and path per token would be too expensive.
    if (typeof document !== 'undefined') {
      const drawR = Math.max(3, Math.round(r * 2) / 2);
      const dpr = Math.max(1, Math.min(3, this.dpr || 1));
      const key = `${meta.hex}|${drawR}|${dpr}`;
      let sprite = this.tokenSprites.get(key);

      if (!sprite) {
        const spriteR = drawR * dpr;
        const spriteSize = Math.ceil(2.8 * spriteR);
        if (spriteSize > 0) {
          const spriteCanvas = document.createElement('canvas');
          spriteCanvas.width = spriteSize;
          spriteCanvas.height = spriteSize;
          const sctx = spriteCanvas.getContext('2d');
          const cx = spriteSize / 2;
          this._drawTokenBaseRing(sctx, cx, cx, spriteR, meta);
          this._drawPinBody(sctx, cx, cx, spriteR, meta);
          sprite = { canvas: spriteCanvas };
          this.tokenSprites.set(key, sprite);
        }
      }

      if (sprite) {
        const cssSize = 2.8 * drawR;
        ctx.drawImage(
          sprite.canvas,
          x - cssSize / 2,
          y - cssSize / 2,
          cssSize,
          cssSize
        );
        return;
      }
    }

    this._drawTokenBaseRing(ctx, x, y, r, meta);
    this._drawPinBody(ctx, x, y, r, meta);
  }

  _pinPath(ctx, x, y, r) {
    const headR = r * 0.58;
    const headCY = y - r * 0.34;
    const startAngle = Math.PI * 0.81;
    const endAngle = Math.PI * 0.19 + Math.PI * 2;
    const leftX = x + Math.cos(startAngle) * headR;
    const leftY = headCY + Math.sin(startAngle) * headR;

    ctx.beginPath();
    ctx.moveTo(leftX, leftY);
    ctx.arc(x, headCY, headR, startAngle, endAngle, false);

    // Right shoulder tapers smoothly into the rounded bottom tip.
    ctx.bezierCurveTo(
      x + r * 0.38, y + r * 0.42,
      x + r * 0.20, y + r * 0.80,
      x + r * 0.075, y + r * 0.94
    );
    ctx.quadraticCurveTo(x, y + r * 1.04, x - r * 0.075, y + r * 0.94);
    ctx.bezierCurveTo(
      x - r * 0.20, y + r * 0.80,
      x - r * 0.38, y + r * 0.42,
      leftX, leftY
    );
    ctx.closePath();
  }

  _drawTokenBaseRing(ctx, x, y, r, meta) {
    const baseY = y + r * 1.04;
    const rx = r * 0.54;
    const ry = r * 0.16;
    const ringW = Math.max(1.5, r * 0.13);

    ctx.save();
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.ellipse(x, baseY, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = meta.darkHex;
    ctx.lineWidth = ringW;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(x, baseY, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = meta.hex;
    ctx.lineWidth = ringW * 0.55;
    ctx.stroke();

    // Metallic glint along the top of the base ring.
    ctx.beginPath();
    ctx.ellipse(x, baseY, rx, ry, 0, Math.PI * 1.04, Math.PI * 1.96);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = Math.max(0.8, r * 0.032);
    ctx.stroke();

    ctx.restore();
  }

  _drawPinBody(ctx, x, y, r, meta) {
    const headR = r * 0.58;
    const headCY = y - r * 0.34;
    const rim = Math.max(1.8, r * 0.32);

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Thick metallic silver rim.
    const silver = ctx.createLinearGradient(
      x - r * 0.7, y - r * 1.0,
      x + r * 0.7, y + r * 1.1
    );
    silver.addColorStop(0, '#ffffff');
    silver.addColorStop(0.14, '#f1f5f9');
    silver.addColorStop(0.34, '#cbd5e1');
    silver.addColorStop(0.52, '#94a3b8');
    silver.addColorStop(0.68, '#e2e8f0');
    silver.addColorStop(0.84, '#a8b4c2');
    silver.addColorStop(1, '#64748b');

    this._pinPath(ctx, x, y, r);
    ctx.fillStyle = silver;
    ctx.fill();

    this._pinPath(ctx, x, y, r);
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.6)';
    ctx.lineWidth = rim + Math.max(0.9, r * 0.06);
    ctx.stroke();

    this._pinPath(ctx, x, y, r);
    ctx.strokeStyle = silver;
    ctx.lineWidth = rim;
    ctx.stroke();

    // Glossy colored face; covers the inner half of the stroke so the
    // metallic rim stays visible around the whole silhouette.
    const color = ctx.createLinearGradient(
      x - r * 0.5, headCY - headR,
      x + r * 0.55, y + r * 1.05
    );
    color.addColorStop(0, meta.lightHex);
    color.addColorStop(0.42, meta.hex);
    color.addColorStop(1, meta.darkHex);

    this._pinPath(ctx, x, y, r);
    ctx.fillStyle = color;
    ctx.fill();

    // Gloss, shading, and soft specular bloom clipped to the pin face.
    ctx.save();
    this._pinPath(ctx, x, y, r);
    ctx.clip();

    const gloss = ctx.createRadialGradient(
      x - r * 0.26, headCY - r * 0.28, r * 0.02,
      x - r * 0.12, headCY - r * 0.08, r * 1.02
    );
    gloss.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
    gloss.addColorStop(0.3, 'rgba(255, 255, 255, 0.2)');
    gloss.addColorStop(0.62, 'rgba(255, 255, 255, 0.035)');
    gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = gloss;
    ctx.fillRect(x - r * 1.3, y - r * 1.3, r * 2.6, r * 2.8);

    const shade = ctx.createLinearGradient(
      x - r * 0.45, y - r * 0.1,
      x + r * 0.5, y + r * 1.1
    );
    shade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    shade.addColorStop(0.55, 'rgba(0, 0, 0, 0.05)');
    shade.addColorStop(1, 'rgba(0, 0, 0, 0.32)');
    ctx.fillStyle = shade;
    ctx.fillRect(x - r * 1.3, y - r * 1.3, r * 2.6, r * 2.8);

    const bloom = ctx.createRadialGradient(
      x - r * 0.2, headCY - r * 0.25, 0,
      x - r * 0.2, headCY - r * 0.25, r * 0.34
    );
    bloom.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
    bloom.addColorStop(0.5, 'rgba(255, 255, 255, 0.16)');
    bloom.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = bloom;
    ctx.beginPath();
    ctx.arc(x - r * 0.2, headCY - r * 0.25, r * 0.34, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Beveled highlight where the colored face meets the silver rim.
    this._pinPath(ctx, x, y, r);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = Math.max(0.8, r * 0.05);
    ctx.stroke();

    // Small white circular center.
    const centerR = r * 0.19;
    const centerGrad = ctx.createRadialGradient(
      x - centerR * 0.35, headCY - centerR * 0.35, centerR * 0.08,
      x, headCY, centerR
    );
    centerGrad.addColorStop(0, '#ffffff');
    centerGrad.addColorStop(0.62, '#f8fafc');
    centerGrad.addColorStop(1, '#cbd5e1');

    ctx.beginPath();
    ctx.arc(x, headCY, centerR, 0, Math.PI * 2);
    ctx.fillStyle = centerGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.38)';
    ctx.lineWidth = Math.max(0.7, r * 0.026);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(
      x - centerR * 0.32, headCY - centerR * 0.34, centerR * 0.24,
      0, Math.PI * 2
    );
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fill();

    // Bright and dark reflections that sell the metallic rim.
    const rimRadius = headR + rim * 0.26;
    ctx.beginPath();
    ctx.arc(x, headCY, rimRadius, Math.PI * 1.02, Math.PI * 1.72);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.lineWidth = Math.max(0.9, r * 0.07);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, headCY, rimRadius, Math.PI * 0.14, Math.PI * 0.6);
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.22)';
    ctx.lineWidth = Math.max(0.7, r * 0.05);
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
