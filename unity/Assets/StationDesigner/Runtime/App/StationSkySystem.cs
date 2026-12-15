using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.Experimental.Rendering;
using UnityEngine.Rendering;

namespace Metro.App {
    /// <summary>
    /// Presentation background skybox and horizon fog for <c>隐藏界面</c> (<c>hideUi</c>) mode,
    /// ported from <c>game/src/render/scene/systems/SkySystem.ts</c> (GAME-SPEC §11).
    ///
    /// Normal editor mode clears to <see cref="StationRenderRig.VoidColor"/> (or
    /// <see cref="StationRenderRig.StudioVoidColor"/>) with linear void fog (120…320 m).
    /// Enabling <c>hideUi</c> switches the editor camera to the baked procedural cloud
    /// cubemap or the station's selected horizon panorama with matching fog and time-of-day
    /// grading. Scene lighting and environment reflections remain independent.
    /// </summary>
    public sealed class StationSkySystem : IDisposable {
        public const int CubemapSize = 512;
        public const string ShaderResourcePath = "StationSky";
        public const string ShaderName = "Metro/Station Sky";
        public const float MinSkyIntensity = 0.015f;
        public const float MaxSkyIntensity = 1.0f;
        public const double DefaultSimTime = StationClock.ReferenceBootSeconds;
        public const double SimDaySeconds = StationClock.SimDaySeconds;

        public static readonly Color32 HorizonSrgb = new Color32(0xd4, 0xe6, 0xef, 0xff);
        public static readonly Color32 ZenithSrgb = new Color32(0x43, 0x8b, 0xd0, 0xff);
        public static readonly Color32 BelowSrgb = new Color32(0x84, 0x9b, 0xa9, 0xff);
        public static readonly Color32 CloudSrgb = new Color32(0xff, 0xff, 0xff, 0xff);

        static readonly double HorizonLinR = SrgbByteToLinear(0xd4);
        static readonly double HorizonLinG = SrgbByteToLinear(0xe6);
        static readonly double HorizonLinB = SrgbByteToLinear(0xef);

        static readonly double ZenithLinR = SrgbByteToLinear(0x43);
        static readonly double ZenithLinG = SrgbByteToLinear(0x8b);
        static readonly double ZenithLinB = SrgbByteToLinear(0xd0);

        static readonly double BelowLinR = SrgbByteToLinear(0x84);
        static readonly double BelowLinG = SrgbByteToLinear(0x9b);
        static readonly double BelowLinB = SrgbByteToLinear(0xa9);

        public static readonly Color HorizonLinear = new Color(
            (float)HorizonLinR,
            (float)HorizonLinG,
            (float)HorizonLinB,
            1f);

        static readonly CubemapFace[] FaceOrder = {
            CubemapFace.PositiveX,
            CubemapFace.NegativeX,
            CubemapFace.PositiveY,
            CubemapFace.NegativeY,
            CubemapFace.PositiveZ,
            CubemapFace.NegativeZ,
        };

        static Cubemap sharedCubemap;
        static readonly Color PanoramaDayFog = ((Color)new Color32(0x8b, 0x99, 0xa7, 255)).linear;
        static readonly Color PanoramaNightFog = ((Color)new Color32(0x10, 0x19, 0x27, 255)).linear;
        static readonly Color PanoramaTwilightFog = ((Color)new Color32(0x92, 0x7f, 0x79, 255)).linear;

        Material skyMaterial;
        Camera boundCamera;
        Color voidColor = StationRenderRig.VoidColor;
        string theme = "blueprint";
        bool hasExplicitVoidColor;
        bool shown;
        string style = StationSkyStyles.Clouds;
        string appliedStyle;
        const float PhotoDepth = 440f;
        Texture2D panorama;
        Texture2D roofline;

        [Serializable]
        sealed class RoofProfile { public int[] rows = null; }

        Texture2D Roofline() {
            if (roofline != null) return roofline;
            var data = Resources.Load<TextAsset>("SkyPanoramas/CbdRoofline");
            var rows = JsonUtility.FromJson<RoofProfile>(data.text).rows;
            roofline = new Texture2D(rows.Length, 1, TextureFormat.R8, false, true) {
                wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Bilinear
            };
            roofline.LoadRawTextureData(Array.ConvertAll(rows, row => (byte)row));
            roofline.Apply(false, true);
            return roofline;
        }

        static int StripStart(string name) => name == StationSkyStyles.Cbd ? 2 : name == StationSkyStyles.Apartments ? 1 : 0;
        readonly PanoramaDetail detail = new PanoramaDetail();
        double hour = TimeOfDayOf(DefaultSimTime) / 3600.0;
        double appliedHour = double.NaN;
        float intensity = SkyIntensity(DefaultSimTime);
        float appliedIntensity = float.NaN;

        public bool Shown => shown;
        public float Intensity => intensity;
        public float AppliedIntensity => appliedIntensity;
        public Color VoidColor => voidColor;
        public string Theme => theme;
        public Material Material => skyMaterial;

        /// <summary>Seconds since midnight wrapped into <c>[0, 86400)</c>, preserving fractional seconds.</summary>
        public static double TimeOfDayOf(double simTime) {
            if (double.IsNaN(simTime) || double.IsInfinity(simTime)) simTime = DefaultSimTime;
            return ((simTime % SimDaySeconds) + SimDaySeconds) % SimDaySeconds;
        }

        /// <summary>Local sunrise (05:00–07:00) and sunset (17:00–19:00) sky multiplier, ported from <c>skyIntensity</c>.</summary>
        public static float SkyIntensity(double simTime) {
            return Mathf.Lerp(MinSkyIntensity, MaxSkyIntensity, OutdoorDaylight(simTime));
        }

        public static float OutdoorDaylight(double simTime) {
            double hour = TimeOfDayOf(simTime) / 3600.0;
            return (float)(Smooth(5.0, 7.0, hour) * (1.0 - Smooth(17.0, 19.0, hour)));
        }

        /// <summary>
        /// The <see cref="RenderSettings.fogColor"/> value that uploads <c>HorizonLinear * intensity</c>
        /// into URP's linear <c>unity_FogColor</c>, matching the skybox horizon with no gamma seam.
        /// </summary>
        public static Color HorizonFogColor(float skyIntensity) {
            float clamped = Mathf.Clamp(skyIntensity, 0f, 2f);
            var linear = new Color(
                HorizonLinear.r * clamped,
                HorizonLinear.g * clamped,
                HorizonLinear.b * clamped,
                1f);
            return QualitySettings.activeColorSpace == ColorSpace.Linear ? linear.gamma : linear;
        }

        /// <summary>Evaluate the unscaled (<c>intensity = 1</c>) sRGB sky texel for a document-space ray direction.</summary>
        public static Color32 EvaluateDocumentDirectionSrgb(Vector3 documentDirection) =>
            EvaluateWorldDirectionSrgb(StationCoordinates.Direction(documentDirection));

        /// <summary>Evaluate the unscaled (<c>intensity = 1</c>) sRGB sky texel for a Unity world-space ray direction.</summary>
        public static Color32 EvaluateWorldDirectionSrgb(Vector3 worldDirection) {
            if (worldDirection.sqrMagnitude < 1e-12f) worldDirection = Vector3.up;
            return EvaluateWorldDirectionSrgb(worldDirection.x, worldDirection.y, worldDirection.z, null);
        }

        public static Shader FindShader() =>
            Resources.Load<Shader>(ShaderResourcePath) ?? Shader.Find(ShaderName);

        public static Cubemap SharedCubemap() {
            if (sharedCubemap == null) sharedCubemap = CreateSkyCubemap();
            return sharedCubemap;
        }

        // Keep the lighting phases synchronized with SkySystem.ts.
        static Vector4 PanoramaLighting(double hour) {
            double day = Smooth(5.05, 7.05, hour) * (1 - Smooth(16.95, 18.95, hour));
            double morning = Smooth(4.85, 5.65, hour) * (1 - Smooth(6.45, 7.55, hour));
            double evening = Smooth(16.45, 17.55, hour) * (1 - Smooth(18.35, 19.50, hour));
            double lamps = 1 - Smooth(0.10, 0.63, day);
            return new Vector4((float)day, (float)Math.Max(morning, evening), hour < 12 ? 1 : -1, (float)lamps);
        }

        Vector4 groundWindow;
        bool hasGroundWindow;
        public bool ExtendGround { get; set; }

        public void SetGroundWindow(Metro.Build.StationIndex index) {
            hasGroundWindow = index != null;
            if (!hasGroundWindow) return;
            index.GetPaddedGroundWindow(Metro.Build.StationIndex.DefaultGroundMargin,
                out int x0, out int y0, out int x1, out int y1);
            groundWindow = new Vector4(x0, y0, x1 + 1f, y1 + 1f);
        }

        public void SetStyle(string value) => style = StationSkyStyles.Normalize(value);

        public void SetSimTime(double simTime) {
            hour = TimeOfDayOf(simTime) / 3600.0;
            intensity = SkyIntensity(simTime);
        }

        public void SetVoidColor(Color color) {
            voidColor = color;
            hasExplicitVoidColor = true;
            if (!shown && boundCamera != null) {
                boundCamera.backgroundColor = voidColor;
                if (RenderSettings.fog) RenderSettings.fogColor = voidColor.linear;
            }
        }

        public void SetTheme(string nextTheme) {
            theme = StationViewCommandApplier.NormalizeTheme(nextTheme);
            SetVoidColor(string.Equals(theme, "studio", StringComparison.OrdinalIgnoreCase)
                ? StationRenderRig.StudioVoidColor
                : StationRenderRig.VoidColor);
        }

        /// <summary>
        /// Apply or remove the skybox and horizon fog on <paramref name="camera"/>.
        /// When <paramref name="hideUi"/> has never been enabled and <paramref name="force"/> is false,
        /// leaving <paramref name="hideUi"/> false is a no-op so custom test clear colours stay untouched.
        /// </summary>
        public void Update(Camera camera, bool hideUi, bool force = false) {
            if (camera == null) return;

            if (!hideUi && !shown && !force) {
                boundCamera = camera;
                if (hasExplicitVoidColor) {
                    camera.backgroundColor = voidColor;
                    if (RenderSettings.fog) RenderSettings.fogColor = voidColor.linear;
                }
                return;
            }

            bool cameraChanged = !ReferenceEquals(boundCamera, camera);
            bool timeChanged = style != StationSkyStyles.Clouds && hour != appliedHour;
            if (!force && !cameraChanged && hideUi == shown && style == appliedStyle &&
                !timeChanged && Mathf.Abs(intensity - appliedIntensity) <= 1e-6f) {
                if (hideUi && panorama != null) UpdatePanoramaCamera(skyMaterial, camera);
                return;
            }

            if (boundCamera != null && !ReferenceEquals(boundCamera, camera) && shown) {
                RestoreVoidOnCamera(boundCamera);
            }

            boundCamera = camera;
            shown = hideUi;
            appliedIntensity = intensity;
            appliedHour = hour;

            if (hideUi) {
                if (style != appliedStyle) {
                    panorama = style == StationSkyStyles.Clouds ? null : Resources.Load<Texture2D>("SkyPanoramas/" + style);
                    appliedStyle = style;
                }
                Color fog = HorizonFogColor(intensity);
                var mat = EnsureMaterial();
                if (mat != null) {
                    mat.SetTexture("_SkyMap", SharedCubemap());
                    mat.SetFloat("_HasPanorama", panorama != null ? 1f : 0f);
                    if (panorama != null) {
                        var lighting = PanoramaLighting(hour);
                        var haze = Color.Lerp(PanoramaNightFog, PanoramaDayFog, lighting.x);
                        haze = Color.Lerp(haze, PanoramaTwilightFog, lighting.y * 0.46f);
                        mat.SetTexture("_Panorama", panorama);
                        int first = StripStart(style);
                        mat.SetVector("_Strip", new Vector4(first / 8f, (8 - first * 2) / 8f,
                            first == 2 ? 1.75f : first == 1 ? 1.4f : 1f, PhotoDepth));
                        if (first == 2) mat.SetTexture("_Roofline", Roofline());
                        mat.SetFloat("_PanoramaCity", style == StationSkyStyles.Trees ? 0f : style == StationSkyStyles.Apartments ? 2f : 1f);
                        mat.SetFloat("_PanoramaGrade", style == StationSkyStyles.Trees ? 0.400f : style == StationSkyStyles.Apartments ? 0.410f : 0.427f);
                        mat.SetVector("_PanoramaLighting", lighting);
                        mat.SetVector("_PanoramaFog", new Vector4(haze.r, haze.g, haze.b, 1));
                        fog = QualitySettings.activeColorSpace == ColorSpace.Linear ? haze.gamma : haze;
                    } else {
                        detail.Clear(mat);
                        mat.SetTexture("_Panorama", null);
                        mat.SetFloat("_Intensity", intensity);
                    }
                    var skybox = camera.GetComponent<Skybox>();
                    if (skybox == null) skybox = camera.gameObject.AddComponent<Skybox>();
                    skybox.material = mat;
                    skybox.enabled = true;
                    camera.clearFlags = CameraClearFlags.Skybox;
                    if (panorama != null) UpdatePanoramaCamera(mat, camera);
                }
                RenderSettings.reflectionIntensity = 0f;
                RenderSettings.fog = true;
                RenderSettings.fogMode = FogMode.Linear;
                RenderSettings.fogStartDistance = StationRenderRig.FogStart;
                RenderSettings.fogEndDistance = panorama != null ? PhotoDepth : StationRenderRig.FogEnd;
                RenderSettings.fogColor = fog;
            } else {
                detail.Clear(skyMaterial);
                RestoreVoidOnCamera(camera);
                RenderSettings.reflectionIntensity = 0f;
                RenderSettings.fog = true;
                RenderSettings.fogMode = FogMode.Linear;
                RenderSettings.fogStartDistance = StationRenderRig.FogStart;
                RenderSettings.fogEndDistance = StationRenderRig.FogEnd;
                RenderSettings.fogColor = voidColor.linear;
            }
        }

        void UpdatePanoramaCamera(Material material, Camera camera) {
            if (material == null) return;
            bool extendGround = ExtendGround && hasGroundWindow;
            material.SetFloat("_ExtendGround", extendGround ? 1f : 0f);
            material.SetVector("_GroundWindow", groundWindow);
            var view = camera.transform;
            var forward = view.forward;
            camera.clearFlags = CameraClearFlags.Skybox;
            material.SetVector("_PanoramaOrthoForward", new Vector4(forward.x, forward.y, forward.z, camera.orthographic ? 1f : 0f));
            if (camera.orthographic) {
                float height = 2f * camera.orthographicSize;
                var right = view.right * (height * camera.aspect);
                var up = view.up * height;
                material.SetVector("_PanoramaOrthoRight", new Vector4(right.x, right.y, right.z, view.position.y));
                material.SetVector("_PanoramaOrthoUp", up);
                float highestRay = view.position.y - 1f + 0.5f * (Mathf.Abs(right.y) + Mathf.Abs(up.y));
                if (!extendGround && forward.y + highestRay / PhotoDepth <= 0f) {
                    // No ray from this view reaches the panorama above grade.
                    var fog = (Color)material.GetVector("_PanoramaFog");
                    camera.backgroundColor = QualitySettings.activeColorSpace == ColorSpace.Linear ? fog.gamma : fog;
                    camera.clearFlags = CameraClearFlags.SolidColor;
                    return;
                }
            }
            detail.Update(material, style, forward);
        }

        public JObject SnapshotJson(Camera camera = null) {
            var cam = camera != null ? camera : boundCamera;
            var shader = skyMaterial != null ? skyMaterial.shader : FindShader();
            return new JObject {
                ["shown"] = shown,
                ["style"] = style,
                ["theme"] = theme,
                ["intensity"] = Math.Round(intensity, 6),
                ["clearFlags"] = cam != null ? cam.clearFlags.ToString() : CameraClearFlags.SolidColor.ToString(),
                ["shaderSupported"] = shader != null && shader.isSupported,
            };
        }

        public void Dispose() {
            if (shown && boundCamera != null) {
                RestoreVoidOnCamera(boundCamera);
            }
            shown = false;
            appliedIntensity = float.NaN;
            appliedStyle = null;
            appliedHour = double.NaN;
            panorama = null;
            boundCamera = null;
            detail.Clear(skyMaterial);
            if (skyMaterial != null) {
                DestroyNow(roofline);
                DestroyNow(skyMaterial);
                skyMaterial = null;
            }
        }

        sealed class PanoramaDetail {
            const int SectorCount = 8;
            const int SlotCount = 3;
            static readonly Dictionary<string, Tile> Loaded = new Dictionary<string, Tile>();
            static readonly int[] TextureIds = {
                Shader.PropertyToID("_Detail0"), Shader.PropertyToID("_Detail1"), Shader.PropertyToID("_Detail2"),
            };
            static readonly int IndicesId = Shader.PropertyToID("_DetailIds");

            sealed class Tile {
                public int Sector;
                public int Users;
                public string Path;
                public ResourceRequest Request;
            }

            readonly Tile[] slots = new Tile[SlotCount];
            readonly Tile[] previousSlots = new Tile[SlotCount];
            readonly Texture2D[] bound = new Texture2D[SlotCount];
            string currentStyle;
            int currentSector = -1;
            Vector4 indices = -Vector4.one;

            public void Update(Material material, string style, Vector3 forward) {
                if (material == null) return;
                int first = StripStart(style);
                int count = SectorCount - 2 * first;
                int sector = Mathf.FloorToInt((Mathf.Atan2(forward.z, forward.x) / (2 * Mathf.PI) + 0.5f) * count) % count;
                bool windowChanged = sector != currentSector || currentStyle != style;
                if (windowChanged) {
                    currentStyle = style;
                    currentSector = sector;
                    for (int i = 0; i < SlotCount; i++) {
                        int nextSector = first + (sector + i + count - 1) % count;
                        previousSlots[i] = slots[i];
                        slots[i] = SystemInfo.maxTextureSize >= 4104 ? Acquire(style, nextSector) : null;
                    }
                }

                bool changed = false;
                for (int i = 0; i < SlotCount; i++) {
                    var tile = slots[i];
                    var texture = tile != null && tile.Request.isDone ? tile.Request.asset as Texture2D : null;
                    if (texture == bound[i]) continue;
                    bound[i] = texture;
                    indices[i] = texture != null ? tile.Sector : -1;
                    material.SetTexture(TextureIds[i], texture);
                    changed = true;
                }
                if (changed) material.SetVector(IndicesId, indices);
                if (windowChanged) {
                    // Retain shared sectors across an orbit step and unbind tiles before unloading them.
                    for (int i = 0; i < SlotCount; i++) {
                        Release(previousSlots[i]);
                        previousSlots[i] = null;
                    }
                }
            }

            public void Clear(Material material) {
                currentStyle = null;
                currentSector = -1;
                indices = -Vector4.one;
                if (material != null) material.SetVector(IndicesId, indices);
                for (int i = 0; i < SlotCount; i++) {
                    if (material != null) material.SetTexture(TextureIds[i], null);
                    bound[i] = null;
                    Release(slots[i]);
                    slots[i] = null;
                }
            }

            static Tile Acquire(string style, int sector) {
                string path = "SkyPanoramas/Detail/" + style + "-" + sector;
                if (!Loaded.TryGetValue(path, out var tile)) {
                    tile = new Tile { Sector = sector, Path = path, Request = Resources.LoadAsync<Texture2D>(path) };
                    Loaded.Add(path, tile);
                }
                tile.Users++;
                return tile;
            }

            static void Release(Tile tile) {
                if (tile == null || --tile.Users != 0) return;
                if (tile.Request.isDone) FreeIfUnused(tile);
                else tile.Request.completed += _ => FreeIfUnused(tile);
            }

            static void FreeIfUnused(Tile tile) {
                if (tile.Users != 0 || !Loaded.TryGetValue(tile.Path, out var current) || current != tile) return;
                Loaded.Remove(tile.Path);
                if (tile.Request.asset != null) Resources.UnloadAsset(tile.Request.asset);
            }
        }

        void RestoreVoidOnCamera(Camera camera) {
            if (!camera) return;
            if (camera.TryGetComponent<Skybox>(out var skybox)) {
                skybox.material = null;
                skybox.enabled = false;
            }
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = voidColor;
        }

        Material EnsureMaterial() {
            if (skyMaterial != null) return skyMaterial;
            var shader = FindShader();
            if (shader == null) return null;
            skyMaterial = new Material(shader) {
                name = "Station Sky (Runtime)",
            };
            return skyMaterial;
        }

        struct HashSlot {
            public bool Valid;
            public int Ix;
            public int Iy;
            public double Value;
        }

        static Cubemap CreateSkyCubemap() {
            const int size = CubemapSize;
            var cubemap = new Cubemap(size, GraphicsFormat.R8G8B8A8_SRGB, TextureCreationFlags.None) {
                name = "StationSkyCubemap",
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
            };
            var pixels = new Color32[size * size];
            var hashCache = new HashSlot[8192];

            for (int face = 0; face < 6; face++) {
                for (int row = 0; row < size; row++) {
                    double v = 1.0 - 2.0 * (row + 0.5) / size;
                    int rowOffset = row * size;
                    for (int col = 0; col < size; col++) {
                        double u = 2.0 * (col + 0.5) / size - 1.0;
                        double wx, wy, wz;
                        switch (face) {
                            case 0: wx = 1.0; wy = v; wz = -u; break;
                            case 1: wx = -1.0; wy = v; wz = u; break;
                            case 2: wx = u; wy = 1.0; wz = -v; break;
                            case 3: wx = u; wy = -1.0; wz = v; break;
                            case 4: wx = u; wy = v; wz = 1.0; break;
                            default: wx = -u; wy = v; wz = -1.0; break;
                        }
                        pixels[rowOffset + col] = EvaluateWorldDirectionSrgb(wx, wy, wz, hashCache);
                    }
                }
                cubemap.SetPixelData(pixels, 0, FaceOrder[face]);
            }

            cubemap.Apply(updateMipmaps: false, makeNoLongerReadable: true);
            return cubemap;
        }

        static Color32 EvaluateWorldDirectionSrgb(double wx, double wy, double wz, HashSlot[] hashCache) {
            double invLen = 1.0 / Math.Sqrt(wx * wx + wy * wy + wz * wz);
            // Document direction is (wx, wz, wy); Three.js WebGLBackground premultiplies CubeTexture
            // lookup by diag(-1, 1, 1), sampling SkySystem.ts at (-doc.x, doc.y, doc.z) = (-wx, wz, wy).
            double dirX = -wx * invLen;
            double dirY = wz * invLen;
            double height = wy * invLen;

            double tHeight = Math.Pow(Math.Abs(height), 0.55);
            double targetR = height >= 0.0 ? ZenithLinR : BelowLinR;
            double targetG = height >= 0.0 ? ZenithLinG : BelowLinG;
            double targetB = height >= 0.0 ? ZenithLinB : BelowLinB;

            double r = Lerp(HorizonLinR, targetR, tHeight);
            double g = Lerp(HorizonLinG, targetG, tHeight);
            double b = Lerp(HorizonLinB, targetB, tHeight);

            if (height > 0.0) {
                double proj = 2.8 / (height + 0.16);
                double cx = dirX * proj + 12.0;
                double cy = dirY * proj + 7.0;
                double field = CloudField(cx, cy, hashCache);
                double cover = Smooth(0.49, 0.7, field) * Smooth(0.01, 0.18, height);
                double shade = Smooth(0.48, 0.8, field);
                double cloudMix = cover * (0.72 + 0.28 * shade);
                r = Lerp(r, 1.0, cloudMix);
                g = Lerp(g, 1.0, cloudMix);
                b = Lerp(b, 1.0, cloudMix);
            }

            return new Color32(
                LinearToSrgbByte(r),
                LinearToSrgbByte(g),
                LinearToSrgbByte(b),
                255);
        }

        static double CloudField(double x, double y, HashSlot[] cache) =>
            Noise(x, y, cache) * 0.55 +
            Noise(x * 2.03 + 17.0, y * 2.03, cache) * 0.25 +
            Noise(x * 4.07, y * 4.07 + 31.0, cache) * 0.13 +
            Noise(x * 8.11, y * 8.11, cache) * 0.07;

        static double Noise(double x, double y, HashSlot[] cache) {
            int ix = (int)Math.Floor(x);
            int iy = (int)Math.Floor(y);
            double u = Smooth01(x - ix);
            double v = Smooth01(y - iy);
            double h00 = Hash(ix, iy, cache);
            double h10 = Hash(ix + 1, iy, cache);
            double h01 = Hash(ix, iy + 1, cache);
            double h11 = Hash(ix + 1, iy + 1, cache);
            return Lerp(Lerp(h00, h10, u), Lerp(h01, h11, u), v);
        }

        static double Hash(int ix, int iy, HashSlot[] cache) {
            if (cache != null) {
                int slot = ((ix * 73856093) ^ (iy * 19349663)) & 8191;
                ref var entry = ref cache[slot];
                if (entry.Valid && entry.Ix == ix && entry.Iy == iy) return entry.Value;
                double computed = HashUncached(ix, iy);
                entry.Valid = true;
                entry.Ix = ix;
                entry.Iy = iy;
                entry.Value = computed;
                return computed;
            }
            return HashUncached(ix, iy);
        }

        static double HashUncached(int ix, int iy) {
            double n = Math.Sin((double)ix * 127.1 + (double)iy * 311.7) * 43758.5453;
            return n - Math.Floor(n);
        }

        static double Smooth(double a, double b, double value) {
            double t = Clamp01((value - a) / (b - a));
            return t * t * (3.0 - 2.0 * t);
        }

        static double Smooth01(double value) {
            double t = Clamp01(value);
            return t * t * (3.0 - 2.0 * t);
        }

        static double Lerp(double a, double b, double t) => a + (b - a) * t;

        static double Clamp01(double v) => v < 0.0 ? 0.0 : (v > 1.0 ? 1.0 : v);

        static double SrgbByteToLinear(int byteValue) {
            double c = byteValue / 255.0;
            return c <= 0.04045 ? c * 0.0773993808 : Math.Pow(c * 0.9478672986 + 0.0521327014, 2.4);
        }

        static byte LinearToSrgbByte(double linear) {
            double c = Clamp01(linear);
            double srgb = c <= 0.0031308 ? c * 12.92 : Math.Pow(c, 0.41666) * 1.055 - 0.055;
            int rounded = (int)Math.Round(Clamp01(srgb) * 255.0, MidpointRounding.AwayFromZero);
            return (byte)(rounded < 0 ? 0 : (rounded > 255 ? 255 : rounded));
        }

        static void DestroyNow(UnityEngine.Object value) {
            if (!value) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(value);
            else UnityEngine.Object.DestroyImmediate(value);
        }
    }
}
