# Unity Anime Animation Contacts

## Anime animation contacts

Pass the passenger's `BagId` to `AnimeContactRig.Apply` in gameplay, studio
captures and comparison snapshots. Only a handbag or purse closes the carrying
hand. Keep the handle pivot and wrist swing independent. Check the fingers
around the handle in the side view of `woman-commuter-walk` at 0.28 s and
the seated purse in `girl-skirt-sit`. Verify the hand releases on a bag swap.

Trace interaction IDs, physical gate direction and destination floor from
`StationServiceRuntime` through `StationPassengerFrame` and `SessionPassengerFeed`.
Payment keeps the gate ID after admission clears the server. In
`Runtime/App/Views/PassengerCrowdView.cs`, resolve `AnimeContact` after interpolation
and apply `AnimeContactRig` after sampling the base clip. Keep these corrections
in presentation so they leave route timing and simulation positions intact.

- Walk phase follows cumulative `WalkDistance` and the scaled baked stride
  (reconciled 1:1 to actual net post-separation floor displacement by
  `StationServiceRuntime.SnapshotPreStepMotion`/`ReconcileFloorMotion`, with
  `StepWalk` skipping backward `AlignRouteStart` jogs, continuing `timeLeft`
  after warm sparse refills, and `StationSparsePolicy.RefillThreshold = 7`).
  Distance already includes fast-forward. Check skipped ticks and pause at
  1×, 4×, 16× and 64×. Keep walking through card and QR reaches. In PlayMode,
  `PassengerCrowdView` aims on-foot actors along actual rendered floor velocity,
  integrates `PlayWalkPhase` incrementally from rendered travel + `0.24 m/rad`
  turn pivot arcs (capturing `prevPos` before `sectionClip` syncs
  `RootTransform.position`/`LastPosition` so cutaway views never zero
  `frameDelta`/`posMoved`), uses `WalkSlow` during slow shuffling/turns, prioritizes
  walking samples (`MaxSteadyAnimationSamplesPerFrame = 320`, `40 m` priority,
  `0.016 s` `minDelta` within `35 m`), and layers `AnimeContactRig.ApplyTurn`
  (head/chest turn anticipation + curve banking) after `Apply`; `StationServiceRuntime.StepOut`
  sets `Activity = Walk` and `WalkWeight = 1` on `Phase.Stepping` so alighting
  passengers walk across the doorway threshold instead of sliding in `Wait`.
- Check the approach face on both gate variants, vending keypad offsets and
  `VerticalModuleViews.FloorButton` for both elevator panels. Recheck measured
  anchors when replacing a prefab. Office, screening desk, ticket booth (8 s),
  and help desk (9 s) seated typing use seat-relative key heights in
  `AnimeContactRig.Staff` (booth keyboard target `(0.04, 0.789, 0.245)` matching
  `BoothModuleViews` key tops at `0.7885 m`, seated at `(desk.X, depth + 0.43)`
  in `StationStaffPlanner.cs`).
- For stair toes, raised exits and rail clearance, compare the projected
  `StationRidePath.Flight`, rail width and deck height with the rendered geometry.
  Check both directions on adults and children. `AnimeContactRig.Stairs` swings
  each foot in one continuous diagonal arc directly from step `X - 1` to `X + 1`
  (clamped at flight ends) with upright tread-level pelvis, subtle walking bob,
  `0.988 × legLength` soft stance reach, and ball-of-foot push-off/touchdown pitch;
  `AnimeContactRig.StairWalkTime` (`uEff * 0.5` cycles, mirrored in `PassengerCrowdView`,
  `AnimePeopleStudioCapture`, and Web `contact-rig.js` `stairWalkTime`) locks the base
  `Walk` arm-swing cycle 1:1 contralaterally to the stair step cadence. `AnimeContact.Resolve` seats riders
  at `0.355 m` (adults) / `0.275 m` (children) from the rail with crown target
  `1.03 * Sqrt(1 + slope^2)`, and `AnimeContactRig` `Kind.Rail` reaches forward along
  `railDir` with a forearm-aligned palm atop the 102 mm rubber belt and cupped fingers
  (guarded by `AnimeContactTests` fingertip-on-belt and `< 55°` adult / `< 65°` child
  forearm-to-palm angle checks).
- In standalone exploded view (`StationExplodedTrayBuilder.ApplyPassengerFrames`),
  populate `PassengerPose.PresentationOffset{X,Y,Z}` with the owning tray's
  `packed + manual` shift and interpolate `RideProgress` + `RidePath.Sample`
  only while `prior.OwnerTrayIndex == ownerIdx` (teleporting cleanly across
  storeys, matching Web `explodedPoses` + `ExplodedLayout.offsetPoses` +
  `CrowdSystem.teleportBetweenStoreys`). `AnimeContact.Resolve` offsets the
  sampled escalator centreline by `(PresentationOffsetX, PresentationOffsetY)`
  and stair `StartY` by `PresentationOffsetZ` so riders and handrail/stair IK
  stay anchored to their shifted tray instead of pulling sideways into empty
  space. Verify with `AnimeContactTests.ExplodedPresentationOffsetKeepsEscalatorAndStairContactsOnShiftedTray`
  and PlayMode `StationExplodedViewPlayTests.ExplodedEscalatorRidersStayOnShiftedTrayAndTeleportAcrossStoreys`.

Run from the repo root with the live Editor open. The motion capture is
opt-in and otherwise skipped by the contact suite.

```powershell
./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter AnimeContactTests
./unity/scripts/metro-editor.ps1 test -Mode EditMode -TestFilter AnimePeopleGeneratorTests
./unity/scripts/metro-editor.ps1 smoke -Demo zoo -StopAfter
```

For the 18-second review, create an empty
`.preview/unity/anime-people-review/contacts/record.flag`, run the EditMode
filter `RecordContactMotion` alone, then remove the flag even if capture fails.
From that contacts directory, encode the 432 frames with
`ffmpeg -framerate 24 -i frames/%04d.png -frames:v 432 -c:v libx264 -pix_fmt yuv420p -movflags +faststart review.mp4`.
Inspect gate, vending, elevator, keyboard, stairs and escalator shots in order.
Manual Editor renders need fresh skin matrices each frame. Check that limbs
move independently of the root. Keep captures under `.preview/`.

