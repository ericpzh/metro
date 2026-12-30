import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { messages } from '../src/i18n/messages.js';

const MODEL_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

test('trains.html exposes all 4 LOD tier buttons and stays in sync with main.js labelKeys', () => {
  const html = readFileSync(resolve(MODEL_ROOT, 'trains.html'), 'utf8');
  const mainJs = readFileSync(resolve(MODEL_ROOT, 'src/trains/main.js'), 'utf8');

  assert.match(html, /id="tier-block"/);
  assert.match(html, /id="tier-seg"/);
  for (const tier of ['ultra', 'high', 'balanced', 'low']) {
    assert.match(html, new RegExp(`data-tier="${tier}"`), `Missing data-tier="${tier}" button`);
  }
  assert.match(html, /data-tier="ultra"\s+class="active"/, 'Train Studio should default to ultra tier in HTML');
  assert.match(mainJs, /tier:\s*'ultra'/, 'Train Studio state should default to ultra tier');

  const asideMatch = html.match(/<aside>([\s\S]*?)<\/aside>/);
  assert.ok(asideMatch, 'Expected <aside> in trains.html');
  const htmlLabelCount = (asideMatch[1].match(/<div class="ctrl-head">[\s\S]*?<label\b/g) || []).length;
  const labelKeysMatch = mainJs.match(/const labelKeys = \[([\s\S]*?)\];/);
  assert.ok(labelKeysMatch, 'Expected labelKeys array in main.js');
  const jsLabelKeys = [...labelKeysMatch[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  assert.equal(jsLabelKeys.length, htmlLabelCount, 'aside .ctrl-head label count must match labelKeys');
  assert.ok(jsLabelKeys.includes('trains_label_tier'));

  for (const key of [
    'trains_label_tier', 'trains_tier_aria', 'trains_tier_ultra', 'trains_tier_high', 'trains_tier_balanced', 'trains_tier_low', 'trains_tier_meta',
    'trains_assembly_consist6', 'trains_assembly_consist6_live', 'trains_consist6_label',
  ]) {
    assert.ok(messages[key]?.zh && messages[key]?.en, `Missing bilingual i18n entry for ${key}`);
  }
  assert.match(html, /data-assembly="consist6"/, 'Missing 6-car consist button in trains.html');
  assert.match(mainJs, /consist6/, 'Missing consist6 handling in main.js');
});

test('vite.config.js mounts Unity model-tiers fallback alongside Blender staging for 4-LOD selection', () => {
  const viteCfg = readFileSync(resolve(MODEL_ROOT, 'vite.config.js'), 'utf8');
  assert.match(viteCfg, /\/train-unity-tiers\//);
  assert.match(viteCfg, /hasUnityUltra/);
  assert.match(viteCfg, /hasUnityBalanced/);
  assert.match(viteCfg, /hasUnityLow/);
});

test('trains.html provides a blurred viewport loading overlay with bilingual progress strings', () => {
  const html = readFileSync(resolve(MODEL_ROOT, 'trains.html'), 'utf8');
  const css = readFileSync(resolve(MODEL_ROOT, 'src/trains/style.css'), 'utf8');
  const mainJs = readFileSync(resolve(MODEL_ROOT, 'src/trains/main.js'), 'utf8');
  const viewerJs = readFileSync(resolve(MODEL_ROOT, 'src/trains/viewer.js'), 'utf8');

  assert.match(html, /id="stage-panes"[\s\S]*id="train-loading-overlay"/);
  assert.match(html, /id="loading-title"/);
  assert.match(html, /id="loading-sub"/);
  assert.match(html, /id="loading-progress-bar"/);
  assert.match(css, /\.viewport-loading\{[^}]*backdrop-filter:blur\(/);
  assert.match(mainJs, /showLoadingOverlay/);
  assert.match(mainJs, /hideLoadingOverlay/);
  assert.match(viewerJs, /onProgress/);

  for (const key of ['trains_loading_preparing', 'trains_loading_parts', 'trains_loading_assembling']) {
    assert.ok(messages[key]?.zh && messages[key]?.en, `Missing bilingual i18n entry for ${key}`);
  }
});
