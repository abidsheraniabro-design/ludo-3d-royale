import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  COLOR_META,
  GLASSES_DURATION_MS,
  STAR_INDICES,
  TRACK_CELLS,
} from './constants.js';
import { getTokenBoardCoord } from './engine.js';

const CELL = 1.0;
const BOARD_TOP_Y = 0.28;

function boardToWorld(col, row) {
  return {
    x: (col - 7) * CELL,
    z: (row - 7) * CELL,
  };
}

// Target Euler rotations putting face 1..6 on +Y (top)
const DICE_FACE_ROTATIONS = {
  1: new THREE.Euler(0, 0, 0),
  2: new THREE.Euler(-Math.PI / 2, 0, 0),
  3: new THREE.Euler(0, 0, Math.PI / 2),
  4: new THREE.Euler(0, 0, -Math.PI / 2),
  5: new THREE.Euler(Math.PI / 2, 0, 0),
  6: new THREE.Euler(Math.PI, 0, 0),
};

function createStarTexture(bgColor = '#fff9e6', starColor = '#e09f1f') {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle inner ring
  ctx.strokeStyle = 'rgba(224, 159, 31, 0.35)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(64, 64, 46, 0, Math.PI * 2);
  ctx.stroke();

  // 5-pointed star
  ctx.fillStyle = starColor;
  ctx.beginPath();
  const cx = 64;
  const cy = 64;
  const outer = 34;
  const inner = 15;
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outer : inner;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStartArrowTexture(bgHex, arrowColor = '#ffffff') {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle star/circle badge on start tile
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(64, 64, 42, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = arrowColor;
  ctx.beginPath();
  ctx.arc(64, 64, 14, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDiceFaceTexture(value) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Warm ivory background
  const grad = ctx.createRadialGradient(128, 128, 20, 128, 128, 175);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, '#e8edf5');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle rounded border
  ctx.strokeStyle = '#d3dce8';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 236, 236);

  const pipPositions = {
    1: [[128, 128]],
    2: [
      [68, 68],
      [188, 188],
    ],
    3: [
      [68, 68],
      [128, 128],
      [188, 188],
    ],
    4: [
      [68, 68],
      [188, 68],
      [68, 188],
      [188, 188],
    ],
    5: [
      [68, 68],
      [188, 68],
      [128, 128],
      [68, 188],
      [188, 188],
    ],
    6: [
      [68, 58],
      [188, 58],
      [68, 128],
      [188, 128],
      [68, 198],
      [188, 198],
    ],
  };

  const radius = value === 1 ? 28 : 20;
  const fill = value === 1 ? '#e53935' : value === 6 ? '#1e293b' : '#263238';

  for (const [px, py] of pipPositions[value]) {
    // Pip shadow
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.arc(px, py + 3, radius, 0, Math.PI * 2);
    ctx.fill();

    // Pip body
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.fill();

    // Specular dot
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.arc(px - radius * 0.28, py - radius * 0.28, radius * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Board3D {
  constructor(containerEl, callbacks = {}) {
    this.container = containerEl;
    this.callbacks = callbacks; // { onTokenClick(tokenId), onDiceClick() }

    this.scene = new THREE.Scene();
    this.camera = null;
    this.renderer = null;
    this.labelRenderer = null;
    this.controls = null;

    this.tokenMeshes = new Map(); // tokenId -> { group, bodyMesh, ringMesh, hintMesh, labelObj, labelEl, baseScale }
    this.cornerAnchors = new Map(); // color -> THREE.Object3D
    this.cornerGlassesTimers = new Map(); // color -> { el, ringEl, textEl, expiresAt }
    this.targetRings = [];
    this.activeAnimations = [];
    this.confettiParticles = [];

    this.diceGroup = null;
    this.diceMesh = null;
    this.dicePadRing = null;
    this.diceRestPos = new THREE.Vector3(0, 0.72, 9.25);

    this.cameraMode = 'tilted'; // 'tilted' | 'top'
    this.cameraAnim = null;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = null;

    this.clock = new THREE.Clock();
    this.rafId = null;

    this._initScene();
    this._buildTableAndBoard();
    this._buildDice();
    this._bindEvents();
    this._animate();
  }

  _initScene() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 120);
    this._setInitialCameraPosition(w, h);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    // CSS2DRenderer for crisp always-facing token name labels & corner 3D emoji reactions
    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(w, h);
    this.labelRenderer.domElement.style.position = 'absolute';
    this.labelRenderer.domElement.style.inset = '0';
    this.labelRenderer.domElement.style.pointerEvents = 'none';
    this.container.appendChild(this.labelRenderer.domElement);

    // OrbitControls for smooth drag tilt & zoom
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0, 0.5);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 13;
    this.controls.maxDistance = 36;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minPolarAngle = 0.02;
    this.controls.update();

    // Lighting
    const hemi = new THREE.HemisphereLight(0xf6f9ff, 0x1b2842, 1.05);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff9ee, 1.45);
    keyLight.position.set(10, 22, 12);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 4;
    keyLight.shadow.camera.far = 50;
    const d = 13;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x8bb8ff, 0.55);
    rimLight.position.set(-12, 10, -12);
    this.scene.add(rimLight);
  }

  _getIdealDistance(w, h, mode) {
    const aspect = w / Math.max(1, h);
    if (aspect < 0.85) {
      return mode === 'top' ? 29.5 : 27.5;
    }
    if (aspect < 1.1) {
      return mode === 'top' ? 24.5 : 23.0;
    }
    return mode === 'top' ? 21.5 : 20.5;
  }

  _setInitialCameraPosition(w, h) {
    const dist = this._getIdealDistance(w, h, this.cameraMode);
    if (this.cameraMode === 'top') {
      this.camera.position.set(0, dist, 0.4);
    } else {
      this.camera.position.set(0, dist * 0.78, dist * 0.62);
    }
  }

  toggleCameraView() {
    this.cameraMode = this.cameraMode === 'tilted' ? 'top' : 'tilted';
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const dist = this._getIdealDistance(w, h, this.cameraMode);

    const targetPos =
      this.cameraMode === 'top'
        ? new THREE.Vector3(0, dist, 0.4)
        : new THREE.Vector3(0, dist * 0.78, dist * 0.62);

    this.cameraAnim = {
      from: this.camera.position.clone(),
      to: targetPos,
      elapsed: 0,
      duration: 0.48,
    };
    return this.cameraMode;
  }

  zoomCamera(deltaFactor) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const currentDist = offset.length();
    const nextDist = THREE.MathUtils.clamp(currentDist * deltaFactor, this.controls.minDistance, this.controls.maxDistance);
    offset.setLength(nextDist);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  _buildTableAndBoard() {
    const boardGroup = new THREE.Group();
    this.scene.add(boardGroup);

    // Subtle tabletop studio floor
    const tableMat = new THREE.MeshStandardMaterial({
      color: 0x0b1424,
      roughness: 0.85,
      metalness: 0.1,
    });
    const table = new THREE.Mesh(new THREE.CylinderGeometry(28, 28, 0.4, 48), tableMat);
    table.position.y = -0.55;
    table.receiveShadow = true;
    boardGroup.add(table);

    // Luxury wooden/gold outer frame
    const frameGeo = new RoundedBoxGeometry(16.6, 0.56, 16.6, 4, 0.22);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x2a1a12,
      roughness: 0.42,
      metalness: 0.18,
    });
    const frame = new THREE.Mesh(frameGeo, frameMat);
    frame.position.y = -0.05;
    frame.receiveShadow = true;
    frame.castShadow = true;
    boardGroup.add(frame);

    // Golden inner trim
    const trimGeo = new RoundedBoxGeometry(15.32, 0.48, 15.32, 3, 0.12);
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xd4a63a,
      roughness: 0.28,
      metalness: 0.72,
    });
    const trim = new THREE.Mesh(trimGeo, trimMat);
    trim.position.y = 0.02;
    boardGroup.add(trim);

    // White board substrate
    const basePlate = new THREE.Mesh(
      new THREE.BoxGeometry(15.02, 0.44, 15.02),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 })
    );
    basePlate.position.y = 0.04;
    basePlate.receiveShadow = true;
    boardGroup.add(basePlate);

    // 4 Corner Yards (6x6)
    const cornerSpecs = [
      { color: 'red', col: 2.5, row: 2.5 },
      { color: 'green', col: 11.5, row: 2.5 },
      { color: 'yellow', col: 11.5, row: 11.5 },
      { color: 'blue', col: 2.5, row: 11.5 },
    ];

    for (const c of cornerSpecs) {
      const meta = COLOR_META[c.color];
      const pos = boardToWorld(c.col, c.row);

      // Colored 6x6 outer yard
      const yard = new THREE.Mesh(
        new RoundedBoxGeometry(5.94, 0.12, 5.94, 3, 0.16),
        new THREE.MeshStandardMaterial({ color: meta.num, roughness: 0.38, metalness: 0.06 })
      );
      yard.position.set(pos.x, BOARD_TOP_Y - 0.02, pos.z);
      yard.receiveShadow = true;
      boardGroup.add(yard);

      // White inner yard card
      const inner = new THREE.Mesh(
        new RoundedBoxGeometry(4.15, 0.12, 4.15, 3, 0.22),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 })
      );
      inner.position.set(pos.x, BOARD_TOP_Y + 0.02, pos.z);
      inner.receiveShadow = true;
      boardGroup.add(inner);

      // 4 colored token slot discs
      for (const slot of meta.baseSlots) {
        const sp = boardToWorld(slot.col, slot.row);
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(0.46, 0.48, 0.05, 28),
          new THREE.MeshStandardMaterial({ color: meta.num, roughness: 0.35 })
        );
        disc.position.set(sp.x, BOARD_TOP_Y + 0.08, sp.z);
        disc.receiveShadow = true;
        boardGroup.add(disc);

        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.46, 0.035, 10, 28),
          new THREE.MeshStandardMaterial({ color: meta.darkNum, roughness: 0.3, metalness: 0.3 })
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(sp.x, BOARD_TOP_Y + 0.105, sp.z);
        boardGroup.add(ring);
      }

      // Anchor for corner 3D emoji reactions (😭 / 😎)
      const anchor = new THREE.Object3D();
      anchor.position.set(pos.x, 1.95, pos.z);
      this.scene.add(anchor);
      this.cornerAnchors.set(c.color, anchor);
    }

    // 52 Outer Track Cells
    const tileGeo = new RoundedBoxGeometry(0.94, 0.1, 0.94, 2, 0.06);
    const whiteTileMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 });
    const starTex = createStarTexture();
    const starMat = new THREE.MeshStandardMaterial({ map: starTex, roughness: 0.42 });

    const startColorByIndex = { 0: 'red', 13: 'green', 26: 'yellow', 39: 'blue' };

    TRACK_CELLS.forEach((cell, idx) => {
      const pos = boardToWorld(cell.col, cell.row);
      let mat = whiteTileMat;

      if (startColorByIndex[idx] !== undefined) {
        const meta = COLOR_META[startColorByIndex[idx]];
        mat = new THREE.MeshStandardMaterial({
          map: createStartArrowTexture(meta.hex),
          roughness: 0.4,
        });
      } else if (STAR_INDICES.has(idx)) {
        mat = starMat;
      }

      const tile = new THREE.Mesh(tileGeo, mat);
      tile.position.set(pos.x, BOARD_TOP_Y - 0.02, pos.z);
      tile.receiveShadow = true;
      boardGroup.add(tile);
    });

    // Home Stretches (5 colored tiles per player)
    for (const color of Object.keys(COLOR_META)) {
      const meta = COLOR_META[color];
      const stretchMat = new THREE.MeshStandardMaterial({
        color: meta.num,
        roughness: 0.36,
        metalness: 0.05,
      });
      for (const cell of meta.homeStretch) {
        const pos = boardToWorld(cell.col, cell.row);
        const tile = new THREE.Mesh(tileGeo, stretchMat);
        tile.position.set(pos.x, BOARD_TOP_Y - 0.015, pos.z);
        tile.receiveShadow = true;
        boardGroup.add(tile);
      }
    }

    // Center 3x3 Home Triangles
    this._buildCenterTriangles(boardGroup);
  }

  _buildCenterTriangles(boardGroup) {
    const triData = [
      { color: 'red', pts: [[-1.5, -1.5], [-1.5, 1.5], [0, 0]] },
      { color: 'green', pts: [[-1.5, -1.5], [1.5, -1.5], [0, 0]] },
      { color: 'yellow', pts: [[1.5, -1.5], [1.5, 1.5], [0, 0]] },
      { color: 'blue', pts: [[-1.5, 1.5], [1.5, 1.5], [0, 0]] },
    ];

    for (const tri of triData) {
      const meta = COLOR_META[tri.color];
      const [p0, p1, p2] = tri.pts;
      const geo = new THREE.BufferGeometry();
      const vertices = new Float32Array([
        p0[0], BOARD_TOP_Y + 0.04, p0[1],
        p1[0], BOARD_TOP_Y + 0.04, p1[1],
        p2[0], BOARD_TOP_Y + 0.16, p2[1],
      ]);
      geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          color: meta.num,
          roughness: 0.32,
          metalness: 0.12,
          side: THREE.DoubleSide,
        })
      );
      mesh.receiveShadow = true;
      boardGroup.add(mesh);
    }

    // Golden center crown medallion
    const medallion = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.42, 0.14, 24),
      new THREE.MeshStandardMaterial({ color: 0xf7c948, roughness: 0.25, metalness: 0.78 })
    );
    medallion.position.set(0, BOARD_TOP_Y + 0.15, 0);
    medallion.castShadow = true;
    boardGroup.add(medallion);
  }

  _buildDice() {
    // Sleek dice pad just in front of the board
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.25, 0.18, 32),
      new THREE.MeshStandardMaterial({ color: 0x162238, roughness: 0.35, metalness: 0.45 })
    );
    pad.position.set(this.diceRestPos.x, 0.09, this.diceRestPos.z);
    pad.receiveShadow = true;
    this.scene.add(pad);

    this.dicePadRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.12, 0.05, 12, 36),
      new THREE.MeshStandardMaterial({
        color: 0xf5b400,
        emissive: 0xf5b400,
        emissiveIntensity: 0.55,
        roughness: 0.25,
      })
    );
    this.dicePadRing.rotation.x = Math.PI / 2;
    this.dicePadRing.position.set(this.diceRestPos.x, 0.19, this.diceRestPos.z);
    this.scene.add(this.dicePadRing);

    this.diceGroup = new THREE.Group();
    this.diceGroup.position.copy(this.diceRestPos);
    this.scene.add(this.diceGroup);

    // 6 textured materials matching +X(3), -X(4), +Y(1), -Y(6), +Z(2), -Z(5)
    const faceOrder = [3, 4, 1, 6, 2, 5];
    const materials = faceOrder.map(
      (val) =>
        new THREE.MeshStandardMaterial({
          map: createDiceFaceTexture(val),
          roughness: 0.22,
          metalness: 0.05,
        })
    );

    const diceGeo = new RoundedBoxGeometry(1.06, 1.06, 1.06, 4, 0.14);
    this.diceMesh = new THREE.Mesh(diceGeo, materials);
    this.diceMesh.castShadow = true;
    this.diceMesh.receiveShadow = true;
    this.diceMesh.userData = { isDice: true };
    this.diceGroup.add(this.diceMesh);
  }

  setDiceHighlight(active, colorHex = '#f5b400') {
    if (!this.dicePadRing) return;
    const c = new THREE.Color(colorHex);
    this.dicePadRing.material.color.copy(c);
    this.dicePadRing.material.emissive.copy(c);
    this.dicePadRing.material.emissiveIntensity = active ? 0.9 : 0.18;
  }

  animateDiceRoll(value) {
    return new Promise((resolve) => {
      const targetEuler = DICE_FACE_ROTATIONS[value] || DICE_FACE_ROTATIONS[1];
      const startQuat = this.diceMesh.quaternion.clone();
      const targetQuat = new THREE.Quaternion().setFromEuler(targetEuler);

      // Multi-axis random spin before settling onto targetQuat
      const spinTurnsX = (Math.floor(Math.random() * 2) + 2) * Math.PI * 2;
      const spinTurnsY = (Math.floor(Math.random() * 2) + 1) * Math.PI * 2;
      const spinTurnsZ = (Math.floor(Math.random() * 2) + 1) * Math.PI * 2;

      this.activeAnimations.push({
        type: 'dice',
        elapsed: 0,
        duration: 0.68,
        startQuat,
        targetQuat,
        spinTurnsX,
        spinTurnsY,
        spinTurnsZ,
        onComplete: resolve,
      });
    });
  }

  /**
   * Build 3D pawn meshes + CSS2D name tags for all players in the match.
   */
  syncTokensForMatch(players) {
    // Clear previous tokens and target rings
    for (const item of this.tokenMeshes.values()) {
      if (item.labelObj && item.labelObj.parent) {
        item.labelObj.parent.remove(item.labelObj);
      }
      this.scene.remove(item.group);
    }
    this.tokenMeshes.clear();
    this.clearHighlights();
    this.clearCornerGlasses();

    // Sculpted pawn profile via LatheGeometry
    const points = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.32, 0.0),
      new THREE.Vector2(0.30, 0.12),
      new THREE.Vector2(0.18, 0.24),
      new THREE.Vector2(0.13, 0.44),
      new THREE.Vector2(0.20, 0.50),
      new THREE.Vector2(0.15, 0.56),
      new THREE.Vector2(0.21, 0.68),
      new THREE.Vector2(0.16, 0.80),
      new THREE.Vector2(0.0, 0.84),
    ];
    const pawnGeo = new THREE.LatheGeometry(points, 24);

    for (const player of players) {
      const meta = COLOR_META[player.color];
      for (const token of player.tokens) {
        const group = new THREE.Group();

        const bodyMat = new THREE.MeshStandardMaterial({
          color: meta.num,
          roughness: 0.26,
          metalness: 0.16,
        });
        const bodyMesh = new THREE.Mesh(pawnGeo, bodyMat);
        bodyMesh.castShadow = true;
        bodyMesh.receiveShadow = true;
        bodyMesh.userData = { tokenId: token.id };
        group.add(bodyMesh);

        // Metallic collar ring
        const collar = new THREE.Mesh(
          new THREE.TorusGeometry(0.17, 0.028, 8, 20),
          new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0.65 })
        );
        collar.rotation.x = Math.PI / 2;
        collar.position.y = 0.52;
        collar.userData = { tokenId: token.id };
        group.add(collar);

        // Glowing valid-move ring at feet
        const ringMesh = new THREE.Mesh(
          new THREE.RingGeometry(0.36, 0.49, 28),
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9,
          })
        );
        ringMesh.rotation.x = -Math.PI / 2;
        ringMesh.position.y = 0.04;
        ringMesh.visible = false;
        group.add(ringMesh);

        // Beginner Hint Halo ("BEST" ring)
        const hintMesh = new THREE.Mesh(
          new THREE.RingGeometry(0.50, 0.62, 28),
          new THREE.MeshBasicMaterial({
            color: 0x00f5d4,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.95,
          })
        );
        hintMesh.rotation.x = -Math.PI / 2;
        hintMesh.position.y = 0.05;
        hintMesh.visible = false;
        group.add(hintMesh);

        // Small always-camera-facing name label attached to token mesh via CSS2DObject
        const labelEl = document.createElement('div');
        labelEl.className = `token-name-tag color-${player.color}`;
        labelEl.textContent = player.name;
        const labelObj = new CSS2DObject(labelEl);
        labelObj.position.set(0, 1.02, 0);
        group.add(labelObj);

        this.scene.add(group);
        this.tokenMeshes.set(token.id, {
          tokenId: token.id,
          color: player.color,
          playerIndex: player.index,
          group,
          bodyMesh,
          ringMesh,
          hintMesh,
          labelObj,
          labelEl,
          isMovable: false,
          isHint: false,
        });
      }
    }

    this.layoutAllTokens(players);
  }

  /**
   * Position all tokens and cluster any tokens sharing the same cell so name labels stay readable.
   */
  layoutAllTokens(players, skipTokenIds = new Set()) {
    const cellGroups = new Map();

    for (const p of players) {
      for (const tok of p.tokens) {
        if (skipTokenIds.has(tok.id)) continue;
        const coord = getTokenBoardCoord(tok.color, tok.progress, tok.slot);
        const key = `${coord.col.toFixed(2)},${coord.row.toFixed(2)}`;
        if (!cellGroups.has(key)) cellGroups.set(key, []);
        cellGroups.get(key).push({ tok, coord });
      }
    }

    for (const items of cellGroups.values()) {
      const count = items.length;
      const offsets =
        count === 1
          ? [[0, 0]]
          : count === 2
          ? [[-0.20, -0.08], [0.20, 0.08]]
          : count === 3
          ? [[-0.20, -0.16], [0.20, -0.16], [0, 0.20]]
          : [[-0.20, -0.20], [0.20, -0.20], [-0.20, 0.20], [0.20, 0.20]];

      const scale = count === 1 ? 1.0 : count === 2 ? 0.84 : 0.72;

      items.forEach(({ tok, coord }, i) => {
        const entry = this.tokenMeshes.get(tok.id);
        if (!entry) return;
        const w = boardToWorld(coord.col, coord.row);
        const [ox, oz] = offsets[i % offsets.length];
        const baseY = tok.progress === -1 ? BOARD_TOP_Y + 0.11 : BOARD_TOP_Y + 0.05;
        entry.group.position.set(w.x + ox, baseY, w.z + oz);
        entry.group.scale.setScalar(scale);
      });
    }
  }

  /**
   * Highlight movable tokens + destination rings + optional beginner hint token.
   */
  highlightValidMoves(players, validMoves, hintTokenId = null) {
    this.clearHighlights();
    const movableMap = new Map(validMoves.map((m) => [m.tokenId, m]));

    for (const [tokenId, entry] of this.tokenMeshes.entries()) {
      const move = movableMap.get(tokenId);
      if (move) {
        entry.isMovable = true;
        entry.ringMesh.visible = true;
        entry.isHint = tokenId === hintTokenId;
        entry.hintMesh.visible = entry.isHint;

        // Add subtle target ring on destination cell
        const destCoord = getTokenBoardCoord(entry.color, move.toProgress, 0);
        const w = boardToWorld(destCoord.col, destCoord.row);
        const destRing = new THREE.Mesh(
          new THREE.RingGeometry(0.28, 0.42, 24),
          new THREE.MeshBasicMaterial({
            color: entry.isHint ? 0x00f5d4 : COLOR_META[entry.color].num,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.78,
          })
        );
        destRing.rotation.x = -Math.PI / 2;
        destRing.position.set(w.x, BOARD_TOP_Y + 0.075, w.z);
        this.scene.add(destRing);
        this.targetRings.push(destRing);
      }
    }
  }

  clearHighlights() {
    for (const entry of this.tokenMeshes.values()) {
      entry.isMovable = false;
      entry.isHint = false;
      entry.ringMesh.visible = false;
      entry.hintMesh.visible = false;
    }
    for (const ring of this.targetRings) {
      this.scene.remove(ring);
      ring.geometry.dispose();
      ring.material.dispose();
    }
    this.targetRings = [];
  }

  /**
   * Animate a token hopping square-by-square along its steps.
   */
  async animateTokenMove(tokenId, color, slot, fromProgress, steps, onStepHop) {
    const entry = this.tokenMeshes.get(tokenId);
    if (!entry || steps.length === 0) return;

    entry.group.scale.setScalar(1.0);

    // If opening from base, single smooth arc onto start cell
    let prevCoord = getTokenBoardCoord(color, fromProgress, slot);
    let prevY = fromProgress === -1 ? BOARD_TOP_Y + 0.11 : BOARD_TOP_Y + 0.05;

    for (let i = 0; i < steps.length; i++) {
      const nextProgress = steps[i];
      const nextCoord = getTokenBoardCoord(color, nextProgress, slot);
      const nextY = BOARD_TOP_Y + 0.05;

      const startPos = new THREE.Vector3(
        boardToWorld(prevCoord.col, prevCoord.row).x,
        prevY,
        boardToWorld(prevCoord.col, prevCoord.row).z
      );
      const endPos = new THREE.Vector3(
        boardToWorld(nextCoord.col, nextCoord.row).x,
        nextY,
        boardToWorld(nextCoord.col, nextCoord.row).z
      );

      if (i === 0) {
        entry.group.position.copy(startPos);
      }

      if (onStepHop) onStepHop(i, nextProgress);

      const hopDuration = steps.length === 1 && fromProgress === -1 ? 0.34 : 0.145;
      const hopHeight = steps.length === 1 && fromProgress === -1 ? 1.15 : 0.58;

      await new Promise((resolve) => {
        this.activeAnimations.push({
          type: 'hop',
          group: entry.group,
          startPos: entry.group.position.clone(),
          endPos,
          hopHeight,
          elapsed: 0,
          duration: hopDuration,
          onComplete: resolve,
        });
      });

      prevCoord = nextCoord;
      prevY = nextY;
    }
  }

  /**
   * Dramatic capture animation: shockwave + spiral knockback to home slot.
   */
  animateCaptureReturn(captureDetail) {
    const entry = this.tokenMeshes.get(captureDetail.victimTokenId);
    if (!entry) return Promise.resolve();

    // Shockwave ring at capture cell
    const capPos = boardToWorld(captureDetail.coord.col, captureDetail.coord.row);
    const shock = new THREE.Mesh(
      new THREE.RingGeometry(0.25, 0.45, 32),
      new THREE.MeshBasicMaterial({
        color: 0xff3b30,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
      })
    );
    shock.rotation.x = -Math.PI / 2;
    shock.position.set(capPos.x, BOARD_TOP_Y + 0.09, capPos.z);
    this.scene.add(shock);

    this.activeAnimations.push({
      type: 'shockwave',
      mesh: shock,
      elapsed: 0,
      duration: 0.55,
      onComplete: () => {
        this.scene.remove(shock);
        shock.geometry.dispose();
        shock.material.dispose();
      },
    });

    const slotCoord = COLOR_META[captureDetail.victimColor].baseSlots[captureDetail.victimSlot];
    const slotWorld = boardToWorld(slotCoord.col, slotCoord.row);
    const startPos = entry.group.position.clone();
    const endPos = new THREE.Vector3(slotWorld.x, BOARD_TOP_Y + 0.11, slotWorld.z);

    return new Promise((resolve) => {
      this.activeAnimations.push({
        type: 'captureFly',
        group: entry.group,
        startPos,
        endPos,
        elapsed: 0,
        duration: 0.58,
        onComplete: () => {
          entry.group.rotation.set(0, 0, 0);
          resolve();
        },
      });
    });
  }

  /**
   * Show big crying emoji 😭 popping up above the victim's 3D corner yard with shake + fade.
   */
  showCornerCryReaction(color) {
    const anchor = this.cornerAnchors.get(color);
    if (!anchor) return;

    const el = document.createElement('div');
    el.className = 'reaction-3d-cry';
    el.innerHTML = `<span class="cry-emoji">😭</span><span class="cry-sub">😢 Ouch!</span>`;
    const obj = new CSS2DObject(el);
    obj.position.set(0, 0.2, 0);
    anchor.add(obj);

    setTimeout(() => {
      if (obj.parent) obj.parent.remove(obj);
    }, 2600);
  }

  /**
   * Show cool glasses 😎 above capturer's 3D corner for exact 25 seconds with timer ring.
   */
  showCornerGlassesReaction(color, durationMs = GLASSES_DURATION_MS) {
    const anchor = this.cornerAnchors.get(color);
    if (!anchor) return;

    // Remove existing glasses tag on this corner if refreshing
    const existing = this.cornerGlassesTimers.get(color);
    if (existing && existing.obj && existing.obj.parent) {
      existing.obj.parent.remove(existing.obj);
    }

    const el = document.createElement('div');
    el.className = 'reaction-3d-glasses';
    el.innerHTML = `
      <div class="glasses-badge-wrap">
        <svg class="glasses-ring-svg" viewBox="0 0 36 36">
          <circle class="ring-bg" cx="18" cy="18" r="15.5"></circle>
          <circle class="ring-fg" cx="18" cy="18" r="15.5"></circle>
        </svg>
        <span class="glasses-emoji">😎</span>
      </div>
      <span class="glasses-secs">25s</span>
    `;

    const obj = new CSS2DObject(el);
    obj.position.set(0, 0.35, 0);
    anchor.add(obj);

    const ringFg = el.querySelector('.ring-fg');
    const secsEl = el.querySelector('.glasses-secs');
    const circumference = 2 * Math.PI * 15.5;
    ringFg.style.strokeDasharray = `${circumference}`;
    ringFg.style.strokeDashoffset = '0';

    this.cornerGlassesTimers.set(color, {
      obj,
      el,
      ringFg,
      secsEl,
      circumference,
      durationMs,
      expiresAt: Date.now() + durationMs,
    });
  }

  clearCornerGlasses() {
    for (const item of this.cornerGlassesTimers.values()) {
      if (item.obj && item.obj.parent) {
        item.obj.parent.remove(item.obj);
      }
    }
    this.cornerGlassesTimers.clear();
  }

  launchWinConfetti() {
    const palette = [0xe53935, 0x2e9e44, 0xf5b400, 0x1e78e8, 0x00f5d4, 0xffffff];
    for (let i = 0; i < 95; i++) {
      const geo = new THREE.PlaneGeometry(0.24, 0.14);
      const mat = new THREE.MeshBasicMaterial({
        color: palette[i % palette.length],
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(
        (Math.random() - 0.5) * 3,
        1.2 + Math.random() * 1.5,
        (Math.random() - 0.5) * 3
      );
      this.scene.add(mesh);
      this.confettiParticles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          5 + Math.random() * 6,
          (Math.random() - 0.5) * 9
        ),
        rotVel: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        life: 0,
        maxLife: 3.2 + Math.random() * 1.2,
      });
    }
  }

  _bindEvents() {
    this._onResize = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.labelRenderer.setSize(w, h);
    };
    window.addEventListener('resize', this._onResize);

    const dom = this.renderer.domElement;
    this._onPointerDown = (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    this._onPointerUp = (e) => {
      if (!this.pointerDownPos) return;
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      this.pointerDownPos = null;
      if (Math.hypot(dx, dy) > 10) return; // Dragged camera, not a tap

      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.scene.children, true);

      for (const hit of hits) {
        if (hit.object.userData?.isDice) {
          if (this.callbacks.onDiceClick) this.callbacks.onDiceClick();
          return;
        }
        const tokenId = hit.object.userData?.tokenId;
        if (tokenId) {
          const entry = this.tokenMeshes.get(tokenId);
          if (entry && entry.isMovable && this.callbacks.onTokenClick) {
            this.callbacks.onTokenClick(tokenId);
            return;
          }
        }
      }
    };

    dom.addEventListener('pointerdown', this._onPointerDown);
    dom.addEventListener('pointerup', this._onPointerUp);
  }

  _animate() {
    this.rafId = requestAnimationFrame(() => this._animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const nowSec = performance.now() * 0.001;

    // Camera transition animation
    if (this.cameraAnim) {
      this.cameraAnim.elapsed += dt;
      const t = Math.min(1, this.cameraAnim.elapsed / this.cameraAnim.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(this.cameraAnim.from, this.cameraAnim.to, ease);
      if (t >= 1) this.cameraAnim = null;
    }

    this.controls.update();

    // Pulse movable rings & hint halos
    for (const entry of this.tokenMeshes.values()) {
      if (entry.isMovable) {
        const pulse = 1 + Math.sin(nowSec * 7) * 0.14;
        entry.ringMesh.scale.setScalar(pulse);
      }
      if (entry.isHint) {
        const hp = 1.05 + Math.cos(nowSec * 8) * 0.16;
        entry.hintMesh.scale.setScalar(hp);
      }
    }

    // Update 25s corner glasses countdown rings
    const nowMs = Date.now();
    for (const [color, item] of this.cornerGlassesTimers.entries()) {
      const remaining = Math.max(0, item.expiresAt - nowMs);
      if (remaining <= 0) {
        if (item.obj && item.obj.parent) item.obj.parent.remove(item.obj);
        this.cornerGlassesTimers.delete(color);
      } else {
        const frac = remaining / item.durationMs;
        item.ringFg.style.strokeDashoffset = `${item.circumference * (1 - frac)}`;
        item.secsEl.textContent = `${Math.ceil(remaining / 1000)}s`;
      }
    }

    // Active token / dice / shockwave animations
    for (let i = this.activeAnimations.length - 1; i >= 0; i--) {
      const anim = this.activeAnimations[i];
      anim.elapsed += dt;
      const t = Math.min(1, anim.elapsed / anim.duration);

      if (anim.type === 'dice') {
        const bounce = Math.abs(Math.sin(t * Math.PI * 2.5)) * (1 - t) * 2.4;
        this.diceGroup.position.set(
          this.diceRestPos.x + Math.sin(t * Math.PI) * 0.35,
          this.diceRestPos.y + bounce,
          this.diceRestPos.z
        );
        if (t < 0.78) {
          const spinT = t / 0.78;
          const spinEuler = new THREE.Euler(
            anim.spinTurnsX * spinT,
            anim.spinTurnsY * spinT,
            anim.spinTurnsZ * spinT
          );
          const spinQuat = new THREE.Quaternion().setFromEuler(spinEuler);
          this.diceMesh.quaternion.copy(anim.startQuat).multiply(spinQuat);
        } else {
          const settleT = (t - 0.78) / 0.22;
          this.diceMesh.quaternion.slerp(anim.targetQuat, Math.min(1, settleT * 1.4));
        }
        if (t >= 1) {
          this.diceGroup.position.copy(this.diceRestPos);
          this.diceMesh.quaternion.copy(anim.targetQuat);
          this.activeAnimations.splice(i, 1);
          anim.onComplete();
        }
      } else if (anim.type === 'hop') {
        const ease = t;
        anim.group.position.lerpVectors(anim.startPos, anim.endPos, ease);
        anim.group.position.y += Math.sin(t * Math.PI) * anim.hopHeight;
        if (t >= 1) {
          anim.group.position.copy(anim.endPos);
          this.activeAnimations.splice(i, 1);
          anim.onComplete();
        }
      } else if (anim.type === 'captureFly') {
        anim.group.position.lerpVectors(anim.startPos, anim.endPos, t);
        anim.group.position.y += Math.sin(t * Math.PI) * 3.2;
        anim.group.rotation.z = t * Math.PI * 4;
        if (t >= 1) {
          anim.group.position.copy(anim.endPos);
          this.activeAnimations.splice(i, 1);
          anim.onComplete();
        }
      } else if (anim.type === 'shockwave') {
        const s = 1 + t * 2.8;
        anim.mesh.scale.setScalar(s);
        anim.mesh.material.opacity = (1 - t) * 0.9;
        if (t >= 1) {
          this.activeAnimations.splice(i, 1);
          anim.onComplete();
        }
      }
    }

    // Win confetti physics
    for (let i = this.confettiParticles.length - 1; i >= 0; i--) {
      const p = this.confettiParticles[i];
      p.life += dt;
      p.vel.y -= 9.5 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;
      if (p.life >= p.maxLife || p.mesh.position.y < -1) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.confettiParticles.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}
