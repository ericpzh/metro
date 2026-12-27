import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const MODEL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.join(MODEL_ROOT, 'public', 'sounds');
const MANIFEST_PATH = path.join(ROOT, 'station', 'manifest.json');

test('Station & train soft white-noise sounds exist, match SHA-256, expose no local paths, and satisfy softness bounds', () => {
  const manifestText = fs.readFileSync(MANIFEST_PATH, 'utf8');
  const htmlText = fs.readFileSync(path.join(MODEL_ROOT, 'sounds.html'), 'utf8');
  const msgText = fs.readFileSync(path.join(MODEL_ROOT, 'src', 'i18n', 'messages.js'), 'utf8');
  for (const [label, text] of [['manifest.json', manifestText], ['sounds.html', htmlText], ['messages.js', msgText]]) {
    assert.ok(!/[A-Za-z]:\\Users\\|\/Users\/|\\Downloads\\/i.test(text), `Personal local path leaked in ${label}`);
  }
  const entries = JSON.parse(manifestText);
  assert.equal(entries.length, 8);
  const categories = new Set(entries.map((e) => e.category));
  for (const required of ['base', 'train_accel', 'train_brake', 'broadcast', 'warning', 'door_open', 'door_close', 'turnstile']) {
    assert.ok(categories.has(required), `Missing category: ${required}`);
  }
  const allowedBuses = new Set(['ambience', 'train', 'effects']);
  for (const entry of entries) {
    assert.equal(entry.local_ref, undefined, `Legacy local_ref should not exist on ${entry.id}`);
    assert.ok(entry.role === 'loop' || entry.role === 'additive', `Invalid role on ${entry.id}: ${entry.role}`);
    assert.ok(allowedBuses.has(entry.bus), `Invalid bus on ${entry.id}: ${entry.bus}`);
    assert.equal(entry.loop, entry.role === 'loop', `Role/loop mismatch on ${entry.id}`);
    assert.ok(entry.field_ref_zh && entry.field_ref_en, `Missing bilingual field_ref on ${entry.id}`);
    const filePath = path.join(ROOT, entry.file);
    assert.ok(fs.existsSync(filePath), `Missing audio file: ${entry.file}`);
    const buf = fs.readFileSync(filePath);
    assert.equal(buf.length, entry.bytes, `Byte length mismatch for ${entry.file}`);
    const digest = crypto.createHash('sha256').update(buf).digest('hex');
    assert.equal(digest, entry.sha256, `SHA-256 mismatch for ${entry.file}`);
    assert.ok(entry.title_zh && entry.title_en, `Missing bilingual title for ${entry.id}`);
    assert.ok(entry.desc_zh && entry.desc_en, `Missing bilingual description for ${entry.id}`);
    assert.ok(Array.isArray(entry.online_refs) && entry.online_refs.length > 0, `Missing online refs for ${entry.id}`);
    const m = entry.metrics;
    assert.ok(m.peak > 0.05 && m.peak <= 0.98, `Peak out of clean bounds for ${entry.id}: ${m.peak}`);
    assert.ok(m.rms > 0.01 && m.rms <= 0.40, `RMS out of bounds for ${entry.id}: ${m.rms}`);
    const dt = entry.default_tuning;
    assert.ok(dt && typeof dt === 'object', `Missing default_tuning for ${entry.id}`);
    assert.ok(dt.gain >= 0 && dt.gain <= 2, `Invalid default gain for ${entry.id}`);
    assert.ok(dt.pitchSt >= -18 && dt.pitchSt <= 6, `Invalid default pitchSt for ${entry.id}`);
    assert.ok(dt.hpHz >= 20 && dt.hpHz <= 1500, `Invalid default hpHz for ${entry.id}`);
    assert.ok(dt.lpHz >= 1000 && dt.lpHz <= 16000, `Invalid default lpHz for ${entry.id}`);
    assert.ok(dt.softDb >= -18 && dt.softDb <= 0, `Invalid default softDb for ${entry.id}`);
  }
});
