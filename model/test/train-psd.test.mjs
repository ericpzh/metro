import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildStudioPsd, computeStudioPsdPlacement, stockSupportsPsd } from '../src/trains/psd.js';
import { STOCK, STOCK_CLASSES, passengerDoorCentres } from '../../game/src/sim/stock.ts';

const stubCanvas = () => ({
  width: 512,
  height: 128,
  getContext: () => new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'measureText') return text => ({ width: String(text ?? '').length * 8 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      return () => undefined;
    },
  }),
});

if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => stubCanvas() };
}

test('stockSupportsPsd enables PSD for 3-car, 6-car consists and car-body single modules only', () => {
  for (const s of STOCK_CLASSES) {
    assert.equal(stockSupportsPsd(s, 'consist', `train-${s.toLowerCase()}-cab-lead`), true);
    assert.equal(stockSupportsPsd(s, 'consist6', `train-${s.toLowerCase()}-cab-lead`), true);
    assert.equal(stockSupportsPsd(s, 'single', `train-${s.toLowerCase()}-cab-lead`), true);
    assert.equal(stockSupportsPsd(s, 'single', `train-${s.toLowerCase()}-cab-trail`), true);
    assert.equal(stockSupportsPsd(s, 'single', `train-${s.toLowerCase()}-mid`), true);
    assert.equal(stockSupportsPsd(s, 'single', `train-${s.toLowerCase()}-roof-well`), false);
    assert.equal(stockSupportsPsd(s, 'single', `train-${s.toLowerCase()}-gangway`), false);
  }
  assert.equal(stockSupportsPsd('SHARED', 'single', 'pantograph'), false);
});

test('Studio PSD aligns every passenger doorway, clears plugged-open train doors, and animates with warning flash', () => {
  for (const stock of STOCK_CLASSES) {
    const spec = STOCK[stock];
    const plugTravel = stock === 'D' ? 0.09 : 0.06;
    const trainDoorPluggedZ = -(spec.width * 0.5 + plugTravel);
    const expectedCentres = passengerDoorCentres({ stock, cars: 3, modelScale: 1 });

    for (const mode of ['full', 'half']) {
      const built = buildStudioPsd({
        mode,
        stock,
        assembly: 'consist',
        city: 'guangzhou',
        lineId: '1',
        liveryHex: '#edcf3b',
        batch: false,
      });
      assert.ok(built, `${stock} ${mode} should build`);
      try {
        built.root.updateMatrixWorld(true);
        const panes = [];
        built.psdGroup.traverse(o => {
          if (o.isMesh && o.name === 'psd-door-glass') panes.push(o);
        });
        assert.equal(panes.length, expectedCentres.length * 2, `${stock} ${mode} leaf count matches 3-car passenger doors`);

        // Pair adjacent leaves and confirm exact X alignment to train passenger doorways
        const paneXs = panes
          .map(p => p.getWorldPosition(new THREE.Vector3()).x)
          .sort((a, b) => a - b);
        for (let i = 0; i < expectedCentres.length; i++) {
          const midX = (paneXs[2 * i] + paneXs[2 * i + 1]) * 0.5;
          assert.ok(Math.abs(midX - expectedCentres[i]) < 0.002,
            `${stock} ${mode} doorway #${i}: PSD ${midX.toFixed(4)} vs train ${expectedCentres[i].toFixed(4)}`);
        }

        // Verify track-side PSD hardware clears the plugged-open train door (more negative Z than plugged train door)
        const bounds = new THREE.Box3().setFromObject(built.root);
        assert.ok(bounds.max.z < trainDoorPluggedZ - 0.015,
          `${stock} ${mode}: PSD maxZ=${bounds.max.z.toFixed(4)} must clear plugged train door z=${trainDoorPluggedZ.toFixed(4)}`);
        const threshold = built.psdGroup.getObjectByName('psd-threshold');
        assert.ok(threshold, `${stock} ${mode} has psd-threshold`);
        const thrBox = new THREE.Box3().setFromObject(threshold);
        const copingFrontZ = -(spec.width * 0.5 + 0.12);
        assert.ok(thrBox.min.y >= 0.6199 && thrBox.max.y >= 0.625,
          `${stock} ${mode}: psd-threshold (${thrBox.min.y.toFixed(4)}..${thrBox.max.y.toFixed(4)}) must sit cleanly on top of 0.620 m platform coping`);
        assert.ok(thrBox.max.z < copingFrontZ - 0.015,
          `${stock} ${mode}: psd-threshold maxZ=${thrBox.max.z.toFixed(4)} must clear platform coping front face z=${copingFrontZ.toFixed(4)}`);
        const yellowLine = built.psdGroup.getObjectByName('platform-yellow-line');
        assert.ok(yellowLine, `${stock} ${mode} has platform-yellow-line`);
        const ylBox = new THREE.Box3().setFromObject(yellowLine);
        assert.ok(ylBox.min.y > 0.6201 && ylBox.min.y < 0.6215,
          `${stock} ${mode}: platform-yellow-line bottom (${ylBox.min.y.toFixed(4)}) sits flush on 0.620 m coping`);

        // Verify doors slide open symmetrically & warning light pulses on both full- and half-height PSD
        const closedX0 = panes[0].position.x;
        built.setPose(1);
        assert.ok(Math.abs(panes[0].position.x - closedX0) > 0.45, `${stock} ${mode} leaf must slide open at phase=1`);
        built.setPose(0);
        assert.ok(Math.abs(panes[0].position.x - closedX0) < 1e-6, `${stock} ${mode} leaf must return closed at phase=0`);

        assert.ok(built.indicatorMat, `${stock} ${mode} PSD exposes indicatorMat`);
        built.setWarning('closing-warn', 0.05);
        assert.ok(built.indicatorMat.emissiveIntensity > 1, `${stock} ${mode} PSD indicator flashes during closing-warn`);
        built.setWarning('off', 0);
        assert.equal(built.indicatorMat.emissiveIntensity, 0, `${stock} ${mode} PSD indicator resets when off`);
      } finally {
        built.dispose();
      }
    }
  }
});

test('6-car Studio PSD aligns every passenger doorway across all 5 stocks in full and half modes', () => {
  for (const stock of STOCK_CLASSES) {
    const spec = STOCK[stock];
    const plugTravel = stock === 'D' ? 0.09 : 0.06;
    const trainDoorPluggedZ = -(spec.width * 0.5 + plugTravel);
    const expectedCentres = passengerDoorCentres({ stock, cars: 6, modelScale: 1 });

    for (const mode of ['full', 'half']) {
      const built = buildStudioPsd({
        mode,
        stock,
        assembly: 'consist6',
        city: 'guangzhou',
        lineId: '1',
        liveryHex: '#edcf3b',
        batch: false,
      });
      assert.ok(built, `${stock} 6-car ${mode} should build`);
      try {
        built.root.updateMatrixWorld(true);
        const panes = [];
        built.psdGroup.traverse(o => {
          if (o.isMesh && o.name === 'psd-door-glass') panes.push(o);
        });
        assert.equal(panes.length, expectedCentres.length * 2, `${stock} 6-car ${mode} leaf count matches 6-car passenger doors`);

        const paneXs = panes
          .map(p => p.getWorldPosition(new THREE.Vector3()).x)
          .sort((a, b) => a - b);
        for (let i = 0; i < expectedCentres.length; i++) {
          const midX = (paneXs[2 * i] + paneXs[2 * i + 1]) * 0.5;
          assert.ok(Math.abs(midX - expectedCentres[i]) < 0.002,
            `${stock} 6-car ${mode} doorway #${i}: PSD ${midX.toFixed(4)} vs train ${expectedCentres[i].toFixed(4)}`);
        }

        const bounds = new THREE.Box3().setFromObject(built.root);
        assert.ok(bounds.max.z < trainDoorPluggedZ - 0.015,
          `${stock} 6-car ${mode}: PSD maxZ=${bounds.max.z.toFixed(4)} must clear plugged train door z=${trainDoorPluggedZ.toFixed(4)}`);
      } finally {
        built.dispose();
      }
    }
  }
});

test('single-module cab-lead and cab-trail shift PSD so car doorways stay aligned at x=0', () => {
  const lead = computeStudioPsdPlacement({ stock: 'A', assembly: 'single', partSlug: 'train-a-cab-lead' });
  const mid = computeStudioPsdPlacement({ stock: 'A', assembly: 'single', partSlug: 'train-a-mid' });
  const trail = computeStudioPsdPlacement({ stock: 'A', assembly: 'single', partSlug: 'train-a-cab-trail' });
  assert.equal(lead.shiftX, -STOCK.A.length);
  assert.equal(mid.shiftX, 0);
  assert.equal(trail.shiftX, STOCK.A.length);
});
