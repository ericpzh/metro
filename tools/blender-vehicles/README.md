# Guangzhou street vehicles

The Street menu offers 30 static choices from 16 editable Blender scenes and 14 extra paint schemes. The Guangzhou photos in the local reference folder informed the saloon grille, long-roof crossover, low MPV, two-tone minivan, squared 4×4, taxi signs, bus panels, truck fairing and banded mixer drum. All models omit brand badges and commercial markings; four-wheeled vehicles carry randomly generated Guangzhou (`粤A`) GA 36-2018 licence plates coloured by powertrain (small BEV `D` / PHEV `F` white-to-green gradient, small ICE royal blue, large EV yellow/green split ending in `D`, and heavy diesel golden yellow). The yellow taxi paints the lower panels in body colour. The green taxi keeps silver panels.

Open a file in `blender/vehicles` with Blender 5.3. The scenes use metres with Z up and positive Y forward. The Photography collection contains the studio floor, lights and camera. Play frames 1–180 for an orbit. Select the top-level vehicle empty and adjust `lamps` between 0 and 1. Keyframe `distance_m` to roll the wheels with travel.

The two rider scenes use the project’s anime passengers with clothing textures packed into the Blender files. The passenger armatures hold fixed riding poses. The empty two-wheelers have stands down. In the standalone GLBs, every vehicle has a Turntable clip. The Drive clip moves the vehicle ten metres in four seconds and rotates the wheels, except on the empty two-wheelers. There is no pedal cycle.

## Export edited Blender files

Run from the repository root.

```powershell
$blender = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
& $blender -b --factory-startup --python-exit-code 1 -P tools/blender-vehicles/extract.py
node tools/blender-vehicles/pack.mjs
node tools/unity-assets/export-street-fleet.mjs
npm --prefix game run build
$env:MENU_BASE_IDS = node --input-type=module -e "import { PARKED_VEHICLES } from './game/src/sim/parkedVehicles.ts'; console.log(PARKED_VEHICLES.map(v => 'parked-' + v.variant).join(','))"
node tools/render-menu-thumbnails.mjs
node tools/check-road-vehicles.mjs
node --test game/test/road-vehicles.test.mjs
./unity/scripts/metro-unity.ps1 test -Mode EditMode -TestFilter StreetFleetTests -OutputDirectory .preview/unity/blender-vehicles
```

The extractor evaluates geometry under the named vehicle empty. Use one material per mesh, keep the wheel assemblies under their original axle empties and leave the rig at rest on frame one. The packer produces full-detail Y-up review GLBs in `.preview/vehicles` and simplified Z-up game meshes in `game/public/vehicles`. Unity consumes those same parked meshes through the street fleet exporter. Both games use opaque glass and unlit parked lenses. All parked cars, buses, trucks and ridden two-wheelers have three Blender detail levels. The two empty two-wheelers use procedural geometry on Low. Moving traffic uses procedural cars and buses plus the two Blender riders. The Web renderer uses procedural placeholders while files load. Web paint options share geometry files. Edit paint assignments in `game/src/sim/parkedVehicles.ts` before repacking.

Check the studio and wheel drivers with the following command.

```powershell
& $blender -b --factory-startup --python-exit-code 1 -P tools/blender-vehicles/check_rigs.py
```

## Recreate the initial scenes

`build.py` regenerates and **overwrites** the specified source scenes, including any manual edits. With no vehicle names it recreates all sixteen. For example, to regenerate only the two cars with Cycles previews, use

```powershell
& $blender -b --factory-startup --python-exit-code 1 -P tools/blender-vehicles/build.py -- sedan suv --render
```
