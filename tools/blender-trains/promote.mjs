#!/usr/bin/env node
/**
 * Promote staged Blender 5.3 train GLBs from .preview/blender-trains/ into Unity:
 *   - Copies High GLBs over unity/Assets/StationDesigner/Generated/Models/<file>
 *     WITHOUT touching existing .glb.meta GUIDs or .prefab files.
 *   - Copies Balanced & Low GLBs into unity/Build/model-tiers/{balanced,low}/<file>
 *     so `metro build_model_tiers` / `metro-unity.ps1 build-model-tiers` packages them directly.
 *   - Updates unity/asset-recipes/blender-trains-promoted.json so export-model-tiers.mjs
 *     automatically preserves Blender-authored train LODs instead of overwriting with Three.js.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  PROMOTED_MANIFEST_PATH,
  STAGING_MANIFEST_PATH,
  STAGING_ROOT,
  UNITY_MODELS_DIR,
  UNITY_TIERS_EXPORT_DIR,
  findTrainPart,
  getAllTrainParts,
  sha256File,
} from './catalog.mjs';

export function promoteParts(partSlugs = null, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const allParts = getAllTrainParts();
  const targets = partSlugs && partSlugs.length > 0
    ? partSlugs.map(q => {
        const p = findTrainPart(q);
        if (!p) throw new Error(`Unknown train part: ${q}`);
        return p;
      })
    : allParts.filter(p => p.kind !== 'mark' && existsSync(join(STAGING_ROOT, 'high', p.file)));

  if (targets.length === 0) {
    throw new Error('No staged Blender train GLBs found under .preview/blender-trains/high/. Run export first.');
  }

  let promotedManifest = { schemaVersion: 1, updatedAt: '', parts: {} };
  if (existsSync(PROMOTED_MANIFEST_PATH)) {
    try {
      promotedManifest = JSON.parse(readFileSync(PROMOTED_MANIFEST_PATH, 'utf8'));
      promotedManifest.parts ??= {};
    } catch { /* start fresh */ }
  }

  let stagingManifest = null;
  if (existsSync(STAGING_MANIFEST_PATH)) {
    try { stagingManifest = JSON.parse(readFileSync(STAGING_MANIFEST_PATH, 'utf8')); } catch { /* ignore */ }
  }

  const promoted = [];
  for (const part of targets) {
    const ultraSrc = join(STAGING_ROOT, 'ultra', part.file);
    const highSrc = join(STAGING_ROOT, 'high', part.file);
    const balSrc = join(STAGING_ROOT, 'balanced', part.file);
    const lowSrc = join(STAGING_ROOT, 'low', part.file);
    if (!existsSync(highSrc)) {
      throw new Error(`Missing staged high GLB for ${part.slug}: ${highSrc}`);
    }
    const unityMeta = `${part.unityGlbPath}.meta`;
    if (!existsSync(unityMeta) && part.kind !== 'collector-shoe') {
      throw new Error(`Refusing to promote ${part.file}: existing Unity .meta not found at ${unityMeta}`);
    }

    const stagingEntry = stagingManifest?.parts?.[part.slug];
    if (stagingEntry?.validation) {
      for (const [tier, v] of Object.entries(stagingEntry.validation)) {
        if ((v.errors || 0) > 0 || (v.warnings || 0) > 0) {
          throw new Error(`Refusing to promote ${part.slug} (${tier}): gltf-validator reported ${v.errors} errors, ${v.warnings} warnings`);
        }
      }
    }

    if (!dryRun) {
      copyFileSync(highSrc, part.unityGlbPath);
      if (existsSync(ultraSrc)) {
        mkdirSync(join(UNITY_TIERS_EXPORT_DIR, 'ultra'), { recursive: true });
        copyFileSync(ultraSrc, join(UNITY_TIERS_EXPORT_DIR, 'ultra', part.file));
      }
      if (existsSync(balSrc)) {
        mkdirSync(join(UNITY_TIERS_EXPORT_DIR, 'balanced'), { recursive: true });
        copyFileSync(balSrc, join(UNITY_TIERS_EXPORT_DIR, 'balanced', part.file));
      }
      if (existsSync(lowSrc)) {
        mkdirSync(join(UNITY_TIERS_EXPORT_DIR, 'low'), { recursive: true });
        copyFileSync(lowSrc, join(UNITY_TIERS_EXPORT_DIR, 'low', part.file));
      }
    }

    const record = {
      slug: part.slug,
      id: part.id,
      file: part.file,
      stock: part.stock,
      kind: part.kind,
      blend: `blender/trains/${part.blendRel}`,
      ultraSha256: existsSync(ultraSrc) ? sha256File(ultraSrc) : null,
      highSha256: sha256File(highSrc),
      balancedSha256: existsSync(balSrc) ? sha256File(balSrc) : null,
      lowSha256: existsSync(lowSrc) ? sha256File(lowSrc) : null,
      promotedAt: new Date().toISOString(),
    };
    promotedManifest.parts[part.slug] = record;
    promoted.push(record);
  }

  promotedManifest.updatedAt = new Date().toISOString();
  if (!dryRun) {
    mkdirSync(resolve(PROMOTED_MANIFEST_PATH, '..'), { recursive: true });
    writeFileSync(PROMOTED_MANIFEST_PATH, JSON.stringify(promotedManifest, null, 2) + '\n');
  }

  return {
    ok: true,
    dryRun,
    count: promoted.length,
    manifestPath: PROMOTED_MANIFEST_PATH,
    nextStep: 'Rebuild Unity model tiers: ./unity/scripts/metro-unity.ps1 build-model-tiers -Manifest unity/Build/model-tiers (or in live Editor: metro build_model_tiers --only Formation*)',
    promoted,
  };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const slugs = args.filter(a => !a.startsWith('--'));
  const res = promoteParts(slugs.length ? slugs : null, { dryRun });
  console.log(JSON.stringify(res, null, 2));
}
