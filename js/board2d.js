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
    this.tokenStyle = 'pin';
    this.validMoves = [];
    this.hintTokenId = null;

    // Animated token overrides: tokenId -> { col, row, lift, scale }
    this.animOverrides = new Map();
    this.skipLayoutTokenIds = new Set();
    this.shockwaves = [];
    this.confetti = [];
    this.hitTargets = []; // [{ tokenId, x, y, r }]

    this.boardSize = 600;
    this.cellSize = 40;
    this.dpr = 1;

    this._bindEvents();
    this.resize();
    this._loop();
  }

  setTokenStyle(styleId) {
    this.tokenStyle = styleId || 'pin';
  }

  syncTokensForMatch(players) {
    this.players = players;
    this.validMoves = [];
    this.hintTokenId = null;
    this.animOverrides.clear();
    this.skipLayoutTokenIds.clear();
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

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const size = Math.max(240, Math.floor(Math.min(rect.width, rect.height)));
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

      // Check movable tokens first (reverse order so top-most wins)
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

      const duration = isOpening ? 280 : 128;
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
            scale: 1 + arc * 0.16,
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

  animateCaptureReturn(captureDetail) {
    const startCoord = captureDetail.coord;
    const endCoord = COLOR_META[captureDetail.victimColor].baseSlots[captureDetail.victimSlot];

    // Shockwave ring
    this.shockwaves.push({
      col: startCoord.col,
      row: startCoord.row,
      startTime: performance.now(),
      duration: 500,
    });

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
          lift: arc * this.cellSize * 1.3,
          scale: 1 + arc * 0.25,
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
    for (let i = 0; i < 85; i++) {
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
        maxLife: 130,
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

    // 1. Base board background
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, S, S);

    // 2. Draw 52 outer track cells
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

    // 3. Draw 4 colored home stretches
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

    // 4. Draw 4 Corner Yards (6x6)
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

      // White inner square card
      const pad = C * 0.96;
      this._roundRect(ctx, x + pad, y + pad, w - pad * 2, w - pad * 2, C * 0.28);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // 4 colored base circles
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

    // 6. Destination Target Rings for valid moves
    for (const move of this.validMoves) {
      const tokColor = move.tokenId.split('_')[0];
      const dest = getTokenBoardCoord(tokColor, move.toProgress, 0);
      const dx = (dest.col + 0.5) * C;
      const dy = (dest.row + 0.5) * C;
      const isHint = move.tokenId === this.hintTokenId;
      const pulse = 1 + Math.sin(now * 0.008) * 0.12;

      ctx.beginPath();
      ctx.arc(dx, dy, C * 0.36 * pulse, 0, Math.PI * 2);
      ctx.strokeStyle = isHint ? '#00f5d4' : '#facc15';
      ctx.lineWidth = isHint ? 3 : 2.2;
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

    // 8. Draw Tokens + Small Name Labels
    this._drawAllTokens(ctx, C, now);

    // 9. Win Confetti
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

    // Draw non-movable first, then movable/moving on top
    drawQueue.sort((a, b) => Number(a.isMovable || a.isMoving) - Number(b.isMovable || b.isMoving));

    for (const item of drawQueue) {
      const radius = C * 0.36 * item.scale;
      const drawY = item.y - item.lift;

      // Shadow
      ctx.beginPath();
      ctx.ellipse(item.x, item.y + radius * 0.36, radius * 0.85, radius * 0.42, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
      ctx.fill();

      // Movable / Hint Halo
      if (item.isMovable) {
        const pulse = 1 + Math.sin(now * 0.009) * 0.15;
        ctx.beginPath();
        ctx.arc(item.x, drawY, radius * 1.38 * pulse, 0, Math.PI * 2);
        ctx.strokeStyle = item.isHint ? '#00f5d4' : '#fde047';
        ctx.lineWidth = item.isHint ? 3.2 : 2.5;
        ctx.stroke();
      }

      // Draw Token Shape
      this._drawTokenShape(ctx, item.x, drawY, radius, COLOR_META[item.tok.color]);

      // Small readable Name Tag directly below token (or above if bottom edge)
      const labelY = item.tok.progress === -1 ? drawY + radius * 1.15 : drawY - radius * 1.35;
      this._drawTokenNameTag(ctx, item.x, labelY, item.player.name, COLOR_META[item.tok.color]);

      this.hitTargets.push({
        tokenId: item.tok.id,
        x: item.x,
        y: drawY,
        r: Math.max(radius * 1.25, 16),
      });
    }
  }

  _drawTokenShape(ctx, x, y, r, meta) {
    if (this.tokenStyle === 'disc') {
      ctx.beginPath();
      ctx.arc(x, y, r * 1.04, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, y, r * 0.74, 0, Math.PI * 2);
      ctx.fillStyle = meta.hex;
      ctx.fill();
      this._drawStar(x, y, r * 0.44, '#ffffff', false);
      return;
    }

    if (this.tokenStyle === 'crown') {
      ctx.beginPath();
      ctx.arc(x, y, r * 1.02, 0, Math.PI * 2);
      ctx.fillStyle = meta.hex;
      ctx.fill();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Mini crown
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(x - r * 0.46, y + r * 0.28);
      ctx.lineTo(x - r * 0.52, y - r * 0.25);
      ctx.lineTo(x - r * 0.20, y + r * 0.04);
      ctx.lineTo(x, y - r * 0.36);
      ctx.lineTo(x + r * 0.20, y + r * 0.04);
      ctx.lineTo(x + r * 0.52, y - r * 0.25);
      ctx.lineTo(x + r * 0.46, y + r * 0.28);
      ctx.closePath();
      ctx.fill();
      return;
    }

    if (this.tokenStyle === 'gem') {
      ctx.beginPath();
      ctx.moveTo(x, y - r * 1.12);
      ctx.lineTo(x + r * 0.98, y);
      ctx.lineTo(x, y + r * 1.12);
      ctx.lineTo(x - r * 0.98, y);
      ctx.closePath();
      ctx.fillStyle = meta.hex;
      ctx.fill();
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x, y - r * 0.55);
      ctx.lineTo(x + r * 0.48, y);
      ctx.lineTo(x, y + r * 0.55);
      ctx.lineTo(x - r * 0.48, y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fill();
      return;
    }

    // Default: Classic Ludo King Teardrop Pin (matching screenshot!)
    const pinY = y - r * 0.34;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y + r * 0.85);
    ctx.bezierCurveTo(
      x - r * 1.15,
      pinY + r * 0.35,
      x - r * 1.05,
      pinY - r * 1.05,
      x,
      pinY - r * 1.05
    );
    ctx.bezierCurveTo(
      x + r * 1.05,
      pinY - r * 1.05,
      x + r * 1.15,
      pinY + r * 0.35,
      x,
      y + r * 0.85
    );
    ctx.closePath();

    const grad = ctx.createLinearGradient(x - r, pinY - r, x + r, y + r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Colored inner gem
    ctx.beginPath();
    ctx.arc(x, pinY - r * 0.08, r * 0.56, 0, Math.PI * 2);
    ctx.fillStyle = meta.hex;
    ctx.fill();
    ctx.strokeStyle = meta.darkHex;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Specular highlight
    ctx.beginPath();
    ctx.arc(x - r * 0.16, pinY - r * 0.25, r * 0.17, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fill();
    ctx.restore();
  }

  _drawTokenNameTag(ctx, x, y, name, meta) {
    const label = (name || '').slice(0, 10);
    ctx.save();
    ctx.font = `700 ${Math.max(8, Math.floor(this.cellSize * 0.24))}px system-ui, sans-serif`;
    const textW = ctx.measureText(label).width;
    const padX = 4;
    const pillW = textW + padX * 2;
    const pillH = Math.max(11, Math.floor(this.cellSize * 0.31));
    const px = Math.max(2, Math.min(this.boardSize - pillW - 2, x - pillW / 2));
    const py = Math.max(2, Math.min(this.boardSize - pillH - 2, y - pillH / 2));

    this._roundRect(ctx, px, py, pillW, pillH, 4);
    ctx.fillStyle = 'rgba(9, 17, 32, 0.86)';
    ctx.fill();
    ctx.strokeStyle = meta.lightHex;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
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
