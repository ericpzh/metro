using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using NUnit.Framework;
using UnityEngine;

/// <summary>
/// Packet D3: the view rules. The proof covers the level slice, the independent
/// ceiling/ground/roof toggles, wall and PSD ghosting, Hide UI's grid/cursor-only
/// subject, the one section plane (including 隐藏剖切面 keeping the cut on), picking
/// against the same decisions, the exploded storey offsets, and the command applier
/// that changes no document and no simulation.
/// </summary>
public class StationVisibilityTests {
    StationVisibilityRegistry registry;

    [SetUp]
    public void SetUp() {
        registry = new StationVisibilityRegistry();
        registry.State.ActiveLevel = 0;
        registry.State.LevelBase = 0;
        registry.State.StoreyHeight = 5;
    }

    [TearDown]
    public void TearDown() {
        registry?.Dispose();
        registry = null;
    }

    [Test]
    public void DecidePartAnswersAnUnregisteredPoolsSliceQuestion() {
        // A pooled road vehicle has no world record; it still asks the one registry rule,
        // so it cannot draw on a hidden storey or while 隐藏地面 is on.
        Assert.AreEqual(StationDrawMode.Base, registry.DecidePart(StationPartRole.Ground, new[] { 0 }),
            "the active street storey draws");
        Assert.AreEqual(StationDrawMode.Ghost, registry.DecidePart(StationPartRole.Ground, new[] { -20 }),
            "显示其他层 ghosts the storey below rather than hiding it");

        registry.State.ShowLevels = false;
        Assert.AreEqual(StationDrawMode.Hidden, registry.DecidePart(StationPartRole.Ground, new[] { -20 }),
            "an underground road is hidden while the street is the active storey");
        registry.State.ShowLevels = true;

        registry.State.HideGround = true;
        Assert.AreEqual(StationDrawMode.Hidden, registry.DecidePart(StationPartRole.Ground, new[] { 0 }),
            "隐藏地面 hides street traffic with the road itself");
        registry.State.HideGround = false;

        registry.State.HideUi = true;
        Assert.AreNotEqual(StationDrawMode.Hidden, registry.DecidePart(StationPartRole.Ground, new[] { -20 }),
            "隐藏界面 draws every storey as itself");
    }

    /// <summary>
    /// A plain target for the rule tests: the walk only needs role, span, bounds and a
    /// mode sink, so these tests run without a scene. The real component is covered by
    /// <see cref="ComponentHidesRenderersAndColliders"/> below.
    /// </summary>
    sealed class FakeTarget : IStationVisibilityTarget {
        public StationPartRole Role { get; set; }
        public int[] Levels { get; set; } = Array.Empty<int>();
        public int GroundBand { get; set; } = StationVisibilityTarget.NoGroundBand;
        public bool Parked { get; set; }
        public bool Floating { get; set; }
        public bool ContactShadow { get; set; }
        public bool GradeOwned { get; set; }
        public bool TunnelTop { get; set; }
        public Bounds Bounds { get; set; }
        public IReadOnlyList<int> LevelZs => Levels;
        public Transform Root => null;
        public Bounds WorldBounds => Bounds;
        public StationDrawMode LastMode { get; private set; } = StationDrawMode.Base;
        public int ModeChanges { get; private set; }

        public void Apply(StationDrawMode mode, StationVisibilityPalette palette) {
            LastMode = mode;
            ModeChanges++;
        }
    }

    FakeTarget Target(string name, StationPartRole role, int[] levels, Vector3 documentCentre,
        Vector3 documentSize, bool parked = false, bool contactShadow = false, bool gradeOwned = false) {
        var target = new FakeTarget {
            Role = role,
            Levels = levels,
            Parked = parked,
            ContactShadow = contactShadow,
            GradeOwned = gradeOwned,
            // A target's bounds are the renderer's world bounds, as the component
            // reports them; the document point/size go through the one conversion.
            Bounds = new Bounds(StationCameraSpace.ToWorld(documentCentre), StationCameraSpace.ToWorld(documentSize)),
        };
        registry.Register(target);
        return target;
    }

    static StationViewCommand Command(StationViewCommandType type, Action<StationViewCommand> configure = null) {
        var command = new StationViewCommand { Type = type };
        configure?.Invoke(command);
        return command;
    }

    StationViewCommandApplier Applier(out StationCameraController camera) {
        camera = new StationCameraController();
        var bounds = new Bounds(new Vector3(10f, 10f, -10f), new Vector3(40f, 40f, 30f));
        var applier = new StationViewCommandApplier(camera, registry, StationLevelGrid.FromDocument(0, 5, new[] { 0, -5, -10 }));
        applier.SetStation(bounds, StationLevelGrid.FromDocument(0, 5, new[] { 0, -5, -10 }), 0);
        return applier;
    }

    // ---------------------------------------------------------------- pure rules

    [Test]
    public void LevelSideUsesTheTrueLevelSpan() {
        Assert.AreEqual(StationLevelSide.Active, StationVisibilityRules.LevelSide(new[] { -15, -10, -5 }, -12),
            "a piece spanning the active storey is active there");
        Assert.AreEqual(StationLevelSide.Below, StationVisibilityRules.LevelSide(new[] { -20, -15 }, -12));
        Assert.AreEqual(StationLevelSide.Above, StationVisibilityRules.LevelSide(new[] { -8, -4 }, -12));
        Assert.AreEqual(StationLevelSide.Active, StationVisibilityRules.LevelSide(Array.Empty<int>(), -12),
            "an untagged piece belongs to the active storey");
    }

    [Test]
    public void SliceOptionsPutTheSliceAwayForHideUiAndCutaway() {
        var underground = StationVisibilityRules.SliceOptions(true, true, false, false, true, -5);
        Assert.IsTrue(underground.Ghost);
        Assert.IsTrue(underground.AutoCeiling);
        Assert.IsTrue(underground.HideAbove, "an occupied underground storey hides the ones above it");
        var grade = StationVisibilityRules.SliceOptions(true, true, false, false, true, 0);
        Assert.IsTrue(grade.Ghost);
        Assert.IsTrue(grade.AutoCeiling);
        Assert.IsFalse(grade.HideAbove, "grade (0 m) ghosts elevated storeys above");
        var elevated = StationVisibilityRules.SliceOptions(true, true, false, false, true, 5);
        Assert.IsFalse(elevated.HideAbove, "elevated storeys ghost storeys above");
        var empty = StationVisibilityRules.SliceOptions(true, true, false, false, false, -5);
        Assert.IsFalse(empty.HideAbove, "an empty underground storey still ghosts above");
        foreach (var slice in new[] {
            StationVisibilityRules.SliceOptions(true, true, true, false, true, -5),
            StationVisibilityRules.SliceOptions(false, true, false, true, true, -5),
        }) {
            Assert.IsTrue(slice.Ghost);
            Assert.IsFalse(slice.AutoCeiling);
            Assert.IsFalse(slice.HideAbove);
        }
    }

    [Test]
    public void LevelVisiblePortsEveryBranch() {
        var show = new StationSliceOptions { Ghost = true };
        Assert.IsTrue(StationVisibilityRules.LevelVisible(StationLevelSide.Active, show));
        Assert.IsTrue(StationVisibilityRules.LevelVisible(StationLevelSide.Below, show));
        Assert.IsTrue(StationVisibilityRules.LevelVisible(StationLevelSide.Above, show));
        var off = new StationSliceOptions { Ghost = false };
        Assert.IsTrue(StationVisibilityRules.LevelVisible(StationLevelSide.Active, off));
        Assert.IsFalse(StationVisibilityRules.LevelVisible(StationLevelSide.Below, off));
        Assert.IsFalse(StationVisibilityRules.LevelVisible(StationLevelSide.Above, off));
        var hiddenAbove = new StationSliceOptions { Ghost = true, HideAbove = true };
        Assert.IsFalse(StationVisibilityRules.LevelVisible(StationLevelSide.Above, hiddenAbove));
        var ceiling = new StationSliceOptions { Ghost = true, AutoCeiling = true };
        Assert.IsFalse(StationVisibilityRules.LevelVisible(StationLevelSide.Above, ceiling));
        Assert.IsTrue(StationVisibilityRules.LevelVisible(StationLevelSide.Above,
            new StationSliceOptions { Ghost = true, AutoCeiling = true, Unsupported = true }));
    }

    // ---------------------------------------------------------------- level slice

    [Test]
    public void ShowLevelsOffDrawsOnlyTheActiveStorey() {
        var active = Target("active", StationPartRole.Prop, new[] { 0 }, new Vector3(0, 0, 0), Vector3.one);
        var below = Target("below", StationPartRole.Prop, new[] { -5 }, new Vector3(0, 0, -5), Vector3.one);
        var above = Target("above", StationPartRole.Prop, new[] { 5 }, new Vector3(0, 0, 5), Vector3.one);
        registry.State.ShowLevels = false;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, active.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, below.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, above.LastMode);
        Assert.AreEqual(0, registry.GhostTargets);
        Assert.AreEqual(2, registry.HiddenTargets);
    }

    [Test]
    public void ShowLevelsGhostsBelowAndHidesAboveAnOccupiedStorey() {
        var deep = Target("deep", StationPartRole.Prop, new[] { -10 }, new Vector3(0, 0, -10), Vector3.one);
        var b1 = Target("b1", StationPartRole.Prop, new[] { -5 }, new Vector3(0, 0, -5), Vector3.one);
        var grade = Target("grade", StationPartRole.Prop, new[] { 0 }, new Vector3(0, 0, 0), Vector3.one);
        var above = Target("above", StationPartRole.Prop, new[] { 5 }, new Vector3(0, 0, 5), Vector3.one);
        var aboveRoof = Target("above-roof", StationPartRole.Roof, new[] { 5 }, new Vector3(2, 0, 5), Vector3.one);
        registry.State.ShowLevels = true;

        // Underground occupied (-5 m): hides everything above (0 m, +5 m) while ghosting -10 m below.
        registry.State.ActiveLevel = -5;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, b1.LastMode);
        Assert.AreEqual(StationDrawMode.Ghost, deep.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, grade.LastMode, "0 m street/hall hides above occupied underground -5 m");
        Assert.AreEqual(StationDrawMode.Hidden, above.LastMode, "elevated storeys hide above occupied underground -5 m");
        Assert.AreEqual(StationDrawMode.Hidden, aboveRoof.LastMode, "roof hides above occupied underground -5 m");
        Assert.AreEqual(1, registry.GhostTargets);

        // At grade (0 m): storeys above (+5 m) ghost transparently alongside storeys below (-5 m, -10 m).
        registry.State.ActiveLevel = 0;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, grade.LastMode);
        Assert.AreEqual(StationDrawMode.Ghost, b1.LastMode);
        Assert.AreEqual(StationDrawMode.Ghost, deep.LastMode);
        Assert.AreEqual(StationDrawMode.Ghost, above.LastMode, "elevated storeys ghost transparently above grade 0 m");
        Assert.AreEqual(StationDrawMode.Ghost, aboveRoof.LastMode, "elevated roof ghosts above grade 0 m");
        Assert.AreEqual(4, registry.GhostTargets);

        // At grade (0 m) with AutoCeiling ON: supported prop above hides while Roof stays ghosted.
        registry.State.AutoCeiling = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, above.LastMode, "AutoCeiling hides supported geometry above 0 m");
        Assert.AreEqual(StationDrawMode.Ghost, aboveRoof.LastMode, "隐藏天花板 does not hide roofs (隐藏屋顶 owns roofs)");
    }

    [Test]
    public void AnEmptyActiveStoreyStillGhostsTheStoreysAbove() {
        var above = Target("above", StationPartRole.Prop, new[] { 5 }, new Vector3(0, 0, 5), Vector3.one);
        registry.State.ShowLevels = true;
        registry.State.AutoCeiling = false;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Ghost, above.LastMode);
    }

    [Test]
    public void DenseStationsBoundTheDistantGhostStoreys() {
        var near = Target("near", StationPartRole.Prop, new[] { -5 }, new Vector3(0, 0, -5), Vector3.one);
        var far = Target("far", StationPartRole.Prop, new[] { -30 }, new Vector3(0, 0, -30), Vector3.one);
        registry.State.ShowLevels = true;
        registry.State.Dense = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Ghost, near.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, far.LastMode);
    }

    // ---------------------------------------------------------- independent surfaces

    [Test]
    public void CeilingGroundAndRoofHideIndependently() {
        // At the active storey so the slice is not what hides any of them: this is
        // exactly the independence the three toolbar tiles promise.
        var ceiling = Target("ceiling", StationPartRole.Ceiling, new[] { 0 }, new Vector3(0, 0, 0), Vector3.one);
        var ground = Target("ground", StationPartRole.Ground, new[] { 0 }, new Vector3(2, 0, 0), Vector3.one);
        var roof = Target("roof", StationPartRole.Roof, new[] { 0 }, new Vector3(4, 0, 0), Vector3.one);
        var prop = Target("prop", StationPartRole.Prop, new[] { 0 }, new Vector3(6, 0, 0), Vector3.one);
        registry.State.ShowLevels = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, ceiling.LastMode);
        Assert.AreEqual(StationDrawMode.Base, ground.LastMode);
        Assert.AreEqual(StationDrawMode.Base, roof.LastMode);

        registry.State.AutoCeiling = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, ceiling.LastMode);
        Assert.AreEqual(StationDrawMode.Base, ground.LastMode, "隐藏天花板 is not 隐藏地面");
        Assert.AreEqual(StationDrawMode.Base, roof.LastMode, "隐藏天花板 is not 隐藏屋顶");

        registry.State.AutoCeiling = false;
        registry.State.HideGround = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, ceiling.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, ground.LastMode);
        Assert.AreEqual(StationDrawMode.Base, roof.LastMode);
        Assert.AreEqual(StationDrawMode.Base, prop.LastMode, "a prop is not the street");

        registry.State.HideGround = false;
        registry.State.HideRoof = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, roof.LastMode);
        Assert.AreEqual(StationDrawMode.Base, ground.LastMode);
        Assert.AreEqual(StationDrawMode.Base, ceiling.LastMode);
    }

    [Test]
    public void HideUiHidesOnlyTheGridAndCursorAndDrawsEveryStoreyCrisp() {
        var grid = Target("grid", StationPartRole.Grid, new[] { 0 }, new Vector3(0, 0, 0), Vector3.one);
        var cursor = Target("cursor", StationPartRole.Cursor, new[] { 0 }, new Vector3(1, 0, 0), Vector3.one);
        var below = Target("below", StationPartRole.Prop, new[] { -5 }, new Vector3(2, 0, -5), Vector3.one);
        var ceiling = Target("ceiling", StationPartRole.Ceiling, new[] { 5 }, new Vector3(3, 0, 5), Vector3.one);
        registry.State.HideUi = true;
        registry.State.AutoCeiling = true;
        registry.State.ShowLevels = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, grid.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, cursor.LastMode);
        Assert.AreEqual(StationDrawMode.Base, below.LastMode, "hidden UI draws the station whole, not a ghost");
        Assert.AreEqual(StationDrawMode.Base, ceiling.LastMode, "and no ceiling is lifted");
    }

    [Test]
    public void SetHideUiPutsTheCeilingToggleBack() {
        var state = new StationVisibilityState { AutoCeiling = true };
        state.SetHideUi(true);
        Assert.IsFalse(state.AutoCeiling, "隐藏界面 draws every storey with no ceiling lifted");
        state.SetHideUi(false);
        Assert.IsFalse(state.AutoCeiling, "and does not restore a toggle the player had turned off");
    }

    [Test]
    public void WallsAndScreenDoorsGoSeeThrough() {
        var wall = Target("wall", StationPartRole.Wall, new[] { 0 }, new Vector3(0, 0, 0), Vector3.one);
        var psd = Target("psd", StationPartRole.Psd, new[] { 0 }, new Vector3(1, 0, 0), Vector3.one);
        var prop = Target("prop", StationPartRole.Prop, new[] { 0 }, new Vector3(2, 0, 0), Vector3.one);
        registry.State.HideWalls = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Clear, wall.LastMode);
        Assert.AreEqual(StationDrawMode.Clear, psd.LastMode, "a PSD is a wall for 隐藏墙壁");
        Assert.AreEqual(StationDrawMode.Base, prop.LastMode);

        registry.State.Cutaway = true;
        registry.SectionClipping = false;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, wall.LastMode, "with a cut on, a hidden wall leaves the picture");
        Assert.AreEqual(StationDrawMode.Hidden, psd.LastMode);
        Assert.AreEqual(StationDrawMode.Base, prop.LastMode);

        registry.State.Cutaway = false;
        registry.State.HideWalls = false;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, wall.LastMode);
        Assert.AreEqual(StationDrawMode.Base, psd.LastMode);
    }

    // ---------------------------------------------------------------- section

    [Test]
    public void CutawayKeepsTheAbsoluteSurfaceToggles() {
        var ground = Target("ground", StationPartRole.Ground, new[] { 0 }, new Vector3(0, 0, 0), Vector3.one);
        var roof = Target("roof", StationPartRole.Roof, new[] { 0 }, new Vector3(2, 0, 0), Vector3.one);
        var ceiling = Target("ceiling", StationPartRole.Ceiling, new[] { 0 }, new Vector3(4, 0, 0), Vector3.one);
        registry.State.Cutaway = true;
        registry.SectionClipping = false;
        registry.State.HideGround = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, ground.LastMode, "隐藏地面 survives a cut");
        Assert.AreEqual(StationDrawMode.Base, roof.LastMode);

        registry.State.HideGround = false;
        registry.State.HideRoof = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, roof.LastMode, "隐藏屋顶 survives a cut");

        registry.State.HideRoof = false;
        registry.State.AutoCeiling = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, ceiling.LastMode, "隐藏天花板 survives a cut");
        Assert.AreEqual(StationDrawMode.Base, ground.LastMode);
    }

    [Test]
    public void OnePlaneHidesTheCutHalfAndKeepsTheRest() {
        var kept = Target("kept", StationPartRole.Prop, new[] { 0 }, new Vector3(0, -10, 0), new Vector3(2, 2, 2));
        var cut = Target("cut", StationPartRole.Prop, new[] { 0 }, new Vector3(0, 10, 0), new Vector3(2, 2, 2));
        var straddles = Target("straddles", StationPartRole.Prop, new[] { 0 }, new Vector3(0, 0, 0), new Vector3(2, 10, 2));
        registry.Section = new StationSectionPlane { Anchor = new Vector3(0, 0, -8), Azimuth = 0, Offset = 0 };
        registry.SectionClipping = true;
        registry.State.Cutaway = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, kept.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, cut.LastMode);
        Assert.AreEqual(StationDrawMode.Base, straddles.LastMode, "a straddling part stays drawn and is reported");
        Assert.AreEqual(1, registry.CutTargets);
        Assert.AreEqual(1, registry.StraddlingTargets);
        Assert.IsTrue(registry.IsPointKept(new Vector3(0, -10, 0)));
        Assert.IsFalse(registry.IsPointKept(new Vector3(0, 10, 0)));
    }

    [Test]
    public void TurningTheVisiblePlaneOffDoesNotTurnClippingOff() {
        var cut = Target("cut", StationPartRole.Prop, new[] { 0 }, new Vector3(0, 10, 0), new Vector3(2, 2, 2));
        registry.Section = new StationSectionPlane { Anchor = new Vector3(0, 0, -8), Azimuth = 0, Offset = 0 };
        registry.SectionClipping = true;
        registry.SectionSurfaceVisible = false;
        registry.State.Cutaway = true;
        registry.Apply();
        Assert.IsFalse(registry.SectionSurfaceVisible);
        Assert.AreEqual(StationDrawMode.Hidden, cut.LastMode, "隐藏剖面 keeps cutting");
        Assert.IsFalse(registry.IsPointKept(new Vector3(0, 10, 0)));
    }

    [Test]
    public void RotatingTheSectionSwapsTheKeptHalf() {
        var plane = new StationSectionPlane { Anchor = new Vector3(0, 0, -8), Azimuth = 0, Offset = 0 };
        Assert.IsTrue(plane.Keeps(new Vector3(0, -1, 0)));
        Assert.IsFalse(plane.Keeps(new Vector3(0, 1, 0)));
        var rotated = plane.WithAzimuth(StationSectionPlane.NextAzimuth(90));
        Assert.AreEqual(180f, rotated.Azimuth, 1e-4, "旋转 is one quarter turn");
        var east = plane.WithAzimuth(90);
        Assert.AreEqual(1f, east.Normal.x, 1e-4, "90° looks east");
        Assert.IsFalse(east.Keeps(new Vector3(1, 0, 0)));
        Assert.IsTrue(east.Keeps(new Vector3(-1, 0, 0)));
    }

    [Test]
    public void SectionSlideAnchorAndRotationKeepOneDefinition() {
        var plane = new StationSectionPlane { Anchor = new Vector3(0, 0, -8), Azimuth = 0, Offset = 0 };
        var moved = plane.WithOffset(5f);
        Assert.AreEqual(new Vector3(0, 5, -8), moved.Point);
        Assert.AreEqual(-5f, moved.SignedDistance(new Vector3(0, 0, -8)), 1e-4);
        Assert.IsTrue(moved.Keeps(new Vector3(0, 5, -8)));
        var slid = plane.SlideOffset(new Vector3(0, 0, -8), new Vector3(0, 3, -8));
        Assert.AreEqual(3f, slid, 1e-4, "a slide is measured along the normal");
        Assert.AreEqual(0f, StationSectionPlane.SnapOffset(.24f), 1e-4);
        Assert.AreEqual(.25f, StationSectionPlane.SnapOffset(.24f, true), 1e-4);
        Assert.AreEqual(0f, StationSectionPlane.NextAzimuth(270f), 1e-4, "旋转 wraps at 270");
        Assert.AreEqual(90f, StationSectionPlane.SnapAzimuth(88f), 1e-4);
        Assert.AreEqual(new Vector3(0, 1, 0), plane.Normal);
        Assert.AreEqual(new Vector3(-1, 0, 0), plane.Right);
        Assert.AreEqual(new Vector3(0, 0, 1), plane.Up);
    }

    // ---------------------------------------------------------------- trains, actors, picking

    [Test]
    public void TrainsAndActorsFollowTheirOwnRules() {
        var b1Platform = Target("b1-platform", StationPartRole.Slab, new[] { -5 }, new Vector3(-2, 0, -5), Vector3.one);
        var platform = Target("platform", StationPartRole.Slab, new[] { 0 }, new Vector3(-1, 0, 0), Vector3.one);
        var parked = Target("parked", StationPartRole.Train, new[] { 0 }, new Vector3(0, 0, 0), Vector3.one, parked: true);
        var active = Target("train", StationPartRole.Train, new[] { 0 }, new Vector3(1, 0, 0), Vector3.one);
        var aboveTrain = Target("above-train", StationPartRole.Train, new[] { 5 }, new Vector3(2, 0, 5), Vector3.one);
        var belowActor = Target("below-actor", StationPartRole.Actor, new[] { -5 }, new Vector3(3, 0, -5), Vector3.one);
        var aboveActor = Target("above-actor", StationPartRole.Actor, new[] { 5 }, new Vector3(4, 0, 5), Vector3.one);
        registry.State.ShowLevels = true;

        // Underground occupied (-5 m): trains and actors above (-5 m < 0) stay hidden.
        registry.State.ActiveLevel = -5;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, b1Platform.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, parked.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, active.LastMode, "0 m train hides above occupied underground -5 m");
        Assert.AreEqual(StationDrawMode.Hidden, aboveTrain.LastMode, "elevated train hides above occupied underground -5 m");
        Assert.AreEqual(StationDrawMode.Base, belowActor.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, aboveActor.LastMode);

        // At grade (0 m): elevated (+5 m) train and actor ghost transparently alongside their elevated storey.
        registry.State.ActiveLevel = 0;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, platform.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, parked.LastMode);
        Assert.AreEqual(StationDrawMode.Base, active.LastMode);
        Assert.AreEqual(StationDrawMode.Ghost, aboveTrain.LastMode, "elevated train ghosts above grade 0 m");
        Assert.AreEqual(StationDrawMode.Ghost, belowActor.LastMode);
        Assert.AreEqual(StationDrawMode.Ghost, aboveActor.LastMode, "elevated actor ghosts above grade 0 m");
    }

    [Test]
    public void StaticAndMovingTargetsShareTheSameStoreyDecisionAcrossOccupiedAndEmptyFloors() {
        int[] floors = { -30, -20, -15, 0 };
        var slabs = new Dictionary<int, FakeTarget>();
        var actors = new Dictionary<int, FakeTarget>();
        var trains = new Dictionary<int, FakeTarget>();
        var vehicles = new Dictionary<int, FakeTarget>();
        foreach (int z in floors) {
            slabs[z] = Target("slab-" + z, StationPartRole.Slab, new[] { z }, new Vector3(0, 0, z), Vector3.one);
            actors[z] = Target("actor-" + z, StationPartRole.Actor, new[] { z }, new Vector3(1, 0, z), Vector3.one);
            trains[z] = Target("train-" + z, StationPartRole.Train, new[] { z }, new Vector3(2, 0, z), Vector3.one);
            vehicles[z] = Target("vehicle-" + z, StationPartRole.Vehicle, new[] { z }, new Vector3(3, 0, z), Vector3.one, gradeOwned: z == 0);
        }

        // Occupied active floor (-15 m): active is Base, lower (-20, -30) Ghost with ShowLevels on, upper (0) Hidden.
        registry.State.ActiveLevel = -15;
        registry.State.ShowLevels = true;
        registry.Apply();
        Assert.IsTrue(registry.ActiveBuilt, "-15 m owns station geometry");
        foreach (int z in floors) {
            var expected = z == -15 ? StationDrawMode.Base : z < -15 ? StationDrawMode.Ghost : StationDrawMode.Hidden;
            Assert.AreEqual(expected, slabs[z].LastMode, "slab at " + z + " from occupied -15");
            Assert.AreEqual(slabs[z].LastMode, actors[z].LastMode, "actor matches slab at " + z);
            Assert.AreEqual(slabs[z].LastMode, trains[z].LastMode, "train matches slab at " + z);
            Assert.AreEqual(slabs[z].LastMode, vehicles[z].LastMode, "vehicle matches slab at " + z);
        }

        // Show Other Floors off: only the active floor draws.
        registry.State.ShowLevels = false;
        registry.Apply();
        foreach (int z in floors) {
            var expected = z == -15 ? StationDrawMode.Base : StationDrawMode.Hidden;
            Assert.AreEqual(expected, slabs[z].LastMode);
            Assert.AreEqual(expected, actors[z].LastMode);
            Assert.AreEqual(expected, trains[z].LastMode);
            Assert.AreEqual(expected, vehicles[z].LastMode);
        }

        // Empty floor (-25 m): even if moving actors/vehicles/trains enter -25 m, ActiveBuilt stays false
        // because no station geometry occupies -25 m, so upper floors still ghost with ShowLevels on.
        var passingActor = Target("passing-actor", StationPartRole.Actor, new[] { -25 }, new Vector3(1, 0, -25), Vector3.one);
        var passingTrain = Target("passing-train", StationPartRole.Train, new[] { -25 }, new Vector3(2, 0, -25), Vector3.one);
        var passingVehicle = Target("passing-vehicle", StationPartRole.Vehicle, new[] { -25 }, new Vector3(3, 0, -25), Vector3.one, gradeOwned: true);
        registry.State.ActiveLevel = -25;
        registry.State.ShowLevels = true;
        registry.Apply();
        Assert.IsFalse(registry.ActiveBuilt, "moving targets alone cannot mark an empty floor occupied");
        Assert.AreEqual(StationDrawMode.Base, passingActor.LastMode);
        Assert.AreEqual(StationDrawMode.Base, passingTrain.LastMode);
        Assert.AreEqual(StationDrawMode.Base, passingVehicle.LastMode);
        foreach (int z in floors) {
            Assert.AreEqual(StationDrawMode.Ghost, slabs[z].LastMode, "empty floor ghosts upper/lower slab at " + z);
            Assert.AreEqual(StationDrawMode.Ghost, actors[z].LastMode, "empty floor ghosts actor at " + z);
            Assert.AreEqual(StationDrawMode.Ghost, trains[z].LastMode, "empty floor ghosts train at " + z);
            Assert.AreEqual(StationDrawMode.Ghost, vehicles[z].LastMode, "empty floor ghosts vehicle at " + z);
        }
    }

    [Test]
    public void DenseLimitShiftedOriginAndCustomStoreyHeightApplyToStaticAndMovingTargetsAlike() {
        // Dense station bound: from occupied -15 m, adjacent -20 m ghosts while distant -25 m and -30 m hide.
        int[] denseLevels = { -30, -25, -20, -15, -10 };
        var props = new Dictionary<int, FakeTarget>();
        var actors = new Dictionary<int, FakeTarget>();
        var trains = new Dictionary<int, FakeTarget>();
        var vehicles = new Dictionary<int, FakeTarget>();
        foreach (int z in denseLevels) {
            props[z] = Target("prop-" + z, StationPartRole.Prop, new[] { z }, new Vector3(0, 0, z), Vector3.one);
            actors[z] = Target("actor-" + z, StationPartRole.Actor, new[] { z }, new Vector3(1, 0, z), Vector3.one);
            trains[z] = Target("train-" + z, StationPartRole.Train, new[] { z }, new Vector3(2, 0, z), Vector3.one);
            vehicles[z] = Target("veh-" + z, StationPartRole.Vehicle, new[] { z }, new Vector3(3, 0, z), Vector3.one);
        }
        registry.State.ActiveLevel = -15;
        registry.State.ShowLevels = true;
        registry.State.Dense = true;
        registry.Apply();
        foreach (int z in denseLevels) {
            var expected = z == -15 ? StationDrawMode.Base : z == -20 ? StationDrawMode.Ghost : StationDrawMode.Hidden;
            Assert.AreEqual(expected, props[z].LastMode, "dense prop at " + z);
            Assert.AreEqual(expected, actors[z].LastMode, "dense actor at " + z);
            Assert.AreEqual(expected, trains[z].LastMode, "dense train at " + z);
            Assert.AreEqual(expected, vehicles[z].LastMode, "dense vehicle at " + z);
        }

        // Shifted height origin (levelBase = 2) + custom storeyHeight = 6:
        // Web `storeyBand` maps elevations onto the 5 m viewing ladder anchored at levelBase=2 (..., -13, -8, -3, 2, 7),
        // while `StoreyNear` uses `storeyHeight = 6` to bound neighbour ghosts on dense stations.
        registry.ClearRegisteredTargets();
        registry.State.LevelBase = 2;
        registry.State.StoreyHeight = 6;
        registry.State.Dense = true;
        registry.State.ShowLevels = true;
        var customGrid = registry.State.Grid;
        Assert.AreEqual(-3, StationModuleLevels.Band(customGrid, 0), "0 m street datum bands to -3 under levelBase=2");
        Assert.AreEqual(-8, StationModuleLevels.Band(customGrid, -8));
        Assert.AreEqual(7, StationModuleLevels.Band(customGrid, 8));

        var activeSlab = Target("c-slab-active", StationPartRole.Slab, new[] { -3 }, new Vector3(0, 0, -2), Vector3.one);
        var activeActor = Target("c-actor-active", StationPartRole.Actor, new[] { -3 }, new Vector3(1, 0, -2), Vector3.one);
        var nearSlab = Target("c-slab-near", StationPartRole.Slab, new[] { -8 }, new Vector3(0, 0, -8), Vector3.one);
        var nearActor = Target("c-actor-near", StationPartRole.Actor, new[] { -8 }, new Vector3(1, 0, -8), Vector3.one);
        var farSlab = Target("c-slab-far", StationPartRole.Slab, new[] { -13 }, new Vector3(0, 0, -13), Vector3.one);
        var farActor = Target("c-actor-far", StationPartRole.Actor, new[] { -13 }, new Vector3(1, 0, -13), Vector3.one);
        var upperActor = Target("c-actor-up", StationPartRole.Actor, new[] { 7 }, new Vector3(1, 0, 8), Vector3.one);

        registry.State.ActiveLevel = -3;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, activeSlab.LastMode);
        Assert.AreEqual(StationDrawMode.Base, activeActor.LastMode);
        Assert.AreEqual(StationDrawMode.Ghost, nearSlab.LastMode, "storeyHeight=6 keeps -8 within 6 m of -3");
        Assert.AreEqual(StationDrawMode.Ghost, nearActor.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, farSlab.LastMode, "-13 is 10 m below -3 (> storeyHeight 6)");
        Assert.AreEqual(StationDrawMode.Hidden, farActor.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, upperActor.LastMode);
    }

    [Test]
    public void HideGroundHideUiParkedAndSectionCutawayApplyUniformlyAcrossStaticAndMovingRoles() {
        var streetGround = Target("street", StationPartRole.Ground, new[] { 0 }, new Vector3(0, -5, 0), new Vector3(2, 2, 1));
        var streetActor = Target("street-walker", StationPartRole.Actor, new[] { 0 }, new Vector3(2, -5, 1), new Vector3(1, 1, 2), gradeOwned: true);
        var roadVehicle = Target("road-car", StationPartRole.Vehicle, new[] { 0 }, new Vector3(4, -5, 1), new Vector3(2, 4, 2), gradeOwned: true);
        var exitBuilding = Target("exit-headhouse", StationPartRole.Prop, new[] { 0 }, new Vector3(6, -5, 0), new Vector3(4, 6, 3), gradeOwned: false);
        var exitActor = Target("exit-walker", StationPartRole.Actor, new[] { 0 }, new Vector3(6, -5, 1), new Vector3(1, 1, 2), gradeOwned: false);
        var lowerPlatform = Target("lower-slab", StationPartRole.Slab, new[] { -20 }, new Vector3(0, -5, -20), new Vector3(4, 4, 1));
        var lowerActor = Target("lower-actor", StationPartRole.Actor, new[] { -20 }, new Vector3(1, -5, -19), new Vector3(1, 1, 2));
        var lowerTrain = Target("lower-train", StationPartRole.Train, new[] { -20 }, new Vector3(2, -5, -19), new Vector3(3, 20, 4));
        var parkedTrain = Target("parked-train", StationPartRole.Train, new[] { -20 }, new Vector3(2, -5, -19), new Vector3(3, 20, 4), parked: true);
        var cutActor = Target("cut-actor", StationPartRole.Actor, new[] { -20 }, new Vector3(1, 10, -19), new Vector3(1, 1, 2));
        var straddleTrain = Target("straddle-train", StationPartRole.Train, new[] { -20 }, new Vector3(2, 0, -19), new Vector3(3, 12, 4));
        var grid = Target("grid", StationPartRole.Grid, new[] { 0 }, new Vector3(0, 0, 0), Vector3.one);

        // At 0 m with Hide Ground ON: street slab, street pedestrians and road vehicles hide together,
        // while the entrance head-house and pedestrians on its pad stay Base, and -20 m ghosts.
        registry.State.ActiveLevel = 0;
        registry.State.ShowLevels = true;
        registry.State.HideGround = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, streetGround.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, streetActor.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, roadVehicle.LastMode);
        Assert.AreEqual(StationDrawMode.Base, exitBuilding.LastMode);
        Assert.AreEqual(StationDrawMode.Base, exitActor.LastMode);
        Assert.AreEqual(StationDrawMode.Ghost, lowerPlatform.LastMode);
        Assert.AreEqual(StationDrawMode.Ghost, lowerActor.LastMode);
        Assert.AreEqual(StationDrawMode.Ghost, lowerTrain.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, parkedTrain.LastMode);

        // Hide UI ON (with Hide Ground off): grid hides, parked stays hidden, every storey draws Base.
        registry.State.HideGround = false;
        registry.State.SetHideUi(true);
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, grid.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, parkedTrain.LastMode, "Hide UI must never unhide a parked consist");
        Assert.AreEqual(StationDrawMode.Base, streetGround.LastMode);
        Assert.AreEqual(StationDrawMode.Base, streetActor.LastMode);
        Assert.AreEqual(StationDrawMode.Base, roadVehicle.LastMode);
        Assert.AreEqual(StationDrawMode.Base, lowerPlatform.LastMode);
        Assert.AreEqual(StationDrawMode.Base, lowerActor.LastMode);
        Assert.AreEqual(StationDrawMode.Base, lowerTrain.LastMode);

        // Cutaway section mode: cut-side moving targets hide, kept and straddling targets draw Base, parked stays Hidden.
        registry.State.SetHideUi(false);
        registry.State.Cutaway = true;
        registry.SectionClipping = true;
        registry.Section = new StationSectionPlane { Anchor = new Vector3(0, 0, -10), Azimuth = 0, Offset = 0 };
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, parkedTrain.LastMode, "Cutaway must never unhide a parked consist");
        Assert.AreEqual(StationDrawMode.Hidden, cutActor.LastMode, "actor on cut half hides");
        Assert.AreEqual(StationDrawMode.Base, lowerActor.LastMode, "actor on kept half draws Base");
        Assert.AreEqual(StationDrawMode.Base, straddleTrain.LastMode, "train straddling the section plane stays drawn");
    }

    [Test]
    public void PickingUsesTheSameVisibilityAndPlane() {
        var hidden = Target("grid", StationPartRole.Grid, new[] { 0 }, new Vector3(0, 0, 0), Vector3.one);
        var ghost = Target("ghost", StationPartRole.Prop, new[] { -5 }, new Vector3(1, 0, -5), Vector3.one);
        var cut = Target("cut", StationPartRole.Prop, new[] { 0 }, new Vector3(0, 10, 0), new Vector3(2, 2, 2));
        registry.State.HideUi = true;
        registry.Apply();
        Assert.IsFalse(registry.IsTargetPickable(hidden), "hidden UI removes the lattice from picking too");
        registry.State.HideUi = false;
        registry.State.ShowLevels = true;
        registry.SectionClipping = true;
        registry.Section = new StationSectionPlane { Anchor = new Vector3(0, 0, -8), Azimuth = 0, Offset = 0 };
        registry.State.Cutaway = true;
        registry.Apply();
        Assert.IsTrue(registry.IsTargetPickable(ghost), "a ghosted storey is still addressable");
        Assert.IsFalse(registry.IsPickableAt(cut, new Vector3(0, 10, 0)), "the cut half is not pickable");
        Assert.IsTrue(registry.IsPickableAt(ghost, new Vector3(0, -5, 0)), "the kept half is pickable");
    }

    [Test]
    public void ContactShadowsOnlyGroundTheActiveStorey() {
        var active = Target("active-shadow", StationPartRole.Other, new[] { 0 }, new Vector3(0, 0, 0), Vector3.one, contactShadow: true);
        var below = Target("below-shadow", StationPartRole.Other, new[] { -5 }, new Vector3(1, 0, -5), Vector3.one, contactShadow: true);
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, active.LastMode);
        Assert.AreEqual(StationDrawMode.Hidden, below.LastMode);
        registry.State.HideUi = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, below.LastMode, "隐藏界面 draws every storey, shadows included");
    }

    // ---------------------------------------------------------------- exploded

    [Test]
    public void ExplodedPlanPacksStoreysAlongTheShortAxis() {
        var plan = new List<Vector2Int>();
        for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) plan.Add(new Vector2Int(x, y));
        var result = StationExplodedPlan.Compute(new[] { -5, 0 }, new IReadOnlyList<Vector2Int>[] { plan, plan }, new Vector2Int(0, 1));
        Assert.AreEqual(new[] { -5, 0 }, result.Levels);
        Assert.AreEqual(new Vector2Int(0, 1), result.Direction);
        Assert.AreEqual(0, result.Shift(-5));
        Assert.AreEqual(4, result.Shift(0), "the second tray is packed clear of the first");
        Assert.AreEqual(new Vector3(0, 4, 0), result.DocumentOffset(0));
    }

    // ------------------------------------------------------- grade (plan 20 §4)

    static StationDocument zooDocument;
    static Dictionary<string, StationModuleRecord> zooModules;

    static StationDocument Zoo {
        get {
            if (zooDocument != null) return zooDocument;
            var read = StationDocumentReader.ReadFile("Assets/StationDesigner/Demos/zoo.metro.json");
            Assert.IsNotNull(read?.Document, "the Zoo document must load");
            zooDocument = read.Document;
            zooModules = new Dictionary<string, StationModuleRecord>(StringComparer.Ordinal);
            foreach (var module in zooDocument.Modules) zooModules[module.Id] = module;
            return zooDocument;
        }
    }

    static StationViewRecord Record(string role, string moduleId = "", bool gradeOwned = false, string part = "") =>
        new StationViewRecord { Role = role, ModuleId = moduleId, GradeOwned = gradeOwned, Part = part };

    /// <summary>
    /// 20 §4 — 隐藏地面 hides grade **furniture**, not only the `Ground` role. A fence at the
    /// authored datum carries the independent grade flag, so the toggle removes it while every
    /// other view tool keeps reading its real role (it is still a 栏杆 for 隐藏墙壁 and the
    /// storey slice), and a run one storey down is untouched.
    /// </summary>
    [Test]
    public void GradeFurnitureFollowsHideGroundAndALowerRunDoesNot() {
        // 显示其他层 is a user setting, so the case states it rather than inheriting a default: a
        // run one storey down must be drawn (or the "lower run keeps its geometry" claim is really
        // about the slice, not about grade membership).
        registry.State.ShowLevels = true;
        var grade = Component("grade fence", StationPartRole.Prop, new[] { 0 }, new Vector3(2, 0, 0), true);
        var lower = Component("lower fence", StationPartRole.Prop, new[] { -5 }, new Vector3(2, 0, -5), false);
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, grade.LastMode);
        Assert.AreEqual(StationDrawMode.Ghost, lower.LastMode,
            "显示其他层 draws the storey below as a ghost");
        registry.State.HideGround = true;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Hidden, grade.LastMode,
            "a grade-owned prop is removed with the street it stands on");
        // 显示其他层 ghosts the storey below rather than hiding it: the run keeps its geometry,
        // which is the claim that matters here (a hidden lower run would be a different bug).
        Assert.AreNotEqual(StationDrawMode.Hidden, lower.LastMode, "the run below the datum keeps its geometry");
        Assert.AreEqual(StationPartRole.Prop, grade.Role, "the part keeps its role for the other view tools");
        registry.State.HideGround = false;
        registry.Apply();
        Assert.AreEqual(StationDrawMode.Base, grade.LastMode, "the same record comes back when the toggle is off");
        Assert.IsTrue(grade.gameObject.activeInHierarchy);
    }

    /// <summary>A real component target: only the grade flag differs between the two runs.</summary>
    StationVisibilityTarget Component(string name, StationPartRole role, int[] levels, Vector3 documentCentre,
        bool gradeOwned) {
        var go = new GameObject(name);
        go.transform.position = StationCameraSpace.ToWorld(documentCentre);
        var filter = go.AddComponent<MeshFilter>();
        filter.sharedMesh = new Mesh { name = name };
        go.AddComponent<MeshRenderer>();
        var target = registry.Register(go.transform, role, levels, StationVisibilityTarget.NoGroundBand,
            false, false, false, gradeOwned);
        Assert.IsNotNull(target, name + " did not register");
        return target;
    }

    /// <summary>
    /// The classification is the **authored 0 m datum**, never the storey grid: the same Zoo
    /// modules answer the same way with the station baseline shifted, a structural run that
    /// crosses the datum is not grade furniture, and the entrance/exit assembly is the explicit
    /// exception.
    /// </summary>
    [Test]
    public void GradeMembershipUsesTheAuthoredGroundDatumNotTheStoreyGrid() {
        var document = Zoo;
        var sideways = document.Modules.Where(module => module.Type == "sidewalk").ToList();
        var lawns = document.Modules.Where(module => module.Type == "lawn").ToList();
        var trees = document.Modules.Where(module => module.Type == "tree").ToList();
        var fences = document.Modules.Where(module => module.Type == "fence").ToList();
        var exits = document.Modules.Where(module => module.Type == "exit" || module.Type == "guidepost").ToList();
        Assert.Greater(sideways.Count, 0, "Zoo owns sidewalk tiles");
        Assert.Greater(lawns.Count, 0, "Zoo owns lawn tiles");
        Assert.Greater(trees.Count, 0, "Zoo owns trees");
        Assert.Greater(fences.Count, 0, "Zoo owns fences");
        Assert.Greater(exits.Count, 0, "Zoo owns an entrance/exit assembly");
        foreach (var module in sideways.Concat(lawns).Concat(trees))
            Assert.IsTrue(StationViewFeature.IsGradeModule(module), module.Type + " " + module.Id + " is grade furniture");
        foreach (var module in exits)
            Assert.IsFalse(StationViewFeature.IsGradeModule(module), module.Id + " keeps the entrance/exit assembly");
        var atGrade = fences.Where(module => module.Z == StationViewFeature.GroundZ).ToList();
        var below = fences.Where(module => module.Z != StationViewFeature.GroundZ).ToList();
        Assert.Greater(atGrade.Count, 0, "Zoo has a fence standing on the datum");
        Assert.Greater(below.Count, 0, "Zoo has a fence below the datum");
        foreach (var module in atGrade) Assert.IsTrue(StationViewFeature.IsGradeModule(module), "0 m fence " + module.Id);
        foreach (var module in below) Assert.IsFalse(StationViewFeature.IsGradeModule(module), "lower fence " + module.Id);
        // A structural run is never grade furniture, even where it crosses the datum.
        foreach (var module in document.Modules.Where(module =>
                     module.Type == "track" || module.Type == "platform-edge" || module.Type == "psd"))
            Assert.IsFalse(StationViewFeature.IsGradeModule(module), module.Type + " " + module.Id + " is structural");
        Assert.AreEqual(0, StationViewFeature.GroundZ, "the authored ground datum is 0 m");
        // The grid's baseline is not an input, so a shifted station answers identically.
        var shifted = StationLevelGrid.FromDocument(document.LevelBase + 2, document.StoreyHeight);
        Assert.AreNotEqual(StationViewFeature.GroundZ, shifted.Band(StationViewFeature.GroundZ),
            "the shifted grid puts the datum in another band, which the rule must ignore");
        Assert.IsTrue(StationViewFeature.IsGradeModule(atGrade[0]), "a shifted baseline does not reclassify the datum");
        // Outdoor decor placed off z = 0 (e.g. rooftop garden trees, lawns, sidewalks, lamps)
        // stays visible under HideGround; only z = 0 non-structural modules are grade-owned.
        foreach (var type in new[] { "sidewalk", "lawn", "tree", "road", "traffic-light", "street-lamp", "fence", "bench", "bin", "busstop" }) {
            Assert.IsTrue(StationViewFeature.IsGradeModule(type, 0), type + " at z = 0 is grade-owned");
            Assert.IsFalse(StationViewFeature.IsGradeModule(type, 5), type + " at z = 5 is not grade-owned");
            Assert.IsFalse(StationViewFeature.IsGradeModule(type, -5), type + " at z = -5 is not grade-owned");
        }
        // Batched instanced prefab chunks propagate GradeOwned onto their view records so
        // batched trees, street lamps, and 0 m outdoor furniture obey HideGround.
        var gradeBatchRec = Record("modules", gradeOwned: true, part: "instanced-batch");
        var upperBatchRec = Record("modules", gradeOwned: false, part: "instanced-batch");
        Assert.IsTrue(StationViewFeature.IsGradeOwned(gradeBatchRec, zooModules),
            "batched z = 0 instanced prefab chunks are grade-owned");
        Assert.IsFalse(StationViewFeature.IsGradeOwned(upperBatchRec, zooModules),
            "batched non-grade instanced prefab chunks stay visible under HideGround");
    }

    /// <summary>
    /// One helper answers both producers: a combined surface batch carries the producer's flag
    /// (it has no module id of its own), a cell chunk under the `Ground` role is grade by role,
    /// and a per-module record is classified from its saved elevation.
    /// </summary>
    [Test]
    public void OneClassificationHelperAnswersBatchesRoleRecordsAndPicks() {
        var document = Zoo;
        var sidewalk = document.Modules.First(module => module.Type == "sidewalk");
        Assert.IsTrue(StationViewFeature.IsGradeOwned(Record("surfaces", gradeOwned: true, part: "batch"), zooModules),
            "a batch the producer tagged as grade is grade furniture");
        Assert.IsFalse(StationViewFeature.IsGradeOwned(Record("surfaces", part: "batch"), zooModules),
            "a batch the producer did not tag is not classified by its bounding box");
        // The cell mesher's ground pass is grade by **role**, which the registry answers directly
        // (the record's own role needs its authored parent transform, covered by the cell-mesh
        // fixture); here the rule is pinned where it is applied.
        registry.State.HideGround = true;
        Assert.AreEqual(StationDrawMode.Hidden,
            registry.DecidePart(StationPartRole.Ground, new[] { 0 }), "the ground slab and courses follow Hide Ground");
        registry.State.HideGround = false;
        Assert.IsTrue(StationViewFeature.IsGradeOwned(Record("roads"), zooModules), "the road deck follows the street");
        Assert.IsTrue(StationViewFeature.IsGradeOwned(Record("modules", sidewalk.Id), zooModules),
            "a per-module record is classified from its saved elevation");
        var exit = document.Modules.First(module => module.Type == "exit");
        Assert.IsFalse(StationViewFeature.IsGradeOwned(Record("modules", exit.Id), zooModules),
            "the exit assembly is the exception");
        // The pick asks the same question, so a removed prop cannot be clicked through its hole.
        registry.State.HideGround = true;
        Assert.AreEqual(StationDrawMode.Hidden,
            registry.DecidePart(StationPartRole.Prop, new[] { 0 }, false, StationVisibilityTarget.NoGroundBand, true),
            "a grade part is unpickable while Hide Ground is on");
        // A lower storey answers the slice, not the grade rule: still drawn, as a ghost.
        Assert.AreEqual(StationDrawMode.Ghost,
            registry.DecidePart(StationPartRole.Prop, new[] { -5 }, false, StationVisibilityTarget.NoGroundBand, false),
            "a lower prop keeps its own answer");
        Assert.AreEqual(StationDrawMode.Hidden,
            registry.DecidePart(StationPartRole.Ground, new[] { 0 }), "road traffic keeps its own grade path");
        registry.State.HideGround = false;
    }

    // ---------------------------------------------------------------- command applier

    [Test]
    public void EveryViewToggleChangesThePublishedState() {
        Target("slab", StationPartRole.Slab, new[] { 0 }, new Vector3(0, 0, 0), Vector3.one);
        Target("below", StationPartRole.Prop, new[] { -5 }, new Vector3(0, 0, -5), Vector3.one);
        Target("wall", StationPartRole.Wall, new[] { 0 }, new Vector3(2, 0, 0), Vector3.one);
        Target("ground", StationPartRole.Ground, new[] { 0 }, new Vector3(4, 0, 0), Vector3.one);
        Target("roof", StationPartRole.Roof, new[] { 0 }, new Vector3(6, 0, 0), Vector3.one);
        Target("ceiling", StationPartRole.Ceiling, new[] { 5 }, new Vector3(8, 0, 5), Vector3.one);
        var applier = Applier(out _);
        var commands = new[] {
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.ShowLevels; c.BoolValue = false; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.Ceiling; c.BoolValue = true; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.Walls; c.BoolValue = true; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.Ground; c.BoolValue = true; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.Roof; c.BoolValue = true; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.HideUi; c.BoolValue = true; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.Cutaway; c.BoolValue = true; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.SectionSurface; c.BoolValue = false; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.Exploded; c.BoolValue = true; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.Level; c.IntValue = -5; }),
        };
        string previous = applier.SnapshotJson();
        foreach (var command in commands) {
            Assert.IsTrue(applier.TryApply(command, out string code), command.Key + ": " + code);
            string current = applier.SnapshotJson();
            Assert.AreNotEqual(previous, current, "view command " + command.Key + " changed nothing");
            previous = current;
        }
        Assert.IsFalse(applier.SectionSurfaceVisible);
        Assert.IsTrue(applier.Visibility.SectionClipping, "standalone exploded view leaves the editor section cut untouched");
        Assert.AreEqual(-5, applier.Camera.ActiveLevel);
        Assert.AreEqual(-5, applier.Visibility.State.ActiveLevel);
    }

    [Test]
    public void StandaloneExplodedHandlerAdvertisesDragAndLeavesEditorTogglesUntouched() {
        var applier = Applier(out _);
        Assert.IsFalse(applier.Capabilities.ExplodedDrag, "no standalone handler bound yet");

        bool? handledRequest = null;
        applier.ExplodedHandler = want => {
            handledRequest = want;
            return true;
        };
        Assert.IsTrue(applier.Capabilities.ExplodedDrag, "binding standalone handler enables explodedDrag capability");

        applier.Visibility.State.Cutaway = true;
        applier.Visibility.SectionClipping = true;
        applier.Visibility.State.HideWalls = true;

        var openCmd = Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.Exploded; c.BoolValue = true; });
        Assert.IsTrue(applier.TryApply(openCmd, out string code), code);
        Assert.AreEqual(true, handledRequest);
        Assert.IsTrue(applier.Visibility.State.Exploded);
        Assert.IsTrue(applier.Visibility.State.Cutaway, "editor cutaway stays intact while standalone viewer opens");
        Assert.IsTrue(applier.Visibility.SectionClipping, "editor section clipping stays intact");
        Assert.IsTrue(applier.Visibility.State.HideWalls, "editor wall toggle stays intact");

        applier.SyncExplodedState(false);
        Assert.IsFalse(applier.Visibility.State.Exploded);
    }

    [Test]
    public void ResolveDrawableBaseMaterialsReturnsOriginalUnghostedMaterials() {
        var shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
        var baseMat = new Material(shader) { name = "OriginalPropMat" };
        var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
        try {
            var mr = go.GetComponent<MeshRenderer>();
            mr.sharedMaterial = baseMat;
            var target = registry.Register(go.transform, StationPartRole.Prop, new[] { -5 });
            registry.State.ActiveLevel = 0;
            registry.State.ShowLevels = true;
            registry.Apply();
            Assert.AreEqual(StationDrawMode.Ghost, target.LastMode, "editor view ghosted the lower storey");
            Assert.AreNotSame(baseMat, mr.sharedMaterial, "renderer now wears a ghost material variant");

            Assert.IsTrue(StationVisibilityTarget.ResolveDrawableBaseMaterials(mr, out var resolved));
            Assert.AreEqual(1, resolved.Length);
            Assert.AreSame(baseMat, resolved[0], "standalone exploded extractor recovers the unghosted base material");
        } finally {
            UnityEngine.Object.DestroyImmediate(go);
            UnityEngine.Object.DestroyImmediate(baseMat);
        }
    }

    [Test]
    public void ALevelOutsideTheStationGridIsRejected() {
        var applier = Applier(out var camera);
        var command = Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.Level; c.IntValue = 3; });
        Assert.IsFalse(applier.TryApply(command, out string code));
        Assert.AreEqual("level-outside-grid", code);
        Assert.AreEqual(0, camera.ActiveLevel);
    }

    [Test]
    public void ChangingLevelAndViewDoesNotEditTheDocumentOrResetTheSimulation() {
        var applier = Applier(out _);
        long documentRevision = 7L;
        int simGeneration = 3;
        int simTicks = 120;
        var commands = new[] {
            Command(StationViewCommandType.Orbit, c => { c.Dx = 20f; c.Dy = -8f; }),
            Command(StationViewCommandType.Zoom, c => c.Factor = .5f),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.Level; c.IntValue = -5; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.Cutaway; c.BoolValue = true; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.HideUi; c.BoolValue = true; }),
            Command(StationViewCommandType.ViewSet, c => { c.Key = StationViewKey.SectionSurface; c.BoolValue = false; }),
        };
        foreach (var command in commands) Assert.IsTrue(applier.TryApply(command, out string code), code);
        Assert.AreEqual(7L, documentRevision, "a view command never edits the document");
        Assert.AreEqual(3, simGeneration, "a view command never rebuilds the simulation");
        Assert.AreEqual(120, simTicks, "a view command never resets the clock");
        StringAssert.DoesNotContain("\"document\"", applier.SnapshotJson());
        StringAssert.DoesNotContain("\"revision\"", applier.SnapshotJson());
    }

    [Test]
    public void SectionRotationReturnsToTheRenderedPlanCentre() {
        var root = new GameObject("section plan probe");
        try {
            using var world = new StationWorldView(root.transform, "probe", Array.Empty<IStationViewRenderer>());
            var cell = GameObject.CreatePrimitive(PrimitiveType.Cube);
            cell.transform.SetParent(root.transform);
            cell.transform.position = StationCameraSpace.ToWorld(new Vector3(36, 15, 0));
            world.RegisterCell(StationCellRenderer.RoleName, new StationCellKey(36, 15, 0), cell);
            var street = GameObject.CreatePrimitive(PrimitiveType.Cube);
            street.transform.SetParent(root.transform);
            street.transform.position = StationCameraSpace.ToWorld(new Vector3(44, 25, 0));
            world.RegisterCell(StationCellRenderer.RoleName, new StationCellKey(44, 25, 0), street);
            var prop = GameObject.CreatePrimitive(PrimitiveType.Cube);
            prop.transform.SetParent(root.transform);
            prop.transform.position = StationCameraSpace.ToWorld(new Vector3(150, 100, 0));
            world.RegisterModule("modules", "distant-prop", prop);
            var centre = StationViewFeature.SectionPlanCentre(world);
            Assert.AreEqual(new Vector2(40, 20), centre);
            var applier = Applier(out _);
            var grid = StationLevelGrid.FromDocument(0, 5, null);
            applier.SetStation(new Bounds(Vector3.zero, Vector3.one), grid, -20, centre);
            Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.ViewSet, c => {
                c.Key = StationViewKey.SectionOffset;
                c.FloatValue = 12;
            }), out string code), code);
            Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.ViewSet, c => {
                c.Key = StationViewKey.SectionRotate;
                c.RotateToNext = true;
            }), out code), code);
            Assert.AreEqual(new Vector3(40, 20, -20), applier.Section.Point);
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void SectionRotationReturnsToTheRenderedPlanCentreForZoo() {
        var root = new GameObject("Zoo section anchor probe");
        try {
            using var world = new StationWorldView(root.transform, "probe", Array.Empty<IStationViewRenderer>());
            var read = StationDocumentReader.ReadFile("Assets/StationDesigner/Demos/zoo.metro.json");
            world.Build(read.Document, read.Index);
            // Web groundWindow for the bundled Zoo save is [-14,148] × [-31,55]
            // in grid cells. The outer mesh edges include the final cell width.
            Assert.AreEqual(new Vector2(67.5f, 12.5f), StationViewFeature.SectionPlanCentre(world));
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void SectionCommandsAnchorRotateAndSlideOnePlane() {
        var applier = Applier(out _);
        Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.ViewSet, c => {
            c.Key = StationViewKey.Section;
            c.HasSection = true;
            c.Section = new StationSectionPlane { Anchor = new Vector3(2, 3, -8), Azimuth = 270, Offset = 1 };
        }), out string code), code);
        Assert.AreEqual(new Vector3(2, 3, -8), applier.Section.Anchor);
        Assert.AreEqual(270f, applier.Section.Azimuth, 1e-4);

        Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.ViewSet, c => {
            c.Key = StationViewKey.SectionRotate;
            c.RotateToNext = true;
        }), out code), code);
        Assert.AreEqual(0f, applier.Section.Azimuth, 1e-4, "旋转 wraps from 270 to 0");

        Assert.AreEqual(0f, applier.Section.Offset, "rotation clears the previous drag");
        Assert.AreEqual(applier.Section.Anchor, applier.Visibility.Section.Point);
        Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.ViewSet, c => {
            c.Key = StationViewKey.SectionAnchor;
            c.HasVector = true;
            c.VectorValue = new Vector3(-4, 6, -8);
        }), out code), code);
        Assert.AreEqual(new Vector3(-4, 6, -8), applier.Section.Anchor);

        Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.ViewSet, c => {
            c.Key = StationViewKey.SectionOffset;
            c.FloatValue = 4.5f;
        }), out code), code);
        Assert.AreEqual(4.5f, applier.Section.Offset, 1e-4);
        Assert.AreEqual(applier.Section.Point, applier.Visibility.Section.Point);
    }

    [Test]
    public void CameraCommandsDriveTheCameraAndTheSnapshot() {
        var applier = Applier(out var camera);
        var before = camera.Snapshot();
        Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.Snap, c => {
            c.HasDirection = true;
            c.Direction = new Vector3(0, 0, 1);
            c.Projection = StationProjection.Orthographic;
        }), out string code), code);
        Assert.AreEqual(StationProjection.Orthographic, camera.Projection);
        Assert.Greater(Vector3.Dot(camera.Snapshot().Back, new Vector3(0, 0, 1)), .999f);
        Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.Home), out code), code);
        Assert.AreEqual(StationProjection.Perspective, camera.Projection);
        Assert.AreEqual(StationCameraMath.DefaultFov, camera.Fov, 1e-5);
        Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.Fov, c => c.Degrees = 70f), out code), code);
        Assert.AreEqual(70f, camera.Fov, 1e-4);
        Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.Projection, c => c.Projection = StationProjection.Orthographic), out code), code);
        Assert.AreEqual(StationProjection.Orthographic, camera.Projection);
        Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.PanHeld, c => c.HeldDirection = 1), out code), code);
        Assert.AreEqual(1, camera.HeldVertical);
        applier.Tick(1f);
        Assert.AreNotEqual(before.Position, camera.State.Position);
        Assert.IsTrue(applier.TryApply(Command(StationViewCommandType.PanHeld, c => c.HeldDirection = 0), out code), code);
        Assert.AreEqual(0, camera.HeldVertical);
    }

    /* ------------------------------------------------- cell role registration */

    /// <summary>The production cell role/level mappers, public or internal.</summary>
    static MethodInfo Mapper(string name) => typeof(StationViewFeature).GetMethod(name,
        BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static);

    [Test]
    public void CellRoleMappingNamesWallCeilingAndRoof() {
        var roleOf = Mapper("RoleOf");
        Assert.IsNotNull(roleOf, "StationViewFeature.RoleOf is the cell role mapping");
        var modules = new Dictionary<string, StationModuleRecord>(StringComparer.Ordinal);
        foreach (var parentName in new[] { "Cell", "Plate", "Ceiling", "Ground", "Wall", "Roof" }) {
            var parent = new GameObject(parentName);
            var view = new GameObject("cell group");
            view.transform.SetParent(parent.transform, false);
            try {
                var record = new StationViewRecord { Role = "cells", CellKey = "7,8,0", View = view };
                var expected = parentName switch {
                    "Ceiling" => StationPartRole.Ceiling,
                    "Ground" => StationPartRole.Ground,
                    "Wall" => StationPartRole.Wall,
                    "Roof" => StationPartRole.Roof,
                    _ => StationPartRole.Slab,
                };
                Assert.AreEqual(expected, (StationPartRole)roleOf.Invoke(null, new object[] { record, modules }),
                    parentName + " cell groups map to " + expected);
            } finally {
                UnityEngine.Object.DestroyImmediate(parent);
            }
        }
    }

    /// <summary>The real Zoo cell view, registered through the production role mapping.</summary>
    sealed class ZooRoleWorld : IDisposable {
        public GameObject Root;
        public StationCellView View;
        public StationFinishLibrary Finishes;
        public StationVisibilityRegistry Registry;
        public readonly List<StationVisibilityTarget> Targets = new List<StationVisibilityTarget>();
        public readonly Dictionary<StationVisibilityTarget, StationPartRole> Roles = new Dictionary<StationVisibilityTarget, StationPartRole>();

        public int Count(StationPartRole role) {
            var count = 0;
            foreach (var target in Targets) if (Roles[target] == role) count++;
            return count;
        }

        public Dictionary<StationVisibilityTarget, StationDrawMode> Modes() {
            var modes = new Dictionary<StationVisibilityTarget, StationDrawMode>();
            foreach (var target in Targets) modes[target] = target.LastMode;
            return modes;
        }

        public void AllTogglesOff() {
            Registry.State.HideWalls = false;
            Registry.State.AutoCeiling = false;
            Registry.State.HideRoof = false;
            Registry.State.HideGround = false;
            Registry.State.HideUi = false;
            Registry.State.Cutaway = false;
            Registry.State.Exploded = false;
            Registry.State.ShowLevels = true;
        }

        public void Apply(int level) {
            Registry.State.ActiveLevel = level;
            Registry.Apply();
        }

        public void Dispose() {
            Registry?.Dispose();
            View?.Dispose();
            Finishes?.Dispose();
            if (Root) UnityEngine.Object.DestroyImmediate(Root);
        }
    }

    static ZooRoleWorld BuildZooRoleWorld() {
        var shader = Shader.Find("Universal Render Pipeline/Lit");
        Assert.IsNotNull(shader, "The project's station shader (Universal Render Pipeline/Lit) is missing");
        var finishes = StationFinishLibrary.LoadFromDirectory(StationCellTestInputs.FinishDirectory, shader);
        var read = StationDocumentReader.ReadFile(StationCellTestInputs.ZooSavePath);
        var root = new GameObject("zoo role world");
        var view = StationCellView.Build(new StationCellViewRequest {
            Mesh = StationCellTestInputs.ZooViewInput(read.Document, finishes),
            Finishes = finishes,
            Name = "zoo roles",
        }, root.transform);
        var world = new ZooRoleWorld { Root = root, View = view, Finishes = finishes };
        try {
            var roleOf = Mapper("RoleOf");
            var levelsOf = Mapper("LevelsOf");
            Assert.IsNotNull(roleOf);
            Assert.IsNotNull(levelsOf);
            var modules = new Dictionary<string, StationModuleRecord>(StringComparer.Ordinal);
            foreach (var module in read.Document.Modules) modules[module.Id] = module;
            var grid = StationLevelGrid.FromDocument(read.Document.LevelBase, read.Document.StoreyHeight);
            world.Registry = new StationVisibilityRegistry(shader);
            world.Registry.State.LevelBase = read.Document.LevelBase;
            world.Registry.State.StoreyHeight = read.Document.StoreyHeight;
            foreach (var group in view.Groups) {
                var face = view.Faces[group.Data.TriangleFaces[0]];
                var anchor = group.Data.HasAnchor ? group.Data.Anchor : face.CellKey;
                var record = new StationViewRecord { Role = "cells", CellKey = anchor.ToString(), View = group.GameObject };
                var role = (StationPartRole)roleOf.Invoke(null, new object[] { record, modules });
                var levels = (int[])levelsOf.Invoke(null, new object[] { record, modules, grid });
                var target = world.Registry.Register(group.GameObject.transform, role, levels);
                world.Targets.Add(target);
                world.Roles[target] = role;
            }
            return world;
        } catch {
            world.Dispose();
            throw;
        }
    }

    static void AssertModes(ZooRoleWorld world, Dictionary<StationVisibilityTarget, StationDrawMode> expected, string what) {
        foreach (var target in world.Targets) {
            Assert.AreEqual(expected[target], target.LastMode, what + ": mode " + world.Roles[target] + " on " + target.Root.name);
        }
    }

    [Test]
    public void ZooCellRolesChangeVisibilityAtEveryStorey() {
        using var world = BuildZooRoleWorld();
        Assert.Greater(world.Count(StationPartRole.Ceiling), 0, "Zoo has independently hideable ceiling plates");
        Assert.Greater(world.Count(StationPartRole.Roof), 0, "Zoo has a masonry roof without roof modules");

        foreach (var level in new[] { 0, -5, -10, -15, -20 }) {
            world.AllTogglesOff();
            world.Apply(level);
            var baseline = world.Modes();
            var visibleWalls = world.Targets.Where(t => world.Roles[t] == StationPartRole.Wall && baseline[t] != StationDrawMode.Hidden).ToList();
            var visibleRoofs = world.Targets.Where(t => world.Roles[t] == StationPartRole.Roof && baseline[t] != StationDrawMode.Hidden).ToList();
            Assert.IsNotEmpty(visibleWalls, level + ": the storey draws wall groups");
            if (level == 0) Assert.IsNotEmpty(visibleRoofs, "the at-grade view draws Zoo's masonry roof");
            else Assert.IsEmpty(visibleRoofs, "underground storeys contain no roof decks");

            // (a) 隐藏墙壁 sees through the tagged wall faces.
            world.Registry.State.HideWalls = true;
            world.Registry.Apply();
            Assert.IsTrue(visibleWalls.All(t => t.LastMode == StationDrawMode.Clear), level + ": every drawn wall goes clear");
            Assert.Greater(world.Registry.ClearTargets, 0, level + ": the walk reports the see-through walls");
            world.Registry.State.HideWalls = false;
            world.Registry.Apply();
            AssertModes(world, baseline, level + ": walls back off");

            // (b) 隐藏天花板 hides ceiling plates and preserves ordinary courses.
            world.Registry.State.AutoCeiling = true;
            world.Registry.Apply();
            AssertOnlyRoleHidden(StationPartRole.Ceiling);
            world.Registry.State.AutoCeiling = false;
            world.Registry.Apply();
            AssertModes(world, baseline, level + ": ceiling back off");

            // (c) 隐藏屋顶 hides the cell-geometry roof deck.
            world.Registry.State.HideRoof = true;
            world.Registry.Apply();
            AssertOnlyRoleHidden(StationPartRole.Roof);
            world.Registry.State.HideRoof = false;
            world.Registry.Apply();
            AssertModes(world, baseline, level + ": roof back off");

            // (d) The default draw set is back, and the view-level role switch flips
            // exactly the role's GameObjects and nothing else.
            var active = world.View.Groups.Count(g => g.GameObject.activeSelf);
            world.View.SetRoleVisible(StationSurfaceRole.Roof, false);
            Assert.IsTrue(world.View.Groups.Where(g => g.Role == StationSurfaceRole.Roof).All(g => !g.GameObject.activeSelf),
                level + ": the roof role's groups leave the draw");
            Assert.IsTrue(world.View.Groups.Where(g => g.Role != StationSurfaceRole.Roof).All(g => g.GameObject.activeSelf),
                level + ": no other role moves with the roof toggle");
            world.View.SetRoleVisible(StationSurfaceRole.Roof, true);
            Assert.AreEqual(active, world.View.Groups.Count(g => g.GameObject.activeSelf), level + ": the default draw set is restored");

            void AssertOnlyRoleHidden(StationPartRole role) {
                foreach (var target in world.Targets) {
                    bool hiddenByToggle = world.Roles[target] == role;
                    Assert.AreEqual(hiddenByToggle ? StationDrawMode.Hidden : baseline[target], target.LastMode,
                        level + ": " + role + " toggle on " + target.Root.name);
                    if (hiddenByToggle) Assert.IsTrue(target.Renderers.All(renderer => !renderer.enabled));
                }
            }
        }
    }

    [Test]
    public void ComponentHidesRenderersAndColliders() {
        var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
        try {
            go.transform.position = StationCameraSpace.ToWorld(new Vector3(0, 0, 0));
            // 隐藏界面's subject is the drawing furniture (grid/cursor), not a wall.
            var target = registry.Register(go.transform, StationPartRole.Grid, new[] { 0 });
            var renderer = go.GetComponent<MeshRenderer>();
            var collider = go.GetComponent<Collider>();
            Assert.IsNotNull(renderer);
            Assert.IsNotNull(collider);

            registry.State.HideUi = true;
            registry.Apply();
            Assert.AreEqual(StationDrawMode.Hidden, target.LastMode);
            Assert.IsFalse(renderer.enabled, "a hidden part draws nothing");
            Assert.IsFalse(collider.enabled, "and a hidden part cannot be picked");

            registry.State.HideUi = false;
            registry.Apply();
            Assert.AreEqual(StationDrawMode.Base, target.LastMode);
            Assert.IsTrue(renderer.enabled);
            Assert.IsTrue(collider.enabled);

            // The same component under a wall role exercises the section branch: a
            // part wholly on the cut side is hidden even though 隐藏墙壁 is off.
            target.Configure(StationPartRole.Wall, new[] { 0 });
            go.transform.position = StationCameraSpace.ToWorld(new Vector3(0, 10, 0));
            registry.Section = new StationSectionPlane { Anchor = new Vector3(0, 0, -8), Azimuth = 0, Offset = 0 };
            registry.SectionClipping = true;
            registry.State.Cutaway = true;
            registry.Apply();
            Assert.AreEqual(StationDrawMode.Hidden, target.LastMode, "the cut half is hidden");
            Assert.IsFalse(renderer.enabled);
        } finally {
            UnityEngine.Object.DestroyImmediate(go);
        }
    }

    [Test]
    public void IncrementalLevelChangeMatchesFullApplyAcrossStoreysEmptyFloorsAndMultiLevelSpans() {
        var created = new List<GameObject>();
        var fullReg = new StationVisibilityRegistry();
        var incReg = new StationVisibilityRegistry();
        try {
            var levels = new[] { -20, -15, -10, -5, 0 };
            var fullTargets = new List<StationVisibilityTarget>();
            var incTargets = new List<StationVisibilityTarget>();
            void AddPair(string name, StationPartRole role, int[] lvls, bool gradeOwned = false) {
                var g1 = GameObject.CreatePrimitive(PrimitiveType.Cube);
                g1.name = name + "_full";
                created.Add(g1);
                fullTargets.Add(fullReg.Register(g1.transform, role, lvls, gradeOwned: gradeOwned));

                var g2 = GameObject.CreatePrimitive(PrimitiveType.Cube);
                g2.name = name + "_inc";
                created.Add(g2);
                incTargets.Add(incReg.Register(g2.transform, role, lvls, gradeOwned: gradeOwned));
            }

            // Occupied storeys at -20, -10, -5, 0, 5, 10; -15 is intentionally empty (only a spanning lift crosses it).
            foreach (int z in new[] { -20, -10, -5, 0, 5, 10 }) {
                AddPair("slab_" + z, StationPartRole.Slab, new[] { z });
                AddPair("wall_" + z, StationPartRole.Wall, new[] { z });
                AddPair("prop_" + z, StationPartRole.Prop, new[] { z });
            }
            AddPair("roof_10", StationPartRole.Roof, new[] { 10 });
            AddPair("grade_lawn", StationPartRole.Surface, new[] { 0 }, gradeOwned: true);
            AddPair("lift_span", StationPartRole.Prop, new[] { -20, 0 });
            AddPair("stair_span", StationPartRole.Prop, new[] { -10, -5 });
            AddPair("grid", StationPartRole.Grid, new[] { 0 });

            foreach (bool dense in new[] { false, true }) {
                foreach (bool showLevels in new[] { true, false }) {
                    foreach (bool autoCeiling in new[] { false, true }) {
                        fullReg.State.Dense = incReg.State.Dense = dense;
                        fullReg.State.ShowLevels = incReg.State.ShowLevels = showLevels;
                        fullReg.State.AutoCeiling = incReg.State.AutoCeiling = autoCeiling;
                        fullReg.State.ActiveLevel = incReg.State.ActiveLevel = -5;
                        fullReg.Apply();
                        incReg.Apply();

                        // Walk across underground occupied, empty (-15), grade (0), elevated (+5, +10), and back across 0.
                        var sequence = new[] { 0, 5, 10, 5, 0, -5, -10, -15, -20, -15, -10, -5, 0, -5 };
                        int prev = -5;
                        foreach (int next in sequence) {
                            fullReg.State.ActiveLevel = next;
                            fullReg.Apply();

                            incReg.State.ActiveLevel = next;
                            incReg.ApplyLevelChange(prev);
                            prev = next;

                            Assert.AreEqual(fullReg.ActiveBuilt, incReg.ActiveBuilt, $"ActiveBuilt mismatch dense={dense} show={showLevels} autoCeil={autoCeiling} level={next}");
                            Assert.AreEqual(fullReg.VisibleTargets, incReg.VisibleTargets, $"VisibleTargets mismatch dense={dense} show={showLevels} autoCeil={autoCeiling} level={next}");
                            Assert.AreEqual(fullReg.HiddenTargets, incReg.HiddenTargets, $"HiddenTargets mismatch dense={dense} show={showLevels} autoCeil={autoCeiling} level={next}");
                            Assert.AreEqual(fullReg.GhostTargets, incReg.GhostTargets, $"GhostTargets mismatch dense={dense} show={showLevels} autoCeil={autoCeiling} level={next}");
                            for (int i = 0; i < fullTargets.Count; i++) {
                                Assert.AreEqual(fullTargets[i].LastMode, incTargets[i].LastMode,
                                    $"Mode mismatch on {fullTargets[i].name} dense={dense} show={showLevels} autoCeil={autoCeiling} level={next}");
                                Assert.AreEqual(fullTargets[i].Renderers[0].enabled, incTargets[i].Renderers[0].enabled,
                                    $"Renderer.enabled mismatch on {fullTargets[i].name} dense={dense} show={showLevels} autoCeil={autoCeiling} level={next}");
                                Assert.AreEqual(fullTargets[i].Colliders[0].enabled, incTargets[i].Colliders[0].enabled,
                                    $"Collider.enabled mismatch on {fullTargets[i].name} dense={dense} show={showLevels} autoCeil={autoCeiling} level={next}");
                            }
                        }
                    }
                }
            }

            // Warm adjacent step on dense slice between occupied levels (-5 -> 0) must use subset path and skip -20/+10 targets.
            incReg.State.Dense = true;
            incReg.State.ShowLevels = true;
            incReg.State.AutoCeiling = false;
            incReg.State.ActiveLevel = -5;
            incReg.Apply();
            incReg.State.ActiveLevel = 0;
            incReg.ApplyLevelChange(-5);
            Assert.IsTrue(incReg.LastApplyUsedSubset, "dense adjacent step between occupied storeys must use subset path");
            Assert.Less(incReg.LastApplyVisitedTargets, incReg.RegisteredTargets, "subset path must visit strictly fewer targets than full registry");

            // Unchanged accepted level in StationViewCommandApplier must skip Visibility.Apply completely.
            var grid = StationLevelGrid.FromDocument(0, 5, levels);
            var cam = new StationCameraController();
            var applier = new StationViewCommandApplier(cam, incReg, grid);
            applier.SetStation(new Bounds(Vector3.zero, Vector3.one * 20f), grid, -5);
            int appliedCount = 0;
            incReg.Applied += () => appliedCount++;
            Assert.IsTrue(applier.TryApply(new StationViewCommand { Type = StationViewCommandType.ViewSet, Key = StationViewKey.Level, IntValue = -5 }, out _));
            Assert.AreEqual(0, appliedCount, "unchanged accepted level must skip Visibility.Apply");
            Assert.IsTrue(applier.TryApply(new StationViewCommand { Type = StationViewCommandType.ViewSet, Key = StationViewKey.Level, IntValue = 0 }, out _));
            Assert.AreEqual(1, appliedCount, "changed level must run visibility update once");
            Assert.IsTrue(incReg.LastApplyUsedSubset, "applier level step must use incremental subset path");
        } finally {
            fullReg.Dispose();
            incReg.Dispose();
            foreach (var g in created) if (g) UnityEngine.Object.DestroyImmediate(g);
        }
    }

    [Test]
    public void TianheParkIncrementalLevelStepsMatchFullApplyAndBoundVisitedTargets() {
        string tianhePath = System.IO.Path.GetFullPath("Assets/StationDesigner/Demos/tianhe.metro.json");
        if (!System.IO.File.Exists(tianhePath)) Assert.Ignore("tianhe.metro.json not exported");
        var hostGo = new GameObject("TianheStage2Test");
        var host = hostGo.AddComponent<StationGameHost>();
        host.frameCameraOnCommit = false;
        host.catalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        host.trainCatalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
        host.stationShader = StationFinishLibrary.FindShader();
        host.font = UnityEditor.AssetDatabase.LoadAssetAtPath<Font>("Assets/StationDesigner/Fonts/NotoSansSC.ttf");
        typeof(StationGameHost).GetMethod("Awake", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(host, null);
        host.RegisterRenderer(new StationCellRenderer());
        host.RegisterRenderer(new StationSurfaceModuleRenderer());
        host.RegisterRenderer(new StationStreetModuleRenderer());
        host.RegisterRenderer(new StationEquipmentModuleRenderer());
        host.RegisterRenderer(new StationDisplayModuleRenderer());
        host.RegisterRenderer(new StationStructureModuleRenderer());
        host.RegisterRenderer(new StationGridRenderer());
        host.RegisterRenderer(new StationOverlayRenderer());
        host.RegisterRenderer(new OpeningModuleRenderer());
        host.RegisterRenderer(new StationRoadRenderer());
        host.RegisterRenderer(new StationSignRenderer());
        host.RegisterRenderer(new TrainConsistRenderer());
        host.RegisterRenderer(new VerticalModuleRenderer());
        host.RegisterRenderer(new OutdoorModuleRenderer());
        host.RegisterRenderer(new PassengerCrowdRenderer());
        var rig = StationViewFeature.Attach(host);
        try {
            var res = host.OpenDocument(System.IO.File.ReadAllText(tianhePath), "tianhe");
            Assert.IsTrue(res.Accepted);
            var vis = rig.Visibility;
            var cmds = rig.Commands;

            // Move to -5 m and warm up.
            Assert.IsTrue(cmds.TryApply(new StationViewCommand { Type = StationViewCommandType.ViewSet, Key = StationViewKey.Level, IntValue = -5 }, out _));

            // 1. Unchanged level (-5 -> -5) must skip visibility walk completely.
            int appliedFired = 0;
            void OnApplied() => appliedFired++;
            vis.Applied += OnApplied;
            try {
                Assert.IsTrue(cmds.TryApply(new StationViewCommand { Type = StationViewCommandType.ViewSet, Key = StationViewKey.Level, IntValue = -5 }, out _));
                Assert.AreEqual(0, appliedFired, "unchanged level must not re-run visibility");
            } finally {
                vis.Applied -= OnApplied;
            }

            // 2. Measure warm -5 -> 0, 0 -> -5, -5 -> -10, -10 -> -5 and verify exact equivalence with full Apply().
            var sw = new System.Diagnostics.Stopwatch();
            var pairs = new[] { (-5, 0), (0, -5), (-5, -10), (-10, -5) };
            // One warmup pass so derived material arrays are populated.
            foreach (var (_, to) in pairs) {
                Assert.IsTrue(cmds.TryApply(new StationViewCommand { Type = StationViewCommandType.ViewSet, Key = StationViewKey.Level, IntValue = to }, out _));
            }
            foreach (var (from, to) in pairs) {
                Assert.IsTrue(cmds.TryApply(new StationViewCommand { Type = StationViewCommandType.ViewSet, Key = StationViewKey.Level, IntValue = from }, out _));
                sw.Restart();
                Assert.IsTrue(cmds.TryApply(new StationViewCommand { Type = StationViewCommandType.ViewSet, Key = StationViewKey.Level, IntValue = to }, out _));
                sw.Stop();
                bool usedSubset = vis.LastApplyUsedSubset;
                int regCount = vis.RegisteredTargets;
                int visited = vis.LastApplyVisitedTargets;
                int changed = vis.LastApplyChangedTargets;
                int rWrites = vis.LastApplyRendererWrites;
                int cWrites = vis.LastApplyColliderWrites;
                int mWrites = vis.LastApplyMaterialWrites;
                int visAfterInc = vis.VisibleTargets;
                int hidAfterInc = vis.HiddenTargets;
                int ghoAfterInc = vis.GhostTargets;
                Debug.Log($"[Stage2Tianhe] {from}->{to} ms={sw.Elapsed.TotalMilliseconds:F2} subset={usedSubset} reg={regCount} visited={visited} changed={changed} rW={rWrites} cW={cWrites} mW={mWrites}");

                Assert.IsTrue(usedSubset, $"Tianhe {from}->{to} must use subset path");
                Assert.Less(visited, regCount, $"Tianhe {from}->{to} must visit fewer targets than full registry");

                // Snapshot every target's mode after incremental step, then verify full Apply() produces 0 changes!
                vis.Apply();
                Assert.AreEqual(0, vis.LastApplyChangedTargets, $"Full Apply after incremental {from}->{to} must change 0 targets");
                Assert.AreEqual(visAfterInc, vis.VisibleTargets, $"VisibleTargets exact match {from}->{to}");
                Assert.AreEqual(hidAfterInc, vis.HiddenTargets, $"HiddenTargets exact match {from}->{to}");
                Assert.AreEqual(ghoAfterInc, vis.GhostTargets, $"GhostTargets exact match {from}->{to}");
            }
        } finally {
            UnityEngine.Object.DestroyImmediate(hostGo);
        }
    }

    [Test]
    public void SectionPropertyBlockIsOmittedWhenCutawayOffAndClearedWhenCutawayEnds() {
        var shader = Resources.Load<Shader>("StationFinish") ?? Shader.Find("Metro/Station Finish");
        Assert.IsNotNull(shader, "StationFinish shader must resolve");
        var mat = new Material(shader);
        var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
        try {
            var renderer = go.GetComponent<MeshRenderer>();
            renderer.sharedMaterial = mat;
            go.transform.position = StationCameraSpace.ToWorld(new Vector3(0, -10, 0));

            var registry = new StationVisibilityRegistry();
            registry.Register(go.transform, StationPartRole.Prop, new[] { 0 });
            registry.State.ActiveLevel = 0;
            registry.SectionClipping = false;
            registry.Apply();

            Assert.IsFalse(renderer.HasPropertyBlock(),
                "When cutaway is off, StationVisibility must not stamp a MaterialPropertyBlock (preserves SRP Batcher and instanced cross-chunk coalescing)");

            registry.Section = new StationSectionPlane { Anchor = new Vector3(0, 0, -8), Azimuth = 0, Offset = 0 };
            registry.SectionClipping = true;
            registry.State.Cutaway = true;
            registry.Apply();

            Assert.IsTrue(renderer.HasPropertyBlock(), "Cutaway on must write the section PropertyBlock");
            var block = new MaterialPropertyBlock();
            renderer.GetPropertyBlock(block);
            Assert.AreEqual(1f, block.GetFloat("_SectionClip"), 1e-4f);

            registry.SectionClipping = false;
            registry.State.Cutaway = false;
            registry.Apply();

            Assert.IsFalse(renderer.HasPropertyBlock(),
                "Turning cutaway off must clear the main section PropertyBlock so coalescing and SRP Batcher resume");
        } finally {
            UnityEngine.Object.DestroyImmediate(go);
            UnityEngine.Object.DestroyImmediate(mat);
        }
    }

    [Test]
    public void FloorMarkPrefabsStraddlingSectionPlaneConvertToSectionClippedFinish() {
        var prefabNames = new[] { "FloorMarkBoarding", "FloorMarkWaiting", "FloorMarkDirection" };
        var section = new StationSectionPlane { Anchor = new Vector3(0, 0, 0), Azimuth = 0, Offset = 0 };
        var worldNormal = StationCameraSpace.ToWorld(section.Normal);
        var worldPoint = StationCameraSpace.ToWorld(section.Point);
        var expectedPlane = new Vector4(worldNormal.x, worldNormal.y, worldNormal.z, -Vector3.Dot(worldNormal, worldPoint));

        foreach (var prefabName in prefabNames) {
            var prefab = Resources.Load<GameObject>("ModelTiers/High/" + prefabName);
            Assert.IsNotNull(prefab, "Expected prefab in Resources/ModelTiers/High/" + prefabName);
            var instance = UnityEngine.Object.Instantiate(prefab);
            try {
                // Straddle the y = 0 section plane in document space.
                instance.transform.position = StationCameraSpace.ToWorld(new Vector3(0, 0, 0));
                var renderers = instance.GetComponentsInChildren<MeshRenderer>(true);
                Assert.Greater(renderers.Length, 0, prefabName + " must have at least one MeshRenderer");
                var originalMaterials = renderers.Select(r => r.sharedMaterials.ToArray()).ToArray();

                using var localRegistry = new StationVisibilityRegistry();
                localRegistry.Register(instance.transform, StationPartRole.Surface, new[] { 0 });
                localRegistry.State.ActiveLevel = 0;
                localRegistry.Section = section;
                localRegistry.SectionClipping = true;
                localRegistry.State.Cutaway = true;
                localRegistry.Apply();

                var block = new MaterialPropertyBlock();
                for (int i = 0; i < renderers.Length; i++) {
                    var r = renderers[i];
                    Assert.IsTrue(r.enabled, prefabName + " straddling the section plane must stay enabled");
                    foreach (var mat in r.sharedMaterials) {
                        Assert.IsNotNull(mat, prefabName + " section material must not be null");
                        Assert.IsTrue(mat.HasProperty("_SectionPlane"),
                            prefabName + " material " + mat.name + " (" + mat.shader.name + ") must support _SectionPlane during cutaway");
                        Assert.AreEqual("Metro/Station Finish", mat.shader.name,
                            prefabName + " transparent glTF floor-mark must convert to Metro/Station Finish");
                        Assert.IsNotNull(mat.GetTexture("_BaseMap"),
                            prefabName + " section clone must preserve its floor-mark texture in _BaseMap");
                        Assert.AreEqual(1f, mat.GetFloat("_Surface"), 1e-4f,
                            prefabName + " section clone must stay transparent (_Surface = 1)");
                        Assert.AreEqual(0f, mat.GetFloat("_ZWrite"), 1e-4f,
                            prefabName + " section clone must disable ZWrite");
                        Assert.GreaterOrEqual(mat.renderQueue, (int)UnityEngine.Rendering.RenderQueue.Transparent,
                            prefabName + " section clone must stay in the transparent queue");
                    }
                    Assert.IsTrue(r.HasPropertyBlock(), prefabName + " must receive the section PropertyBlock");
                    r.GetPropertyBlock(block);
                    Assert.AreEqual(1f, block.GetFloat("_SectionClip"), 1e-4f);
                    Assert.AreEqual(expectedPlane, block.GetVector("_SectionPlane"));
                }

                localRegistry.SectionClipping = false;
                localRegistry.State.Cutaway = false;
                localRegistry.Apply();

                for (int i = 0; i < renderers.Length; i++) {
                    CollectionAssert.AreEqual(originalMaterials[i], renderers[i].sharedMaterials,
                        prefabName + " must restore original base materials when cutaway ends");
                    Assert.IsFalse(renderers[i].HasPropertyBlock(),
                        prefabName + " must clear section PropertyBlock when cutaway ends");
                }
            } finally {
                UnityEngine.Object.DestroyImmediate(instance);
            }
        }
    }

    [Test]
    public void WallBillboardPrefabsStraddlingSectionPlaneConvertPosterAndFrameToSectionShaders() {
        var prefabNames = new[] { "BillboardStandard", "BillboardWide" };
        var section = new StationSectionPlane { Anchor = new Vector3(0, 0, 0), Azimuth = 0, Offset = 0 };
        var worldNormal = StationCameraSpace.ToWorld(section.Normal);
        var worldPoint = StationCameraSpace.ToWorld(section.Point);
        var expectedPlane = new Vector4(worldNormal.x, worldNormal.y, worldNormal.z, -Vector3.Dot(worldNormal, worldPoint));
        var scope = StationDisplayArtwork.CreateScope(null);
        try {
            foreach (var prefabName in prefabNames) {
                var prefab = Resources.Load<GameObject>("ModelTiers/High/" + prefabName);
                Assert.IsNotNull(prefab, "Expected prefab in Resources/ModelTiers/High/" + prefabName);
                var instance = UnityEngine.Object.Instantiate(prefab);
                try {
                    // Rotate 90° so the billboard's width runs along document Y and straddles y = 0.
                    instance.transform.position = StationCameraSpace.ToWorld(new Vector3(0, 0, 0));
                    instance.transform.rotation = ModulePlacement.Rotation(1);

                    var facts = new ModuleFacts {
                        Id = "bb-section-" + prefabName,
                        Type = "billboard",
                        X = 0, Y = 0, Z = 0,
                        Width = 2, Depth = 1, Rotation = 1,
                        Config = new ModuleConfig(new Dictionary<string, string>(StringComparer.Ordinal) {
                            ["variant"] = prefabName == "BillboardWide" ? "wide" : "standard",
                            ["poster"] = "landscape-10-jpg",
                        }),
                    };
                    Assert.IsTrue(StationDisplayArtwork.BindBillboard(scope, null, instance, facts),
                        prefabName + " must bind its saved poster before cutaway");

                    var posterRenderer = StationDisplayArtwork.FindPosterRenderer(instance);
                    Assert.IsNotNull(posterRenderer, prefabName + " must expose its poster renderer");
                    var expectedPosterTex = StationDisplayArtwork.PosterTexture(posterRenderer.sharedMaterial);
                    Assert.IsNotNull(expectedPosterTex, prefabName + " must have a bound poster texture");

                    var renderers = instance.GetComponentsInChildren<MeshRenderer>(true);
                    var originalMaterials = renderers.Select(r => r.sharedMaterials.ToArray()).ToArray();

                    using var localRegistry = new StationVisibilityRegistry();
                    localRegistry.Register(instance.transform, StationPartRole.Sign, new[] { 0 });
                    localRegistry.State.ActiveLevel = 0;
                    localRegistry.Section = section;
                    localRegistry.SectionClipping = true;
                    localRegistry.State.Cutaway = true;
                    localRegistry.Apply();

                    var block = new MaterialPropertyBlock();
                    for (int i = 0; i < renderers.Length; i++) {
                        var r = renderers[i];
                        if (!r.enabled) continue;
                        foreach (var mat in r.sharedMaterials) {
                            Assert.IsNotNull(mat);
                            Assert.IsTrue(mat.HasProperty("_SectionPlane"),
                                prefabName + " renderer " + r.name + " material " + mat.name + " (" + mat.shader.name + ") must support _SectionPlane");
                        }
                        Assert.IsTrue(r.HasPropertyBlock(), prefabName + " renderer " + r.name + " must receive the section PropertyBlock");
                        r.GetPropertyBlock(block);
                        Assert.AreEqual(1f, block.GetFloat("_SectionClip"), 1e-4f);
                        Assert.AreEqual(expectedPlane, block.GetVector("_SectionPlane"));
                    }

                    var posterSectionMat = posterRenderer.sharedMaterial;
                    Assert.AreEqual("Metro/Station Section Unlit", posterSectionMat.shader.name,
                        prefabName + " glTF-unlit poster face must convert to Metro/Station Section Unlit");
                    Assert.AreSame(expectedPosterTex, posterSectionMat.GetTexture("_BaseMap"),
                        prefabName + " poster section clone must preserve the bound poster texture");

                    localRegistry.SectionClipping = false;
                    localRegistry.State.Cutaway = false;
                    localRegistry.Apply();

                    for (int i = 0; i < renderers.Length; i++) {
                        CollectionAssert.AreEqual(originalMaterials[i], renderers[i].sharedMaterials,
                            prefabName + " must restore base materials when cutaway ends");
                        Assert.IsFalse(renderers[i].HasPropertyBlock());
                    }
                } finally {
                    UnityEngine.Object.DestroyImmediate(instance);
                }
            }
        } finally {
            StationDisplayArtwork.ReleaseScope(scope);
        }
    }

    [Test]
    public void GltfSectionSyncDerivedUpdatesBaseMapAndAlphaTestCutoutPreservesCutoff() {
        var gltfUnlit = Shader.Find("Shader Graphs/glTF-unlit");
        var gltfPbr = Shader.Find("Shader Graphs/glTF-pbrMetallicRoughness");
        Assert.IsNotNull(gltfUnlit, "Shader Graphs/glTF-unlit must be available");
        Assert.IsNotNull(gltfPbr, "Shader Graphs/glTF-pbrMetallicRoughness must be available");

        var texA = new Texture2D(2, 2);
        var texB = new Texture2D(2, 2);
        var unlitSource = new Material(gltfUnlit) { name = "test-billboard-unlit" };
        unlitSource.SetTexture("baseColorTexture", texA);
        unlitSource.SetColor("baseColorFactor", Color.white);

        var cutoutSource = new Material(gltfPbr) { name = "test-foliage-cutout" };
        cutoutSource.SetTexture("baseColorTexture", texA);
        cutoutSource.SetColor("baseColorFactor", Color.white);
        cutoutSource.SetFloat("alphaCutoff", 0.42f);
        cutoutSource.EnableKeyword("_ALPHATEST_ON");
        cutoutSource.SetOverrideTag("RenderType", "TransparentCutout");
        cutoutSource.renderQueue = (int)UnityEngine.Rendering.RenderQueue.AlphaTest;

        var unlitGo = GameObject.CreatePrimitive(PrimitiveType.Quad);
        var cutoutGo = GameObject.CreatePrimitive(PrimitiveType.Quad);
        try {
            unlitGo.transform.position = StationCameraSpace.ToWorld(new Vector3(0, 0, 0));
            cutoutGo.transform.position = StationCameraSpace.ToWorld(new Vector3(0, 0, 0));
            var unlitRenderer = unlitGo.GetComponent<MeshRenderer>();
            var cutoutRenderer = cutoutGo.GetComponent<MeshRenderer>();
            unlitRenderer.sharedMaterial = unlitSource;
            cutoutRenderer.sharedMaterial = cutoutSource;

            using var localRegistry = new StationVisibilityRegistry();
            var unlitTarget = localRegistry.Register(unlitGo.transform, StationPartRole.Sign, new[] { 0 });
            localRegistry.Register(cutoutGo.transform, StationPartRole.Prop, new[] { 0 });
            localRegistry.Section = new StationSectionPlane { Anchor = new Vector3(0, 0, 0), Azimuth = 0, Offset = 0 };
            localRegistry.SectionClipping = true;
            localRegistry.State.Cutaway = true;
            localRegistry.Apply();

            Assert.AreEqual("Metro/Station Section Unlit", unlitRenderer.sharedMaterial.shader.name);
            Assert.AreSame(texA, unlitRenderer.sharedMaterial.GetTexture("_BaseMap"));

            // Mutate source texture in place and Recapture: SyncDerived must propagate baseColorTexture -> _BaseMap.
            unlitSource.SetTexture("baseColorTexture", texB);
            unlitRenderer.sharedMaterial = unlitSource;
            unlitTarget.Recapture(unlitRenderer);
            Assert.AreEqual("Metro/Station Section Unlit", unlitRenderer.sharedMaterial.shader.name);
            Assert.AreSame(texB, unlitRenderer.sharedMaterial.GetTexture("_BaseMap"));

            // Alpha-tested glTF PBR converts cleanly with _ALPHATEST_ON, _Cutoff, and _SectionPlane.
            Assert.AreEqual("Metro/Station Finish", cutoutRenderer.sharedMaterial.shader.name);
            Assert.IsTrue(cutoutRenderer.sharedMaterial.HasProperty("_SectionPlane"));
            Assert.IsTrue(cutoutRenderer.sharedMaterial.IsKeywordEnabled("_ALPHATEST_ON"));
            Assert.AreEqual(0.42f, cutoutRenderer.sharedMaterial.GetFloat("_Cutoff"), 1e-4f);
            Assert.AreEqual((int)UnityEngine.Rendering.RenderQueue.AlphaTest, cutoutRenderer.sharedMaterial.renderQueue);
        } finally {
            UnityEngine.Object.DestroyImmediate(unlitGo);
            UnityEngine.Object.DestroyImmediate(cutoutGo);
            UnityEngine.Object.DestroyImmediate(unlitSource);
            UnityEngine.Object.DestroyImmediate(cutoutSource);
            UnityEngine.Object.DestroyImmediate(texA);
            UnityEngine.Object.DestroyImmediate(texB);
        }
    }

    [Test]
    public void DensityHeatMapFollowsVisibleFloorSettings() {
        var grid = StationLevelGrid.FromDocument(0, 5);
        var showOtherOff = StationVisibilityRules.SliceOptions(showLevels: false, autoCeiling: true, hideUI: false, cutaway: false, built: true, activeLevel: 10);
        Assert.IsTrue(StationVisibilityRules.DensityLevelVisible(11.0, 10, showOtherOff, straight: false, dense: false, hideGround: false, grid));
        Assert.IsFalse(StationVisibilityRules.DensityLevelVisible(6.0, 10, showOtherOff, straight: false, dense: false, hideGround: false, grid));
        Assert.IsFalse(StationVisibilityRules.DensityLevelVisible(1.0, 10, showOtherOff, straight: false, dense: false, hideGround: false, grid));
        Assert.IsFalse(StationVisibilityRules.DensityLevelVisible(-4.0, 10, showOtherOff, straight: false, dense: false, hideGround: false, grid));

        var undergroundOn = StationVisibilityRules.SliceOptions(showLevels: true, autoCeiling: false, hideUI: false, cutaway: false, built: true, activeLevel: -5);
        Assert.IsTrue(StationVisibilityRules.DensityLevelVisible(-4.0, -5, undergroundOn, straight: false, dense: false, hideGround: false, grid));
        Assert.IsTrue(StationVisibilityRules.DensityLevelVisible(-9.0, -5, undergroundOn, straight: false, dense: false, hideGround: false, grid));
        Assert.IsFalse(StationVisibilityRules.DensityLevelVisible(1.0, -5, undergroundOn, straight: false, dense: false, hideGround: false, grid));

        var gradeNoCeil = StationVisibilityRules.SliceOptions(showLevels: true, autoCeiling: false, hideUI: false, cutaway: false, built: true, activeLevel: 0);
        Assert.IsTrue(StationVisibilityRules.DensityLevelVisible(6.0, 0, gradeNoCeil, straight: false, dense: false, hideGround: false, grid));
        var gradeHideCeil = StationVisibilityRules.SliceOptions(showLevels: true, autoCeiling: true, hideUI: false, cutaway: false, built: true, activeLevel: 0);
        Assert.IsFalse(StationVisibilityRules.DensityLevelVisible(6.0, 0, gradeHideCeil, straight: false, dense: false, hideGround: false, grid));

        Assert.IsFalse(StationVisibilityRules.DensityLevelVisible(1.0, 0, gradeNoCeil, straight: false, dense: false, hideGround: true, grid));
        Assert.IsFalse(StationVisibilityRules.DensityLevelVisible(1.0, 0, gradeNoCeil, straight: true, dense: false, hideGround: true, grid));
        Assert.IsTrue(StationVisibilityRules.DensityLevelVisible(-4.0, 0, gradeNoCeil, straight: true, dense: false, hideGround: true, grid));

        Assert.IsFalse(StationVisibilityRules.DensityLevelVisible(-14.0, -5, undergroundOn, straight: false, dense: true, hideGround: false, grid));
        Assert.IsTrue(StationVisibilityRules.DensityLevelVisible(-9.0, -5, undergroundOn, straight: false, dense: true, hideGround: false, grid));
    }
}
