import * as T from 'three';
import { AnimePeopleAssetStore, AnimeCharacterRig } from './loader.js';

const $ = s => document.querySelector(s);

// Shared single offscreen WebGLRenderer (exact 1:1 resolution & 4x MSAA match with Unity snapshots)
const scene = new T.Scene();
scene.background = new T.Color('#cadbd8');
scene.fog = new T.Fog('#cadbd8', 10, 24);

const camera = new T.PerspectiveCamera(32, 1, 0.05, 50);

const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(1024, 1024, false);
renderer.setClearColor('#cadbd8');

const store = new AnimePeopleAssetStore('./anime-people/');
const rig = new AnimeCharacterRig(store);
scene.add(rig.root);

let compareManifest = null;
let currentSubject = null;
let viewMode = 'grid'; // 'grid' | 'swipe'
let swipeAngleId = 'front';
let swipePercent = 50;
const renderedAngleBuffers = new Map(); // angleId -> HTMLCanvasElement

// Synchronized zoom & pan state (normalized pan offsets in [-0.5, +0.5] of viewport size)
let zoom = 1.0;
let panX = 0.0;
let panY = 0.0;
const MIN_ZOOM = 1.0;
const MAX_ZOOM = 5.0;

function clampPan() {
  const limit = Math.max(0, (zoom - 1) / (2 * zoom));
  panX = Math.max(-limit, Math.min(limit, panX));
  panY = Math.max(-limit, Math.min(limit, panY));
}

function applyZoomPanToAllLayers() {
  clampPan();
  const transform = `scale(${zoom.toFixed(4)}) translate(${(panX * 100).toFixed(3)}%, ${(panY * 100).toFixed(3)}%)`;
  for (const layer of document.querySelectorAll('.zoom-layer')) {
    layer.style.transform = transform;
  }
  $('#zoom-readout').textContent = `${zoom.toFixed(1)}×`;
  for (const btn of document.querySelectorAll('[data-zoom]')) {
    const z = Number(btn.dataset.zoom);
    btn.classList.toggle('active', Math.abs(zoom - z) < 0.05);
  }
}

function setZoom(nextZoom, resetPanIfOne = true) {
  zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextZoom)));
  if (resetPanIfOne && zoom <= 1.01) {
    panX = 0;
    panY = 0;
  }
  applyZoomPanToAllLayers();
}

function setFocusPreset(preset) {
  if (preset === 'full') {
    zoom = 1.0; panX = 0; panY = 0;
  } else if (preset === 'head') {
    zoom = 2.8; panX = 0; panY = 0.27;
  } else if (preset === 'hands') {
    zoom = 2.5; panX = 0; panY = 0.05;
  } else if (preset === 'feet') {
    zoom = 2.8; panX = 0; panY = -0.30;
  }
  applyZoomPanToAllLayers();
}

function attachZoomPan(element) {
  let panning = false;
  let lastX = 0;
  let lastY = 0;

  element.addEventListener('wheel', e => {
    e.preventDefault();
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const prevZoom = zoom;
    const factor = Math.exp(-e.deltaY * 0.0018);
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prevZoom * factor));
    // Zoom smoothly toward cursor position
    const cx = (e.clientX - rect.left) / rect.width - 0.5;
    const cy = (e.clientY - rect.top) / rect.height - 0.5;
    if (nextZoom > 1.001) {
      panX += cx * (1 / nextZoom - 1 / prevZoom);
      panY += cy * (1 / nextZoom - 1 / prevZoom);
    } else {
      panX = 0;
      panY = 0;
    }
    zoom = nextZoom;
    applyZoomPanToAllLayers();
  }, { passive: false });

  element.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    panning = true;
    lastX = e.clientX;
    lastY = e.clientY;
    element.classList.add('panning');
    element.setPointerCapture(e.pointerId);
  });

  element.addEventListener('pointermove', e => {
    if (!panning) return;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dx = (e.clientX - lastX) / (rect.width * zoom);
    const dy = (e.clientY - lastY) / (rect.height * zoom);
    lastX = e.clientX;
    lastY = e.clientY;
    panX += dx;
    panY += dy;
    applyZoomPanToAllLayers();
  });

  const endPan = () => {
    panning = false;
    element.classList.remove('panning');
  };
  element.addEventListener('pointerup', endPan);
  element.addEventListener('pointercancel', endPan);
}

async function loadCompareManifest() {
  const res = await fetch('./anime-people/compare/manifest.json');
  if (!res.ok) throw new Error(`Failed to load compare manifest (${res.status})`);
  return res.json();
}

function renderAngleToCanvas(subj, angle, targetCanvas) {
  const { fov, targetY, radius, camOffsetY } = subj.camera;
  const size = compareManifest.imageSize || 1024;
  if (renderer.domElement.width !== size || renderer.domElement.height !== size) {
    renderer.setSize(size, size, false);
  }
  camera.fov = fov;
  camera.aspect = 1;
  camera.updateProjectionMatrix();

  const rad = (angle.azimuthDeg * Math.PI) / 180;
  // Three.js RH (+X = character Left) mirrors Unity LH (-X = character Left) so both view the identical physical side.
  camera.position.set(Math.sin(rad) * radius, targetY + camOffsetY, Math.cos(rad) * radius);
  camera.lookAt(0, targetY, 0);
  renderer.render(scene, camera);

  targetCanvas.width = size;
  targetCanvas.height = size;
  const ctx = targetCanvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(renderer.domElement, 0, 0);
}

function buildGridCards(subj) {
  const grid = $('#grid-view');
  grid.replaceChildren();
  renderedAngleBuffers.clear();

  for (const angle of subj.angles) {
    const card = document.createElement('article');
    card.className = 'angle-card';
    card.dataset.angle = angle.id;

    const head = document.createElement('div');
    head.className = 'angle-head';
    const h2 = document.createElement('h2');
    h2.textContent = angle.label;
    const swipeBtn = document.createElement('button');
    swipeBtn.type = 'button';
    swipeBtn.textContent = 'Swipe overlay ↔';
    swipeBtn.onclick = () => {
      swipeAngleId = angle.id;
      setViewMode('swipe');
    };
    head.append(h2, swipeBtn);

    const pair = document.createElement('div');
    pair.className = 'pair';

    const unityPane = document.createElement('div');
    unityPane.className = 'pane';
    const unityLayer = document.createElement('div');
    unityLayer.className = 'zoom-layer';
    const img = document.createElement('img');
    img.src = `./anime-people/compare/${angle.unityImage}`;
    img.alt = `${subj.title} — Unity URP (${angle.label})`;
    img.width = compareManifest.imageSize;
    img.height = compareManifest.imageSize;
    unityLayer.append(img);
    const uPill = document.createElement('span');
    uPill.className = 'pill left';
    uPill.textContent = 'Unity URP';
    unityPane.append(unityLayer, uPill);
    attachZoomPan(unityPane);

    const webPane = document.createElement('div');
    webPane.className = 'pane';
    const webLayer = document.createElement('div');
    webLayer.className = 'zoom-layer';
    const canvas = document.createElement('canvas');
    canvas.width = compareManifest.imageSize;
    canvas.height = compareManifest.imageSize;
    canvas.setAttribute('aria-label', `${subj.title} — Live WebGL (${angle.label})`);
    webLayer.append(canvas);
    const wPill = document.createElement('span');
    wPill.className = 'pill right';
    wPill.textContent = 'Live WebGL';
    webPane.append(webLayer, wPill);
    attachZoomPan(webPane);

    pair.append(unityPane, webPane);
    card.append(head, pair);
    grid.append(card);

    renderAngleToCanvas(subj, angle, canvas);
    renderedAngleBuffers.set(angle.id, canvas);
  }
  applyZoomPanToAllLayers();
}

function refreshSwipeView() {
  if (!currentSubject) return;
  const angle = currentSubject.angles.find(a => a.id === swipeAngleId) ?? currentSubject.angles[0];
  swipeAngleId = angle.id;

  const buttonsHost = $('#swipe-angles');
  buttonsHost.replaceChildren();
  for (const a of currentSubject.angles) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = a.label.split(' ')[0];
    b.className = a.id === swipeAngleId ? 'active' : '';
    b.onclick = () => {
      swipeAngleId = a.id;
      refreshSwipeView();
    };
    buttonsHost.append(b);
  }

  $('#swipe-unity').src = `./anime-people/compare/${angle.unityImage}`;
  const webCanvas = $('#swipe-web');
  const cached = renderedAngleBuffers.get(angle.id);
  if (cached) {
    webCanvas.width = cached.width;
    webCanvas.height = cached.height;
    webCanvas.getContext('2d').drawImage(cached, 0, 0);
  } else {
    renderAngleToCanvas(currentSubject, angle, webCanvas);
  }
  applySwipeSplit(swipePercent);
  applyZoomPanToAllLayers();
}

function applySwipeSplit(pct) {
  swipePercent = Math.max(0, Math.min(100, Number(pct)));
  $('#swipe-range').value = String(swipePercent);
  $('#swipe-pct').textContent = `${Math.round(swipePercent)}%`;
  $('#swipe-web-clip').style.clipPath = `inset(0 0 0 ${swipePercent}%)`;
  $('#swipe-divider').style.left = `${swipePercent}%`;
}

function setViewMode(mode) {
  viewMode = mode;
  $('#mode-grid').classList.toggle('active', mode === 'grid');
  $('#mode-swipe').classList.toggle('active', mode === 'swipe');
  $('#grid-view').hidden = mode !== 'grid';
  $('#swipe-view').hidden = mode !== 'swipe';
  if (mode === 'swipe') refreshSwipeView();
}

async function selectSubject(subjectId) {
  const subj = compareManifest.subjects.find(s => s.id === subjectId) ?? compareManifest.subjects[0];
  currentSubject = subj;
  $('#subject').value = subj.id;
  $('#status').textContent = `Rendering ${subj.id}…`;

  const spec = { ...subj.spec };
  await rig.applySpec(spec, null);
  rig.setShowOutline($('#outline').checked);
  rig.root.position.set(0, 0, 0);
  rig.root.rotation.set(0, 0, 0);
  rig.sampleClip(subj.clipName, subj.sampleTime, null);

  buildGridCards(subj);
  if (viewMode === 'swipe') refreshSwipeView();

  const { fov, targetY, radius, camOffsetY } = subj.camera;
  $('#subject-meta').textContent = `${subj.notes} · Clip: ${subj.clipName} @ ${subj.sampleTime.toFixed(2)} s · Camera: FOV ${fov}°, r=${radius} m, targetY=${targetY} m, +dy=${camOffsetY} m`;
  $('#status').textContent = `Matched · ${subj.angles.length} angles · ${compareManifest.imageSize}×${compareManifest.imageSize}px`;
}

// Wire interactive controls
$('#subject').onchange = e => selectSubject(e.target.value);
$('#mode-grid').onclick = () => setViewMode('grid');
$('#mode-swipe').onclick = () => setViewMode('swipe');
$('#outline').onchange = () => {
  rig.setShowOutline($('#outline').checked);
  if (currentSubject) {
    buildGridCards(currentSubject);
    if (viewMode === 'swipe') refreshSwipeView();
  }
};
$('#swipe-range').oninput = e => applySwipeSplit(e.target.value);

for (const btn of document.querySelectorAll('[data-zoom]')) {
  btn.onclick = () => setZoom(Number(btn.dataset.zoom));
}
for (const btn of document.querySelectorAll('[data-focus]')) {
  btn.onclick = () => setFocusPreset(btn.dataset.focus);
}

// Swipe frame: drag near divider to swipe, drag elsewhere to pan, wheel to zoom
let swipeDragMode = null; // 'swipe' | 'pan' | null
let swipeLastX = 0;
let swipeLastY = 0;
const swipeFrame = $('#swipe-frame');

swipeFrame.addEventListener('wheel', e => {
  e.preventDefault();
  const rect = swipeFrame.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const prevZoom = zoom;
  const factor = Math.exp(-e.deltaY * 0.0018);
  const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prevZoom * factor));
  const cx = (e.clientX - rect.left) / rect.width - 0.5;
  const cy = (e.clientY - rect.top) / rect.height - 0.5;
  if (nextZoom > 1.001) {
    panX += cx * (1 / nextZoom - 1 / prevZoom);
    panY += cy * (1 / nextZoom - 1 / prevZoom);
  } else {
    panX = 0;
    panY = 0;
  }
  zoom = nextZoom;
  applyZoomPanToAllLayers();
}, { passive: false });

swipeFrame.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const rect = swipeFrame.getBoundingClientRect();
  const dividerPx = rect.left + (swipePercent / 100) * rect.width;
  const nearDivider = Math.abs(e.clientX - dividerPx) <= 22 || zoom <= 1.01;
  swipeDragMode = nearDivider ? 'swipe' : 'pan';
  swipeLastX = e.clientX;
  swipeLastY = e.clientY;
  swipeFrame.classList.toggle('swiping', swipeDragMode === 'swipe');
  swipeFrame.classList.toggle('panning', swipeDragMode === 'pan');
  swipeFrame.setPointerCapture(e.pointerId);
  if (swipeDragMode === 'swipe') {
    applySwipeSplit(((e.clientX - rect.left) / rect.width) * 100);
  }
});

swipeFrame.addEventListener('pointermove', e => {
  if (!swipeDragMode) return;
  const rect = swipeFrame.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  if (swipeDragMode === 'swipe') {
    applySwipeSplit(((e.clientX - rect.left) / rect.width) * 100);
  } else {
    const dx = (e.clientX - swipeLastX) / (rect.width * zoom);
    const dy = (e.clientY - swipeLastY) / (rect.height * zoom);
    swipeLastX = e.clientX;
    swipeLastY = e.clientY;
    panX += dx;
    panY += dy;
    applyZoomPanToAllLayers();
  }
});

const endSwipeDrag = () => {
  swipeDragMode = null;
  swipeFrame.classList.remove('swiping', 'panning');
};
swipeFrame.addEventListener('pointerup', endSwipeDrag);
swipeFrame.addEventListener('pointercancel', endSwipeDrag);

try {
  await store.loadManifest();
  compareManifest = await loadCompareManifest();
  $('#subject').replaceChildren(
    ...compareManifest.subjects.map(s => new Option(s.title, s.id))
  );
  const initialId = new URLSearchParams(location.search).get('subject') ?? compareManifest.subjects[0].id;
  await selectSubject(initialId);
  window.__animeCompare = {
    ready: true,
    manifest: compareManifest,
    selectSubject,
    setViewMode,
    setZoom,
    setFocusPreset,
    setSwipeAngle(id) { swipeAngleId = id; refreshSwipeView(); },
  };
} catch (err) {
  $('#status').textContent = 'Error: ' + err.message;
  console.error(err);
}
