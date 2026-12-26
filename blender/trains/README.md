# Blender 5.3 Train Modeling Sources (`blender/trains/`)

Canonical Blender 5.3 source `.blend` files for all Station Designer rolling-stock modules:

- `type-a/` — Type A (Guangzhou Line 1/2/8 baseline, 3.0 m × 22.0 m, 5 doors/side)
- `type-b/` — Type B (2.8 m × 19.5 m, 4 doors/side)
- `type-c/` — Type C (2.6 m × 19.0 m, 4 doors/side)
- `type-d/` — Type D express (Guangzhou 18/22 baseline, 3.3 m × 20.1 m, 4.6 m streamlined cab)
- `type-l/` — Type L linear motor (Guangzhou Line 4/5/6 baseline, 2.8 m × 16.8 m, 3 doors/side)
- `shared/` — `pantograph.blend` + 4 city cab marks (`train-mark-{beijing,chongqing,guangzhou,nanjing}.blend`)

## Quick Commands

```powershell
# Check status of all 35 train .blend sources and staged exports
npm run blender:trains:status

# Audit one train part .blend (bounds, doors, materials, warnings)
npm run blender:trains:inspect -- train-a-cab-lead

# Export High/Balanced/Low GLBs + Eevee studio preview renders to .preview/blender-trains/
npm run blender:trains:export -- train-a-cab-lead --render

# Export an entire stock class (all 6 modules)
npm run blender:trains:export -- --stock A --render

# Promote validated GLBs into Unity (preserving .glb.meta GUIDs)
npm run blender:trains:promote -- train-a-cab-lead
```

See [.agents/skills/metro-blender-trains/SKILL.md](../../.agents/skills/metro-blender-trains/SKILL.md) for full modeling contracts, door groove/cab authoring workflows, LOD rules, and Unity tier rebuild steps.
