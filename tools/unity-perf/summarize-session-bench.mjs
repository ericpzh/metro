#!/usr/bin/env node
/**
 * Summarize (and optionally diff) a StationSessionBenchmark JSON report into Markdown.
 *
 * Usage:
 *   node tools/unity-perf/summarize-session-bench.mjs <report.json> [--compare <baseline.json>]
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.length < 1) {
  console.error('Usage: node tools/unity-perf/summarize-session-bench.mjs <report.json> [--compare <baseline.json>]');
  process.exit(1);
}

const reportPath = path.resolve(args[0]);
const cmpIdx = args.indexOf('--compare');
const comparePath = cmpIdx >= 0 && args[cmpIdx + 1] ? path.resolve(args[cmpIdx + 1]) : null;

const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const baseline = comparePath ? JSON.parse(fs.readFileSync(comparePath, 'utf8')) : null;

const fmt = (v, digits = 1) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '—');
const diffStr = (cur, base, digits = 1, unit = ' ms') => {
  if (typeof cur !== 'number' || typeof base !== 'number' || !Number.isFinite(cur) || !Number.isFinite(base)) return '';
  const d = cur - base;
  const sign = d >= 0 ? '+' : '';
  return ` (${sign}${d.toFixed(digits)}${unit})`;
};

const env = report.environment ?? {};
const overall = report.overallSummary ?? {};
const baseOverall = baseline?.overallSummary ?? null;

const lines = [];
lines.push(`# Tianhe Park Player-Session Benchmark Summary`);
lines.push('');
lines.push(`- **Status**: \`${report.status ?? 'unknown'}\` · **Demo**: \`${report.demo ?? 'tianhe'}\` (${report.initialCells ?? '?'} cells, ${report.initialModules ?? '?'} modules)`);
lines.push(`- **Hardware**: ${env.cpu ?? '?'} · ${env.gpu ?? '?'} (${env.gpuApi ?? '?'}) · ${env.screenWidth ?? '?'}×${env.screenHeight ?? '?'} · Quality \`${env.qualityLevel ?? '?'}\``);
lines.push(`- **Overall Commits**: ${overall.totalCommits ?? 0} committed (${overall.totalMisses ?? 0} misses, ${overall.totalFallbacks ?? 0} fallbacks)`);
lines.push(
  `- **Overall Host Present (Unity C# + URP)**: P50 **${fmt(overall.hostPresentMs?.p50)} ms**${diffStr(overall.hostPresentMs?.p50, baseOverall?.hostPresentMs?.p50)} · ` +
  `P95 **${fmt(overall.hostPresentMs?.p95)} ms**${diffStr(overall.hostPresentMs?.p95, baseOverall?.hostPresentMs?.p95)} · ` +
  `Max **${fmt(overall.hostPresentMs?.max)} ms**`
);
lines.push(
  `- **Overall E2E Present (WebView2 + Unity)**: P50 **${fmt(overall.presentMs?.p50)} ms**${diffStr(overall.presentMs?.p50, baseOverall?.presentMs?.p50)} · ` +
  `P95 **${fmt(overall.presentMs?.p95)} ms**${diffStr(overall.presentMs?.p95, baseOverall?.presentMs?.p95)} · ` +
  `Max **${fmt(overall.presentMs?.max)} ms**`
);
if (overall.burstTotals?.burstCount > 0) {
  const b = overall.burstTotals;
  lines.push(`- **10 Hz Rapid Bursts**: ${b.committedClicks}/${b.intendedClicks} committed across ${b.burstCount} bursts (${b.droppedClicks} dropped)`);
}
lines.push('');

// Per-scenario overview
lines.push('## Scenario Overview');
lines.push('');
lines.push('| Scenario | Commits (Miss/FB) | Host Present P50 / P95 / Max (ms) | E2E Present P50 / P95 / Max (ms) | Hover P50 / Max (ms) | Zone Overlay Full / Cached (ms) | Avg / 1% Low FPS |');
lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const [name, s] of Object.entries(report.scenarios ?? {})) {
  const cs = s.commitSummary ?? {};
  const hp = cs.hostCommandToPresentMs ?? {};
  const pm = cs.releaseToFirstFrameMs ?? {};
  const hv = s.hoverSummary?.totalMs ?? {};
  const zf = s.zoneOverlaySummary?.fullRebuildMs ?? {};
  const zc = s.zoneOverlaySummary?.cachedActivationMs ?? {};
  const fp = s.framePacingMs ?? {};
  lines.push(
    `| \`${name}\` | ${cs.committed ?? 0} (${cs.misses ?? 0}/${cs.fallbacks ?? 0}) | ` +
    `${fmt(hp.p50)} / ${fmt(hp.p95)} / ${fmt(hp.max)} | ` +
    `${fmt(pm.p50)} / ${fmt(pm.p95)} / ${fmt(pm.max)} | ` +
    `${fmt(hv.p50)} / ${fmt(hv.max)} | ` +
    `${fmt(zf.max)} / ${fmt(zc.max)} | ` +
    `${fmt(fp.averageFps)} / ${fmt(fp.onePercentLowFps)} |`
  );
}
lines.push('');

// Rapid-burst breakdown
const allBursts = [];
for (const [name, s] of Object.entries(report.scenarios ?? {})) {
  for (const b of s.bursts ?? []) allBursts.push({ scenario: name, ...b });
}
if (allBursts.length > 0) {
  lines.push('## 10 Clicks/sec Rapid Placement & Undo Bursts');
  lines.push('');
  lines.push('| Burst | Committed / Intended | Dropped | Throughput (obj/s) | Host Present P50 / P95 / Max (ms) | Max Sched Lag (ms) | GC0 | Drop Reasons |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
  for (const b of allBursts) {
    const hp = b.hostPresentMs ?? {};
    const reasons = b.dropReasons ? Object.entries(b.dropReasons).map(([k, v]) => `${k}×${v}`).join(', ') : '—';
    lines.push(
      `| \`${b.label}\` | ${b.committedClicks} / ${b.intendedClicks} | ${b.droppedClicks} | ` +
      `${fmt(b.effectiveObjectsPerSec, 2)} | ${fmt(hp.p50)} / ${fmt(hp.p95)} / ${fmt(hp.max)} | ` +
      `${fmt(b.maxScheduleLagMs)} | ${b.gc0Delta ?? 0} | ${reasons || '—'} |`
    );
  }
  lines.push('');
}

// Preview + WASD camera pan sessions
const panScenario = report.scenarios?.['preview-pan-drag'];
if (panScenario?.panSessions?.length) {
  lines.push('## Preview & Click-Drag + WASD Camera Pan');
  lines.push('');
  lines.push('| Session | Travel (m) | Avg / 1% Low FPS | Frame P50 / P95 / Max (ms) | Hover P50 / Max (ms) | GC0 |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: |');
  for (const p of panScenario.panSessions) {
    lines.push(
      `| \`${p.op}\` | ${fmt(p.cameraTravelMetres)} | ${fmt(p.averageFps)} / ${fmt(p.onePercentLowFps)} | ` +
      `${fmt(p.p50Ms)} / ${fmt(p.p95Ms)} / ${fmt(p.maxMs)} | ${fmt(p.hoverP50Ms)} / ${fmt(p.hoverMaxMs)} | ${p.gc0Delta ?? 0} |`
    );
  }
  lines.push('');
}

// Zone Map & View Switches
const zoneScenario = report.scenarios?.['zone-map'];
if (zoneScenario?.viewSwitches?.length) {
  lines.push('## Zone Map Overlay & Floor Switches');
  lines.push('');
  lines.push('| Operation | Present (ms) |');
  lines.push('| --- | ---: |');
  for (const v of zoneScenario.viewSwitches) {
    lines.push(`| \`${v.op}\` | ${fmt(v.presentMs)} |`);
  }
  lines.push('');
}

// Sign edits
const heavy = report.scenarios?.['heavy-build'];
if (heavy?.signEdits?.length) {
  lines.push('## Sign Edits (Commit vs Async Artwork Present)');
  lines.push('');
  lines.push('| Op | Sign ID | Commit Present (ms) | Full Artwork Present (ms) |');
  lines.push('| --- | --- | ---: | ---: |');
  for (const se of heavy.signEdits) {
    lines.push(`| \`${se.op}\` | \`${se.signId ?? '?'}\` | ${fmt(se.releaseToFirstFrameMs)} | ${fmt(se.commitToArtworkPresentedMs)} |`);
  }
  lines.push('');
}

// Leak & Drift Detector
const soak = report.scenarios?.['soak-leak'];
if (soak?.leakAndDrift) {
  const ld = soak.leakAndDrift;
  lines.push('## Soak / Slowdown & Leak Detection');
  lines.push('');
  lines.push(
    `- **Slowdown Detected**: \`${Boolean(ld.slowdownDetected)}\` (drift ratio: ${fmt(ld.latencyDriftRatio, 2)}×, slope: ${fmt(ld.latencySlopeMsPerWave, 2)} ms/wave)`
  );
  lines.push(
    `- **Leak Suspected**: \`${Boolean(ld.leakSuspected)}\` (Total Used Memory delta: ${fmt(ld.totalUsedMemoryDeltaMb, 1)} MB)`
  );
  if (ld.unityObjectDeltas) {
    const d = ld.unityObjectDeltas;
    lines.push(
      `- **Unity Object Deltas (baseline → post-cleanup)**: Meshes ${d.meshes >= 0 ? '+' : ''}${d.meshes}, Materials ${d.materials >= 0 ? '+' : ''}${d.materials}, Textures2D ${d.textures2D >= 0 ? '+' : ''}${d.textures2D}, RenderTextures ${d.renderTextures >= 0 ? '+' : ''}${d.renderTextures}, GameObjects ${d.gameObjects >= 0 ? '+' : ''}${d.gameObjects}`
    );
  }
  if (ld.findings?.length) {
    lines.push('- **Findings**:');
    for (const f of ld.findings) lines.push(`  - ${f}`);
  }
  lines.push('');
  if (soak.checkpoints?.length) {
    lines.push('| Checkpoint | Rev | Probe P50 (ms) | Idle Frame (ms) | Total Mem (MB) | Managed (MB) | Meshes | Materials | RTs | GOs |');
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const cp of soak.checkpoints) {
      lines.push(
        `| \`${cp.label}\` | ${cp.document?.revision ?? 0} | ${fmt(cp.probeP50Ms)} | ${fmt(cp.idleMedianFrameMs, 2)} | ` +
        `${fmt(cp.memoryMb?.totalUsed)} | ${fmt(cp.memoryMb?.managedHeap)} | ` +
        `${cp.unityObjects?.meshes ?? 0} | ${cp.unityObjects?.materials ?? 0} | ${cp.unityObjects?.renderTextures ?? 0} | ${cp.unityObjects?.gameObjects ?? 0} |`
      );
    }
    lines.push('');
  }
}

// Backdrop & StationFrontage Orbit
const backdrop = report.scenarios?.['backdrop-orbit'];
if (backdrop?.backdrops || backdrop?.viewSwitches?.length) {
  lines.push('## Hide UI Backdrops & Frontage Rebuild');
  lines.push('');
  if (backdrop.backdrops) {
    lines.push('| Sky Style | Avg FPS | 1% Low FPS | P50 (ms) | P95 (ms) | Max (ms) |');
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: |');
    for (const [style, fp] of Object.entries(backdrop.backdrops)) {
      lines.push(`| \`${style}\` | ${fmt(fp.averageFps)} | ${fmt(fp.onePercentLowFps)} | ${fmt(fp.p50Ms)} | ${fmt(fp.p95Ms)} | ${fmt(fp.maxMs)} |`);
    }
    lines.push('');
  }
  if (backdrop.viewSwitches?.length) {
    lines.push('| Hide UI / Frontage Toggle | Present (ms) |');
    lines.push('| --- | ---: |');
    for (const v of backdrop.viewSwitches) lines.push(`| \`${v.op}\` | ${fmt(v.presentMs)} |`);
    lines.push('');
  }
}

// Time-of-day scrub
const timeScrub = report.scenarios?.['time-scrub'];
if (timeScrub?.duskPausedMs) {
  lines.push('## Time-of-Day Scrub (`sim.seek`)');
  lines.push('');
  lines.push('| Sweep | Avg FPS | 1% Low FPS | P50 (ms) | P95 (ms) | Max (ms) |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: |');
  for (const [label, fp] of [
    ['dusk-paused (16:30→20:30)', timeScrub.duskPausedMs],
    ['full-24h-paused (00:00→23:00)', timeScrub.full24hPausedMs],
    ['dusk-live-1x (16:30→20:30)', timeScrub.duskLive1xMs],
  ]) {
    if (!fp) continue;
    lines.push(`| \`${label}\` | ${fmt(fp.averageFps)} | ${fmt(fp.onePercentLowFps)} | ${fmt(fp.p50Ms)} | ${fmt(fp.p95Ms)} | ${fmt(fp.maxMs)} |`);
  }
  lines.push('');
}

// Live 3-tier LOD switch
const lodSwitch = report.scenarios?.['lod-switch'];
if (lodSwitch?.switches?.length) {
  lines.push('## Live 3-Tier Model Detail Switch (`High → Balanced → Low → High`)');
  lines.push('');
  lines.push('| Step | Profile | Switch (ms) | Total Mem (MB) | Materials | Meshes |');
  lines.push('| ---: | --- | ---: | ---: | ---: | ---: |');
  for (const sw of lodSwitch.switches) {
    lines.push(
      `| ${sw.step} | \`${sw.profile}\` | ${fmt(sw.switchMs)} | ${fmt(sw.checkpoint?.memoryMb?.totalUsed)} | ` +
      `${sw.checkpoint?.unityObjects?.materials ?? 0} | ${sw.checkpoint?.unityObjects?.meshes ?? 0} |`
    );
  }
  if (lodSwitch.leakAndDrift) {
    lines.push('');
    lines.push(`- **LOD Switch Leak Suspected**: \`${Boolean(lodSwitch.leakAndDrift.leakSuspected)}\` (Total Used Memory delta: ${fmt(lodSwitch.leakAndDrift.totalUsedMemoryDeltaMb, 1)} MB)`);
  }
  lines.push('');
}

// Start-screen / cold boot & flythrough
const fly = report.scenarios?.['start-flythrough'];
if (fly?.shots?.length) {
  lines.push('## Cold Boot & Multi-Shot Flythrough');
  lines.push('');
  lines.push(`- **Startup Ready**: ${fmt(fly.startupWaitMs)} ms · **Initial Demo Open**: ${fmt(fly.initialOpenDemoMs)} ms`);
  lines.push('');
  lines.push('| Shot | Level | Cut (ms) | Avg FPS | 1% Low FPS | Max (ms) |');
  lines.push('| ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const sh of fly.shots) {
    const fp = sh.framePacingMs ?? {};
    lines.push(`| ${sh.shot} | ${sh.level} m | ${fmt(sh.cutMs)} | ${fmt(fp.averageFps)} | ${fmt(fp.onePercentLowFps)} | ${fmt(fp.maxMs)} |`);
  }
  lines.push('');
}

// Top 10 spikes
if (overall.topSpikes?.length) {
  lines.push('## Top Latency Spikes');
  lines.push('');
  lines.push('| # | Operation | E2E Present (ms) | Host Present (ms) | Top C# Stage | Top Stage (ms) |');
  lines.push('| ---: | --- | ---: | ---: | --- | ---: |');
  overall.topSpikes.forEach((sp, i) => {
    lines.push(`| ${i + 1} | \`${sp.op}\` | ${fmt(sp.presentMs)} | ${fmt(sp.hostPresentMs)} | \`${sp.topStage || '—'}\` | ${fmt(sp.topStageMs)} |`);
  });
  lines.push('');
}

console.log(lines.join('\n'));
