using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Guards Unity's procedural 3D grass layer (<see cref="StationLawnGrass"/>,
    /// <c>Resources/StationGrass.shader</c>, and <see cref="StationSurfaceModuleRenderer"/>
    /// grass batching across full builds and local deltas).
    /// </summary>
    public sealed class StationLawnGrassTests {
        static readonly string[] AllVariants = {
            "", "striped", "clover", "meadow", "dry", "stepping-stone", "grass-paver",
        };

        [TearDown]
        public void TearDown() {
            StationLawnGrass.DisposeShared();
        }

        [Test]
        public void GrassShaderLoadsAndDeclaresSectionPlaneProperty() {
            var shader = StationLawnGrass.FindShader();
            Assert.IsNotNull(shader, "Resources/StationGrass.shader must resolve");
            Assert.AreEqual(StationLawnGrass.ShaderName, shader.name);
            var mat = StationLawnGrass.SharedMaterial();
            Assert.IsNotNull(mat, "Shared grass material must instantiate");
            Assert.IsTrue(mat.enableInstancing, "3D grass material must enable GPU instancing");
            Assert.IsTrue(mat.HasProperty("_SectionPlane"), "3D grass shader must participate in cutaway clipping");
            Assert.IsTrue(mat.HasProperty("_SectionClip"), "3D grass shader must expose _SectionClip");
            var shaderErrors = ShaderUtil.GetShaderMessages(shader)
                .Where(m => m.severity == UnityEditor.Rendering.ShaderCompilerMessageSeverity.Error)
                .Select(m => m.message + " (line " + m.line + ")")
                .ToArray();
            Assert.IsEmpty(shaderErrors, "StationGrass.shader must compile with zero errors: " + string.Join("; ", shaderErrors));
        }

        [Test]
        public void EveryLawnVariantProducesValidCloseAndMidLodMeshesWithinTileBounds() {
            var closeTriCounts = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var variant in AllVariants) {
                var (close, mid) = StationLawnGrass.GetMeshes(variant);
                Assert.IsNotNull(close, variant + " close mesh");
                Assert.IsNotNull(mid, variant + " mid mesh");
                int closeTris = close.triangles.Length / 3;
                int midTris = mid.triangles.Length / 3;
                Assert.Greater(closeTris, 120, variant + " close mesh should carry dense 3D grass blades");
                Assert.Greater(midTris, 20, variant + " mid mesh should carry simplified 3D grass blades");
                Assert.Less(midTris * 3, closeTris, variant + " mid LOD must significantly reduce triangle count");
                closeTriCounts[variant] = closeTris;

                foreach (var mesh in new[] { close, mid }) {
                    var verts = mesh.vertices;
                    var uvs = new List<Vector3>();
                    var roots = new List<Vector2>();
                    mesh.GetUVs(0, uvs);
                    mesh.GetUVs(1, roots);
                    Assert.AreEqual(verts.Length, uvs.Count, variant + " UV0 count matches vertex count");
                    Assert.AreEqual(verts.Length, roots.Count, variant + " UV1 rootXZ count matches vertex count");
                    if (mesh == close) {
                        Assert.IsTrue(uvs.Any(uv => uv.x == 0.5f && uv.y == 0.52f),
                            variant + " close blades must have a raised midrib");
                    }
                    for (int i = 0; i < verts.Length; i++) {
                        var v = verts[i];
                        Assert.GreaterOrEqual(v.x, -0.501f, variant + " X >= -0.5");
                        Assert.LessOrEqual(v.x, 0.501f, variant + " X <= 0.5");
                        Assert.GreaterOrEqual(v.z, -0.501f, variant + " Z >= -0.5");
                        Assert.LessOrEqual(v.z, 0.501f, variant + " Z <= 0.5");
                        Assert.GreaterOrEqual(v.y, -0.001f, variant + " Y >= 0");
                        Assert.LessOrEqual(v.y * 1.16f, StationLawnGrass.MaxRenderedHeight,
                            variant + " blade height scaled by the shader must fit the batch culling bounds");
                    }
                }
            }
            Assert.Greater(closeTriCounts["meadow"], closeTriCounts[""], "meadow adds 3D wildflower blossoms");
        }

        [Test]
        public void SteppingStoneExcludesGranitePadsAndGrassPaverStaysInsidePockets() {
            var (stoneClose, stoneMid) = StationLawnGrass.GetMeshes("stepping-stone");
            foreach (var mesh in new[] { stoneClose, stoneMid }) {
                foreach (var vertex in mesh.vertices) {
                    Assert.IsFalse(StationLawnGrass.IsInsideSteppingStone(vertex.x, vertex.z, 0.007f),
                        $"stepping-stone blade at {vertex} must clear granite flagstones even in the wind");
                }
            }

            var (paverClose, paverMid) = StationLawnGrass.GetMeshes("grass-paver");
            foreach (var mesh in new[] { paverClose, paverMid }) {
                foreach (var vertex in mesh.vertices) {
                    Assert.IsTrue(StationLawnGrass.IsInsideGrassPaverPocket(vertex.x, vertex.z, 0.113f),
                        $"grass-paver blade at {vertex} must stay inside the concrete pocket");
                }
            }

            var (meadowClose, _) = StationLawnGrass.GetMeshes("meadow");
            var colors = meadowClose.colors;
            Assert.IsTrue(colors.Any(c => c.a > 0.9f), "meadow mesh must tag 3D wildflower petals with alpha=1");
        }

        [Test]
        public void GrassRootOffsetFollowsRaisedAndFlushSlabHeights() {
            Assert.AreEqual(0.098f, StationLawnGrass.GrassRootOffsetY(flat: false, ""), 1e-5f);
            Assert.AreEqual(0.002f, StationLawnGrass.GrassRootOffsetY(flat: true, ""), 1e-5f);
            Assert.AreEqual(0.088f, StationLawnGrass.GrassRootOffsetY(flat: false, "stepping-stone"), 1e-5f);
            Assert.AreEqual(0.090f, StationLawnGrass.GrassRootOffsetY(flat: false, "grass-paver"), 1e-5f);
            Assert.AreEqual(0.002f, StationLawnGrass.GrassRootOffsetY(flat: true, "stepping-stone"), 1e-5f);
            Assert.AreEqual(0.002f, StationLawnGrass.GrassRootOffsetY(flat: true, "grass-paver"), 1e-5f);
        }
    }
}
