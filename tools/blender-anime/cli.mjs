#!/usr/bin/env node
/**
 * Direct agentic & developer CLI for the Blender 5.3 anime human pipeline (Phase 1 Hair & Phase 2 Outfits).
 *
 * Commands:
 *   status                                                      Show Blender version, templates, staged assets
 *   init-templates                                              Build 4 canonical 50-bone mannequin .blend templates
 *   new-hair    --cut F01 [--body woman] [--from-current]       Scaffold blender/anime-people/hair/F01.blend
 *   new-outfit  --outfit burgundy-sand [--body woman] [...]     Scaffold blender/anime-people/outfits/<id>.blend
 *   export-hair --cut F01 [--bodies woman,girl] [--no-render]   Export Phase 1 hair to .preview/blender-anime/
 *   export-outfit --outfit <id> [--bodies ...] [--no-render]    Export Phase 2 outfit to .preview/blender-anime/
 *   export-staff  (--role <r> | --city <c> --role <r> | --all | --merge-manifests) [--sidecar] [--no-render]
 *   inspect     <file.blend>                                    Headless JSON geometry/rig/UV audit
 *   exec        <file.blend> --script <py> | --expr <py> [--save] Run custom Python directly in Blender 5.3
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import {
  HAIR_SRC_DIR,
  OUTFIT_SRC_DIR,
  PY_DIR,
  detectBlender,
  getBlenderStatus,
  runBlenderPythonSync,
} from './catalog.mjs';

function parseFlags(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
}

function main() {
  const [cmd = 'status', ...rest] = process.argv.slice(2);
  const { pos, flags } = parseFlags(rest);

  switch (cmd) {
    case 'status': {
      console.log(JSON.stringify(getBlenderStatus(), null, 2));
      return;
    }

    case 'init-templates': {
      const res = runBlenderPythonSync(join(PY_DIR, 'build_templates.py'));
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    case 'new-hair': {
      const cut = flags.cut || pos[0];
      if (!cut) throw new Error('Usage: new-hair --cut F01 [--body woman] [--from-current] [--overwrite]');
      const pyArgs = ['--kind', 'hair', '--id', cut];
      if (flags.body) pyArgs.push('--body', flags.body);
      if (flags['from-current']) pyArgs.push('--from-current');
      if (flags.overwrite) pyArgs.push('--overwrite');
      if (flags.out) pyArgs.push('--out', resolve(flags.out));
      const res = runBlenderPythonSync(join(PY_DIR, 'scaffold.py'), pyArgs);
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    case 'new-outfit': {
      const outfit = flags.outfit || pos[0];
      if (!outfit) throw new Error('Usage: new-outfit --outfit <id> [--body woman] [--from-current] [--overwrite]');
      const pyArgs = ['--kind', 'outfit', '--id', outfit];
      if (flags.body) pyArgs.push('--body', flags.body);
      if (flags['from-current']) pyArgs.push('--from-current');
      if (flags.overwrite) pyArgs.push('--overwrite');
      if (flags.out) pyArgs.push('--out', resolve(flags.out));
      const res = runBlenderPythonSync(join(PY_DIR, 'scaffold.py'), pyArgs);
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    case 'export-hair': {
      if (flags.all) {
        const files = existsSync(HAIR_SRC_DIR)
          ? readdirSync(HAIR_SRC_DIR).filter(f => f.toLowerCase().endsWith('.blend')).sort()
          : [];
        const results = [];
        for (const f of files) {
          const cut = basename(f, '.blend').toUpperCase();
          const pyArgs = ['--blend', join(HAIR_SRC_DIR, f), '--cut', cut];
          if (flags.bodies) pyArgs.push('--bodies', flags.bodies);
          if (flags['no-render']) pyArgs.push('--no-render');
          if (flags['render-size']) pyArgs.push('--render-size', flags['render-size']);
          results.push(runBlenderPythonSync(join(PY_DIR, 'export_hair.py'), pyArgs));
        }
        console.log(JSON.stringify({ ok: true, count: results.length, results }, null, 2));
        return;
      }
      const cut = (flags.cut || pos[0] || '').toUpperCase();
      if (!cut) throw new Error('Usage: export-hair --cut F01 [--blend path] [--bodies woman,girl] [--no-render] | --all');
      const blend = flags.blend ? resolve(flags.blend) : join(HAIR_SRC_DIR, `${cut}.blend`);
      const pyArgs = ['--blend', blend, '--cut', cut];
      if (flags.bodies) pyArgs.push('--bodies', flags.bodies);
      if (flags['no-render']) pyArgs.push('--no-render');
      if (flags['render-size']) pyArgs.push('--render-size', flags['render-size']);
      const res = runBlenderPythonSync(join(PY_DIR, 'export_hair.py'), pyArgs);
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    case 'export-outfit': {
      if (flags.all) {
        const files = existsSync(OUTFIT_SRC_DIR)
          ? readdirSync(OUTFIT_SRC_DIR).filter(f => f.toLowerCase().endsWith('.blend')).sort()
          : [];
        const results = [];
        for (const f of files) {
          const outfit = basename(f, '.blend');
          const pyArgs = ['--blend', join(OUTFIT_SRC_DIR, f), '--outfit', outfit];
          if (flags.bodies) pyArgs.push('--bodies', flags.bodies);
          if (flags['no-render']) pyArgs.push('--no-render');
          if (flags['render-size']) pyArgs.push('--render-size', flags['render-size']);
          results.push(runBlenderPythonSync(join(PY_DIR, 'export_outfit.py'), pyArgs));
        }
        console.log(JSON.stringify({ ok: true, count: results.length, results }, null, 2));
        return;
      }
      const outfit = flags.outfit || pos[0];
      if (!outfit) throw new Error('Usage: export-outfit --outfit <id> [--blend path] [--bodies ...] [--no-render] | --all');
      const blend = flags.blend ? resolve(flags.blend) : join(OUTFIT_SRC_DIR, `${outfit}.blend`);
      const pyArgs = ['--blend', blend, '--outfit', outfit];
      if (flags.bodies) pyArgs.push('--bodies', flags.bodies);
      if (flags['no-render']) pyArgs.push('--no-render');
      if (flags['render-size']) pyArgs.push('--render-size', flags['render-size']);
      const res = runBlenderPythonSync(join(PY_DIR, 'export_outfit.py'), pyArgs);
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    case 'export-staff': {
      const pyArgs = [];
      if (flags.all) pyArgs.push('--all');
      if (flags.role) pyArgs.push('--role', flags.role);
      if (flags.city) pyArgs.push('--city', flags.city);
      if (flags.bodies) pyArgs.push('--bodies', flags.bodies);
      if (flags['no-render']) pyArgs.push('--no-render');
      if (flags['render-size']) pyArgs.push('--render-size', flags['render-size']);
      if (flags.sidecar) pyArgs.push('--sidecar');
      if (flags['merge-manifests']) pyArgs.push('--merge-manifests');
      if (pyArgs.length === 0) {
        throw new Error(
          'Usage: export-staff (--role <role> | --city <city> --role <role> | --all | --merge-manifests) [--bodies woman,man] [--sidecar] [--no-render] [--render-size 1024]'
        );
      }
      const res = runBlenderPythonSync(join(PY_DIR, 'export_staff.py'), pyArgs, {
        timeoutMs: 1800000,
      });
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    case 'inspect': {
      const file = flags.blend || pos[0];
      if (!file) throw new Error('Usage: inspect <path/to/file.blend>');
      const res = runBlenderPythonSync(join(PY_DIR, 'inspect_blend.py'), [resolve(file)]);
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    case 'exec': {
      const file = flags.blend || pos[0];
      const info = detectBlender();
      if (!info.available) throw new Error(info.error);
      const bArgs = ['--background'];
      if (file) bArgs.push(resolve(file));
      if (flags.script) {
        bArgs.push('--python', resolve(flags.script));
      } else if (flags.expr) {
        let code = String(flags.expr);
        if (flags.save) code += '; import bpy; bpy.ops.wm.save_mainfile()';
        bArgs.push('--python-expr', code);
      } else {
        throw new Error('Usage: exec [file.blend] (--script path.py | --expr "python code") [--save]');
      }
      const out = execFileSync(info.executable, bArgs, {
        encoding: 'utf8',
        timeout: 300000,
        maxBuffer: 32 * 1024 * 1024,
        windowsHide: true,
      });
      process.stdout.write(out);
      return;
    }

    default:
      console.error(`Unknown command: ${cmd}`);
      process.exit(1);
  }
}

try {
  main();
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }, null, 2));
  process.exit(1);
}
