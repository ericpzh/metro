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
  assert.equal(entries.length, 6);
  const categories = new Set(entries.map((e) => e.category));
  for (const required of ['train', 'door', 'broadcast', 'warning', 'talking', 'ambience']) {
    assert.ok(categories.has(required), `Missing category: ${required}`);
  }
  for (const entry of entries) {
    assert.equal(entry.local_ref, undefined, `Legacy local_ref should not exist on ${entry.id}`);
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
    assert.ok(m.peak > 0.05 && m.peak <= 0.36, `Peak out of soft bounds for ${entry.id}: ${m.peak}`);
    assert.ok(m.crest_db <= 13.0, `Crest factor too spiky for ${entry.id}: ${m.crest_db} dB`);
    assert.ok(m.above_4000hz_db <= -35.0, `High-frequency energy too sharp for ${entry.id}: ${m.above_4000hz_db} dB`);
  }
});
