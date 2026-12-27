import * as THREE from 'three';
import { createModelMaterials } from '../../../game/src/render/models/PieceBuilder.ts';
import { TactileModel } from '../../../game/src/render/models/pieces/TactileModel.ts';
import { BenchModel } from '../../../game/src/render/models/pieces/BenchModel.ts';
import { BinModel } from '../../../game/src/render/models/pieces/BinModel.ts';
import { RailSignalModel, setRailSignal } from '../../../game/src/render/models/pieces/RailSignalModel.ts';

/**
 * High-detail standard-gauge (1,435 mm) ballasted railway track & platform
 * guide for the Station Designer Train Studio.
 *
 * Wheel contact geometry (measured from Blender Type A/B/C/D/L bogie-wheel-tyre):
 *   - Inner flange: |z| = 0.6945 .. 0.7100 m, lowest tip y = -0.7015 m
 *   - Running tread: |z| = 0.7250 .. 0.8250 m, contact y = -0.6700 m
 *
 * Track gauge (1.435 m) is the inner distance between rail-head gauge faces
 * (|z| = 0.7175 m). With a 72 mm UIC60/CHN60 rail head, rail centerlines sit
 * at |z| = 0.7535 m and rail running crown sits at y = -0.6700 m so the wheel
 * tread rests flush on the rail crown while the inner flange sits cleanly
 * inside the gauge face with ~7.5 mm flangeway clearance.
 */
export const TRACK_GAUGE = 1.435;
export const RAIL_HEAD_WIDTH = 0.072;
export const RAIL_CENTER_Z = TRACK_GAUGE / 2 + RAIL_HEAD_WIDTH / 2; // 0.7535 m
export const RAIL_TOP_Y = -0.6700;
export const RAIL_HEIGHT = 0.172;
export const RAIL_BASE_Y = RAIL_TOP_Y - RAIL_HEIGHT; // -0.842 m
const PAD_THICKNESS = 0.010;
const SLEEPER_TOP_Y = RAIL_BASE_Y - PAD_THICKNESS; // -0.852 m
const SLEEPER_DEPTH = 0.190;
const SLEEPER_BOT_Y = SLEEPER_TOP_Y - SLEEPER_DEPTH; // -1.042 m
const BALLAST_TOP_Y = SLEEPER_TOP_Y - 0.032; // -0.884 m (sleepers embedded ~158 mm)
const FORMATION_TOP_Y = -1.240; // ~356 mm ballast prism depth
const SUBGRADE_TOP_Y = -1.460;
const SUBGRADE_BOT_Y = -1.700;
const CABIN_FLOOR_Y = 0.62;

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generate seamless crushed-granite ballast color + bump CanvasTextures. */
function createBallastTextures() {
  const size = 512;
  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const cg = colCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bg = bumpCanvas.getContext('2d');

  cg.fillStyle = '#3f4247';
  cg.fillRect(0, 0, size, size);
  bg.fillStyle = '#181818';
  bg.fillRect(0, 0, size, size);

  const rand = mulberry32(0x5b411a57);
  const tones = [
    '#5e6166', '#6c7076', '#7a7e84', '#8b8e92', '#979898',
    '#66635e', '#7c776f', '#52555a', '#a3a29e', '#4c4e53',
  ];

  // Layer 2,600 angular crushed-stone facets wrapped seamlessly across edges
  for (let i = 0; i < 2600; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 3.2 + rand() * 7.2;
    const sides = 5 + Math.floor(rand() * 3);
    const baseAngle = rand() * Math.PI * 2;
    const tone = tones[Math.floor(rand() * tones.length)];
    const lum = Math.floor(95 + rand() * 145);

    const pts = [];
    for (let k = 0; k < sides; k++) {
      const a = baseAngle + (k / sides) * Math.PI * 2 + (rand() - 0.5) * 0.4;
      const rad = r * (0.65 + rand() * 0.55);
      pts.push([Math.cos(a) * rad, Math.sin(a) * rad]);
    }

    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px < -16 || px > size + 16 || py < -16 || py > size + 16) continue;

        cg.beginPath();
        cg.moveTo(px + pts[0][0], py + pts[0][1]);
        for (let k = 1; k < sides; k++) cg.lineTo(px + pts[k][0], py + pts[k][1]);
        cg.closePath();
        cg.fillStyle = tone;
        cg.fill();
        cg.strokeStyle = 'rgba(24,26,30,0.42)';
        cg.lineWidth = 0.85;
        cg.stroke();

        // Top facet highlight for crisp angular stone look
        cg.beginPath();
        cg.moveTo(px + pts[0][0] * 0.5, py + pts[0][1] * 0.5 - r * 0.15);
        cg.lineTo(px + pts[1][0] * 0.55, py + pts[1][1] * 0.55 - r * 0.15);
        cg.lineTo(px + pts[2][0] * 0.45, py + pts[2][1] * 0.45);
        cg.closePath();
        cg.fillStyle = 'rgba(255,255,255,0.12)';
        cg.fill();

        bg.beginPath();
        bg.moveTo(px + pts[0][0], py + pts[0][1]);
        for (let k = 1; k < sides; k++) bg.lineTo(px + pts[k][0], py + pts[k][1]);
        bg.closePath();
        bg.fillStyle = `rgb(${lum},${lum},${lum})`;
        bg.fill();
      }
    }
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 8;

  return { map, bumpMap };
}

/** Generate subtle speckled granular soil texture for formation & subgrade layers. */
function createEarthTexture(baseHex, speckLight, speckDark, seed) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = baseHex;
  g.fillRect(0, 0, size, size);
  const rand = mulberry32(seed);
  // Subtle horizontal compaction strata
  for (let y = 0; y < size; y += 6) {
    g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
    g.fillRect(0, y, size, 2 + rand() * 3);
  }
  for (let i = 0; i < 1600; i++) {
    g.fillStyle = rand() > 0.45 ? speckLight : speckDark;
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 2.2;
    g.fillRect(x, y, r, r * 0.85);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Sweep a 2D (z, y) cross-section along X from -length/2 to +length/2 with clean normals and metric UVs. */
function createExtrudedPrismX(profileZY, length, { uvScale = 1, closed = true } = {}) {
  const n = profileZY.length;
  const x0 = -length / 2;
  const x1 = length / 2;
  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];

  let arc = 0;
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const [z0, y0] = profileZY[i];
    const [z1, y1] = profileZY[(i + 1) % n];
    const dz = z1 - z0;
    const dy = y1 - y0;
    const segLen = Math.hypot(dz, dy);
    if (segLen < 1e-6) continue;
    // Profile is ordered clockwise in (z, y) (z right, y up):
    // Going +Z across top gives outward normal +Y, going -Y down right side gives +Z.
    // Outward normal = (0, +dz, -dy) / segLen.
    const ny = dz / segLen;
    const nz = -dy / segLen;

    const base = pos.length / 3;
    pos.push(
      x0, y0, z0,
      x1, y0, z0,
      x1, y1, z1,
      x0, y1, z1,
    );
    norm.push(
      0, ny, nz,
      0, ny, nz,
      0, ny, nz,
      0, ny, nz,
    );
    const v0 = arc * uvScale;
    const v1 = (arc + segLen) * uvScale;
    const u0 = 0;
    const u1 = length * uvScale;
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);

    // Winding (a, c, b) has (c - a) x (b - a) = (0, +L*dz, -L*dy) matching (0, ny, nz).
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    arc += segLen;
  }

  // End caps at x0 and x1 when closed
  if (closed && n >= 3) {
    const shape = new THREE.Shape();
    shape.moveTo(profileZY[0][0], profileZY[0][1]);
    for (let i = 1; i < n; i++) shape.lineTo(profileZY[i][0], profileZY[i][1]);
    shape.closePath();
    const pts = shape.getPoints();
    const tris = THREE.ShapeUtils.triangulateShape(pts, []);

    for (const side of [-1, 1]) {
      const xCap = side < 0 ? x0 : x1;
      const base = pos.length / 3;
      for (const p of pts) {
        pos.push(xCap, p.y, p.x);
        norm.push(side, 0, 0);
        uv.push(p.x * uvScale, p.y * uvScale);
      }
      for (const [a, b, c] of tris) {
        // World vertex for p is (xCap, p.y, p.x); (pb - pa) x (pc - pa) X component = dy1*dz2 - dz1*dy2
        const pa = pts[a], pb = pts[b], pc = pts[c];
        const nx = (pb.y - pa.y) * (pc.x - pa.x) - (pb.x - pa.x) * (pc.y - pa.y);
        if (nx * side >= 0) idx.push(base + a, base + b, base + c);
        else idx.push(base + a, base + c, base + b);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/**
 * Build a realistic UIC60 / CHN60 Vignoles I-profile rail centered at Z = 0,
 * sitting from y = 0 (foot bottom) to y = 0.172 m (running crown).
 */
function createUic60RailGeometry(length) {
  // Profile ordered so outward normals face away from interior (+X cross tangent = (0, -dz, dy)):
  // Going clockwise in (z, y) when z is right and y is up gives outward normals!
  const profile = [
    [-0.075, 0.000],  // foot left bottom
    [-0.075, 0.013],  // foot left edge
    [-0.012, 0.031],  // foot-to-web fillet left
    [-0.0085, 0.044], // web left bottom
    [-0.0085, 0.116], // web left top
    [-0.013, 0.125],  // web-to-head fillet left
    [-0.036, 0.133],  // head bottom-left corner
    [-0.036, 0.163],  // head left gauge/field face
    [-0.030, 0.170],  // head left corner radius
    [-0.016, 0.172],  // crown left
    [0.016, 0.172],   // crown right
    [0.030, 0.170],   // head right corner radius
    [0.036, 0.163],   // head right face
    [0.036, 0.133],   // head bottom-right corner
    [0.013, 0.125],   // web-to-head fillet right
    [0.0085, 0.116],  // web right top
    [0.0085, 0.044],  // web right bottom
    [0.012, 0.031],   // foot-to-web fillet right
    [0.075, 0.013],   // foot right edge
    [0.075, 0.000],   // foot right bottom
  ];
  return createExtrudedPrismX(profile, length, { uvScale: 1, closed: true });
}

/** Bright burnished running-crown band sitting flush on the rail head top. */
function createRailCrownGeometry(length) {
  const profile = [
    [-0.031, 0.1702],
    [-0.016, 0.1725],
    [0.016, 0.1725],
    [0.031, 0.1702],
  ];
  return createExtrudedPrismX(profile, length, { uvScale: 1, closed: false });
}

/**
 * Sculpted Chinese Type III prestressed concrete monoblock sleeper (2.50 m wide)
 * with trapezoidal side bevels and a slightly tapered center waist.
 */
function createConcreteSleeperGeometry() {
  // Build as a loft along Z from -1.25 to +1.25 with 6 stations:
  // [z, halfWidthBottom, halfWidthTop, topYOffset, bottomYOffset]
  const stations = [
    [-1.25, 0.118, 0.078, -0.028, 0.000], // outer beveled end
    [-1.18, 0.132, 0.092,  0.000, 0.000], // rail seat outer shoulder
    [-0.45, 0.130, 0.090,  0.000, 0.000], // rail seat inner shoulder
    [-0.22, 0.114, 0.078, -0.016, 0.000], // tapered mid-span waist
    [ 0.22, 0.114, 0.078, -0.016, 0.000],
    [ 0.45, 0.130, 0.090,  0.000, 0.000],
    [ 1.18, 0.132, 0.092,  0.000, 0.000],
    [ 1.25, 0.118, 0.078, -0.028, 0.000],
  ];

  // Ring of 4 corners per station: [x, y, z] ordered CW around +Z
  const rings = stations.map(([z, hwb, hwt, topOff, botOff]) => [
    [-hwb, -SLEEPER_DEPTH + botOff, z], // 0: bottom-left (-X)
    [-hwt, topOff, z],                  // 1: top-left (-X)
    [ hwt, topOff, z],                  // 2: top-right (+X)
    [ hwb, -SLEEPER_DEPTH + botOff, z], // 3: bottom-right (+X)
  ]);

  const pos = [];
  const idx = [];
  const pushQuad = (a, b, c, d) => {
    const base = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    // Top face (1 -> 2)
    pushQuad(r0[1], r1[1], r1[2], r0[2]);
    // -X sloped face (0 -> 1)
    pushQuad(r0[0], r1[0], r1[1], r0[1]);
    // +X sloped face (2 -> 3)
    pushQuad(r0[2], r1[2], r1[3], r0[3]);
    // Bottom face (3 -> 0)
    pushQuad(r0[3], r1[3], r1[0], r0[0]);
  }
  // End caps (-Z and +Z)
  pushQuad(rings[0][0], rings[0][1], rings[0][2], rings[0][3]);
  const last = rings[rings.length - 1];
  pushQuad(last[3], last[2], last[1], last[0]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Build a curved Pandrol / WJ-8 elastic spring tension clip loop (centered at rail-seat shoulder). */
function createFasteningClipGeometry() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.045, 0.015, 0.002),  // inner toe resting on rail foot
    new THREE.Vector3(-0.055, 0.036, 0.022),  // arched front shoulder
    new THREE.Vector3( 0.000, 0.044, 0.042),  // outer heel loop
    new THREE.Vector3( 0.055, 0.036, 0.022),  // return arch
    new THREE.Vector3( 0.045, 0.015, 0.002),  // second toe clamping rail foot
  ]);
  return new THREE.TubeGeometry(curve, 14, 0.0075, 6, false);
}

/** Generate a clean 1 m × 1 m architectural granite/terrazzo tile texture for the platform deck. */
function createPlatformTileTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#dadcd7';
  g.fillRect(0, 0, size, size);
  const rand = mulberry32(0x41a2b3c4);
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 1.8;
    g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(90,96,94,0.12)';
    g.fillRect(x, y, r, r);
  }
  // Crisp 1 m × 1 m tile grout lines (2×2 sub-tiles per repeat)
  g.strokeStyle = 'rgba(110,118,115,0.34)';
  g.lineWidth = 2;
  g.strokeRect(1, 1, size - 2, size - 2);
  g.beginPath();
  g.moveTo(size / 2, 0); g.lineTo(size / 2, size);
  g.moveTo(0, size / 2); g.lineTo(size, size / 2);
  g.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Build a single shared in-game PieceBuilder context (reused across platform props). */
let sharedGameCtx = null;
function getGameBuildCtx() {
  if (sharedGameCtx) return sharedGameCtx;
  const mats = createModelMaterials();
  sharedGameCtx = {
    mats,
    preview: false,
    detail: 'high',
    data: { name: 'Train studio', modules: [], cells: [], lines: [] },
    trackCells: new Set(),
    finish: () => mats.concrete,
    owned: [],
  };
  return sharedGameCtx;
}

/** Wrap a Z-up in-game PieceBuilder object into studio Y-up coordinates. */
function placeGamePiece(Builder, type, cfg, [x, y, z], rotY = 0) {
  const ctx = getGameBuildCtx();
  const mod = { id: `studio-${type}`, type, x: 0, y: 0, z: -1, rot: 0, w: 1, h: 1, cfg };
  const obj = new Builder(ctx).build(mod);
  obj.position.set(0, 0, 0);
  obj.rotation.set(0, 0, 0);
  const axes = new THREE.Group();
  axes.rotation.x = -Math.PI / 2;
  axes.add(obj);
  const placed = new THREE.Group();
  placed.add(axes);
  placed.position.set(x, y, z);
  placed.rotation.y = rotY;
  return { placed, obj };
}

/** Build the complete high-detail studio track, ballast, formation, subgrade, and in-game platform guide. */
export function createTrackAndPlatformGuides() {
  const group = new THREE.Group();
  group.name = 'StudioTrackPlatformGuides';

  const trackLen = 84;
  const sleeperPitch = 0.60;
  const sleeperCount = Math.floor(trackLen / sleeperPitch);
  const startX = -((sleeperCount - 1) * sleeperPitch) / 2;

  // --- 1. Studio ground skirt below subgrade ---
  const studioFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(trackLen + 20, 26),
    new THREE.MeshStandardMaterial({ color: 0xc9d2cf, roughness: 0.94, metalness: 0.0 }),
  );
  studioFloor.rotation.x = -Math.PI / 2;
  studioFloor.position.y = SUBGRADE_BOT_Y - 0.005;
  group.add(studioFloor);

  // --- 2. Subgrade & Formation cross-section layers (matching engineering cross-section) ---
  const subgradeTex = createEarthTexture('#7b6d5b', 'rgba(195,180,155,0.22)', 'rgba(55,46,36,0.26)', 0x10293847);
  const subgradeMat = new THREE.MeshStandardMaterial({
    map: subgradeTex,
    roughness: 0.96,
    metalness: 0.0,
  });
  const subgradeGeo = createExtrudedPrismX([
    [-2.75, SUBGRADE_BOT_Y],
    [-2.45, SUBGRADE_TOP_Y],
    [ 2.45, SUBGRADE_TOP_Y],
    [ 2.75, SUBGRADE_BOT_Y],
  ], trackLen, { uvScale: 0.5 });
  group.add(new THREE.Mesh(subgradeGeo, subgradeMat));

  const formationTex = createEarthTexture('#9d8b72', 'rgba(225,212,190,0.28)', 'rgba(82,69,52,0.25)', 0x74839201);
  const formationMat = new THREE.MeshStandardMaterial({
    map: formationTex,
    roughness: 0.94,
    metalness: 0.0,
  });
  const formationGeo = createExtrudedPrismX([
    [-2.45, SUBGRADE_TOP_Y],
    [-2.15, FORMATION_TOP_Y],
    [ 2.15, FORMATION_TOP_Y],
    [ 2.45, SUBGRADE_TOP_Y],
  ], trackLen, { uvScale: 0.55 });
  group.add(new THREE.Mesh(formationGeo, formationMat));

  // --- 3. Crushed-stone Ballast Prism (trapezoidal with shoulder crown & center crib) ---
  const { map: ballastMap, bumpMap: ballastBump } = createBallastTextures();
  const ballastMat = new THREE.MeshStandardMaterial({
    map: ballastMap,
    bumpMap: ballastBump,
    bumpScale: 0.032,
    roughness: 0.95,
    metalness: 0.02,
  });
  const ballastProfile = [
    [-2.15, FORMATION_TOP_Y],
    [-2.08, FORMATION_TOP_Y + 0.04],
    [-1.56, BALLAST_TOP_Y + 0.012],
    [-1.28, BALLAST_TOP_Y],
    [-RAIL_CENTER_Z, BALLAST_TOP_Y - 0.010],
    [0.0, BALLAST_TOP_Y - 0.002],
    [RAIL_CENTER_Z, BALLAST_TOP_Y - 0.010],
    [1.28, BALLAST_TOP_Y],
    [1.56, BALLAST_TOP_Y + 0.012],
    [2.08, FORMATION_TOP_Y + 0.04],
    [2.15, FORMATION_TOP_Y],
  ];
  const ballastGeo = createExtrudedPrismX(ballastProfile, trackLen, { uvScale: 0.72 });
  group.add(new THREE.Mesh(ballastGeo, ballastMat));

  // --- 4. Prestressed Concrete Sleepers (instanced) ---
  const sleeperMat = new THREE.MeshStandardMaterial({
    color: 0xc2c5be,
    roughness: 0.88,
    metalness: 0.0,
  });
  const sleeperGeo = createConcreteSleeperGeometry();
  const sleepers = new THREE.InstancedMesh(sleeperGeo, sleeperMat, sleeperCount);
  const dummy = new THREE.Object3D();
  const cVar = new THREE.Color();
  const rand = mulberry32(0x9a1b2c3d);
  for (let i = 0; i < sleeperCount; i++) {
    dummy.position.set(startX + i * sleeperPitch, SLEEPER_TOP_Y, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    sleepers.setMatrixAt(i, dummy.matrix);
    const tint = 0.96 + rand() * 0.07;
    cVar.setRGB(tint, tint, tint * 0.99);
    sleepers.setColorAt(i, cVar);
  }
  sleepers.instanceMatrix.needsUpdate = true;
  if (sleepers.instanceColor) sleepers.instanceColor.needsUpdate = true;
  group.add(sleepers);

  // --- 5. Rail Fastening System (elastomeric pads, shoulder tie plates, spring clips, anchor bolts) ---
  const seatCount = sleeperCount * 2;
  const sideCount = seatCount * 2;

  const padMat = new THREE.MeshStandardMaterial({ color: 0x26292c, roughness: 0.90, metalness: 0.05 });
  const padGeo = new THREE.BoxGeometry(0.175, PAD_THICKNESS + 0.002, 0.162);
  const pads = new THREE.InstancedMesh(padGeo, padMat, seatCount);

  const plateMat = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.58, metalness: 0.55 });
  const plateGeo = new THREE.BoxGeometry(0.145, 0.026, 0.048);
  const plates = new THREE.InstancedMesh(plateGeo, plateMat, sideCount);

  const clipMat = new THREE.MeshStandardMaterial({ color: 0x2e343a, roughness: 0.42, metalness: 0.78 });
  const clipGeo = createFasteningClipGeometry();
  const clips = new THREE.InstancedMesh(clipGeo, clipMat, sideCount);

  const boltMat = new THREE.MeshStandardMaterial({ color: 0x727980, roughness: 0.35, metalness: 0.85 });
  const boltGeo = new THREE.CylinderGeometry(0.013, 0.015, 0.036, 6);
  const bolts = new THREE.InstancedMesh(boltGeo, boltMat, sideCount);

  let seatIdx = 0;
  let sideIdx = 0;
  for (let i = 0; i < sleeperCount; i++) {
    const x = startX + i * sleeperPitch;
    for (const railSign of [-1, 1]) {
      const rz = railSign * RAIL_CENTER_Z;
      dummy.position.set(x, SLEEPER_TOP_Y + PAD_THICKNESS / 2, rz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pads.setMatrixAt(seatIdx++, dummy.matrix);

      for (const clampDir of [-1, 1]) {
        // Shoulder tie plate beside rail foot
        dummy.position.set(x, SLEEPER_TOP_Y + 0.013, rz + clampDir * 0.098);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        plates.setMatrixAt(sideIdx, dummy.matrix);

        // Elastic spring clip clamping onto the rail foot flange
        dummy.position.set(x, RAIL_BASE_Y, rz + clampDir * 0.064);
        dummy.rotation.set(0, clampDir > 0 ? 0 : Math.PI, 0);
        dummy.updateMatrix();
        clips.setMatrixAt(sideIdx, dummy.matrix);

        // Hex anchor spike bolt outside the rail foot
        dummy.position.set(x, SLEEPER_TOP_Y + 0.026, rz + clampDir * 0.104);
        dummy.rotation.set(0, Math.PI / 6, 0);
        dummy.updateMatrix();
        bolts.setMatrixAt(sideIdx, dummy.matrix);

        sideIdx++;
      }
    }
  }
  pads.instanceMatrix.needsUpdate = true;
  plates.instanceMatrix.needsUpdate = true;
  clips.instanceMatrix.needsUpdate = true;
  bolts.instanceMatrix.needsUpdate = true;
  group.add(pads, plates, clips, bolts);

  // --- 6. UIC60 / CHN60 Vignoles Steel Rails (weathered body + burnished running crown) ---
  const railBodyMat = new THREE.MeshStandardMaterial({
    color: 0x5c534b,
    roughness: 0.52,
    metalness: 0.68,
  });
  const railCrownMat = new THREE.MeshStandardMaterial({
    color: 0xd0d6dc,
    roughness: 0.18,
    metalness: 0.92,
  });
  const railGeo = createUic60RailGeometry(trackLen);
  const crownGeo = createRailCrownGeometry(trackLen);

  for (const s of [-1, 1]) {
    const rz = s * RAIL_CENTER_Z;
    const rail = new THREE.Mesh(railGeo, railBodyMat);
    rail.position.set(0, RAIL_BASE_Y, rz);
    group.add(rail);

    const crown = new THREE.Mesh(crownGeo, railCrownMat);
    crown.position.set(0, RAIL_BASE_Y, rz);
    group.add(crown);
  }

  // --- 7. Platform Edge Guide (along glTF -Z = Blender +Y platform door bank) ---
  // Uses zero-overlap slab/wall seams + real in-game TactileModel, BenchModel, BinModel & RailSignalModel!
  const platGroup = new THREE.Group();
  platGroup.name = 'PlatformEdgeGuide';

  const copingDepth = 0.50;
  const deckDepth = 3.10;
  const edgeGap = 0.05;
  const slabThick = 0.08;
  const slabBotY = CABIN_FLOOR_Y - slabThick; // 0.54 m
  const copingFrontZ = -edgeGap;
  const copingBackZ = -(edgeGap + copingDepth); // -0.55 m
  const deckBackZ = copingBackZ - deckDepth;    // -3.65 m

  const tileTex = createPlatformTileTexture();
  tileTex.repeat.set(trackLen / 2, deckDepth / 2);

  const copingMat = new THREE.MeshStandardMaterial({ color: 0xe3e6e1, roughness: 0.72, metalness: 0.02 });
  const deckMat = new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.78, metalness: 0.02 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x9aa29f, roughness: 0.90, metalness: 0.0 });

  // Cantilevered granite coping slab (0.08 m thick, strictly z = -0.05 .. -0.55)
  const coping = new THREE.Mesh(new THREE.BoxGeometry(trackLen, slabThick, copingDepth), copingMat);
  coping.position.set(0, slabBotY + slabThick / 2, (copingFrontZ + copingBackZ) / 2);
  platGroup.add(coping);

  // Main tiled platform deck (same 0.08 m thick, strictly behind coping z = -0.55 .. -3.65 — zero overlap!)
  const deck = new THREE.Mesh(new THREE.BoxGeometry(trackLen, slabThick, deckDepth), deckMat);
  deck.position.set(0, slabBotY + slabThick / 2, (copingBackZ + deckBackZ) / 2);
  platGroup.add(deck);

  // Recessed under-platform concrete wall (strictly below slabBotY down to FORMATION_TOP_Y — zero Z-fighting!)
  const wallFrontZ = -(edgeGap + 0.24);
  const wallDepth = Math.abs(deckBackZ - wallFrontZ);
  const wallH = slabBotY - FORMATION_TOP_Y;
  const underWall = new THREE.Mesh(new THREE.BoxGeometry(trackLen, wallH, wallDepth), wallMat);
  underWall.position.set(0, FORMATION_TOP_Y + wallH / 2, (wallFrontZ + deckBackZ) / 2);
  platGroup.add(underWall);

  // Real in-game yellow tactile paving strip (TactileModel, instanced across full platform length)
  const gameCtx = getGameBuildCtx();
  const tactileProto = new TactileModel(gameCtx).build({
    id: 'studio-tactile',
    type: 'tactile',
    x: 0,
    y: 0,
    z: -1,
    rot: 0,
    w: 1,
    h: 1,
    cfg: { variant: 'guide', colour: 'yellow' },
  });
  tactileProto.position.set(0, 0, 0);
  tactileProto.rotation.set(0, 0, 0);
  tactileProto.updateMatrixWorld(true);
  const tileCount = Math.floor(trackLen);
  const tactileStartX = -((tileCount - 1) / 2);
  const tactileZ = copingBackZ - 0.14; // cleanly on the safety edge behind coping
  const rotToYUp = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  const instMat = new THREE.Matrix4();
  const tileXform = new THREE.Matrix4();
  tactileProto.traverse(child => {
    if (!child.isMesh) return;
    const im = new THREE.InstancedMesh(child.geometry, child.material, tileCount);
    const localM = new THREE.Matrix4().multiplyMatrices(rotToYUp, child.matrixWorld);
    for (let i = 0; i < tileCount; i++) {
      tileXform.makeTranslation(tactileStartX + i, CABIN_FLOOR_Y + 0.001, tactileZ);
      instMat.multiplyMatrices(tileXform, localM);
      im.setMatrixAt(i, instMat);
    }
    im.instanceMatrix.needsUpdate = true;
    platGroup.add(im);
  });

  // Real in-game 2 m perforated station benches (BenchModel) facing the train
  for (const bx of [-18, -6, 6, 18]) {
    const { placed } = placeGamePiece(BenchModel, 'bench', { variant: 'perforated-2' }, [bx, CABIN_FLOOR_Y, -2.55], 0);
    platGroup.add(placed);
  }

  // Real in-game stainless dual-stream litter bins (BinModel) beside the benches
  for (const bx of [-12, 0, 12]) {
    const { placed } = placeGamePiece(BinModel, 'bin', {}, [bx, CABIN_FLOOR_Y, -2.65], 0);
    platGroup.add(placed);
  }

  group.add(platGroup);
  group.userData.platformGroup = platGroup;

  // Real in-game trackside aspect rail signal (RailSignalModel) on the offside ballast shoulder
  const { placed: sigPlaced, obj: sigObj } = placeGamePiece(
    RailSignalModel,
    'rail-signal',
    {},
    [13.8, BALLAST_TOP_Y - 0.04, 1.52],
    Math.PI / 2,
  );
  setRailSignal(sigObj, true, gameCtx.mats);
  group.add(sigPlaced);

  return group;
}
