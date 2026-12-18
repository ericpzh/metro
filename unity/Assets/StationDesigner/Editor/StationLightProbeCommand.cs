using System;
using System.Globalization;
using System.IO;
using Metro.App;
using Newtonsoft.Json.Linq;
using Unity.Pipeline.Commands;
using UnityEngine;

namespace Metro.Editor {
    /// <summary>
    /// Live-Editor lighting probe: renders the same camera pose at a requested outdoor daylight
    /// level (1 = noon, 0 = midnight) straight into a PNG, so day/night room brightness can be
    /// compared without waiting on the simulation clock.
    /// </summary>
    public static class StationLightProbeCommand {
        const string Group = "metro";

        static Camera FindViewCamera() {
            Camera best = null;
            foreach (var cam in Camera.allCameras) {
                if (cam == null || !cam.enabled || cam.targetTexture != null) continue;
                if (best == null || cam.depth > best.depth) best = cam;
            }
            return best;
        }

        static void Send(StationGameHost host, string key, JToken value) {
            var envelope = new JObject {
                ["schemaVersion"] = StationCommandRouter.SchemaVersion,
                ["id"] = "light-probe-" + key,
                ["sessionId"] = "light-probe",
                ["type"] = "view.set",
                ["payload"] = new JObject { ["key"] = key, ["value"] = value },
            };
            host.SendForTest(envelope.ToString(Newtonsoft.Json.Formatting.None));
        }

        static Vector3 Parse(string text, Vector3 fallback) {
            if (string.IsNullOrEmpty(text)) return fallback;
            var p = text.Split(',');
            if (p.Length != 3) return fallback;
            return new Vector3(
                float.Parse(p[0], CultureInfo.InvariantCulture),
                float.Parse(p[1], CultureInfo.InvariantCulture),
                float.Parse(p[2], CultureInfo.InvariantCulture));
        }

        [CliGroupCommand(Group,
            "Render the view camera at a given world pose for daylight levels (comma list, 1 = noon, 0 = midnight) and save PNGs as <prefix>-d<level>.png. Reports mean luminance per image.",
            Effect = CommandEffect.Destructive, Tags = new[] { "tests" })]
        internal static ExitCode StationLightProbe(
            CommandContext cmd,
            [CliArg("position", "Camera world position x,y,z; empty keeps the current pose.")] string position = "",
            [CliArg("target", "World point to look at x,y,z; empty keeps the current rotation.")] string target = "",
            [CliArg("daylights", "Comma list of daylight levels to render.")] string daylights = "1,0",
            [CliArg("output-prefix", "Path prefix for the PNGs.")] string outputPrefix = ".preview/light-probe",
            [CliArg("level", "Active storey in metres (e.g. -10); blank keeps the current one.")] string level = "",
            [CliArg("full-view", "Show ceiling, walls, ground and roof like normal play.")] bool fullView = false,
            [CliArg("width", "Image width.")] int width = 1280,
            [CliArg("height", "Image height.")] int height = 720) {
            var cam = FindViewCamera();
            if (cam == null) { cmd.Log.Error("No view camera. Enter Play Mode with a station loaded."); return ExitCode.Failed; }
            var host = UnityEngine.Object.FindAnyObjectByType<StationGameHost>();
            if (host != null) {
                if (fullView) {
                    Send(host, "ceiling", true); Send(host, "walls", true); Send(host, "ground", true); Send(host, "roof", true);
                }
                if (!string.IsNullOrEmpty(level))
                    Send(host, "level", JToken.FromObject(float.Parse(level, CultureInfo.InvariantCulture)));
            }
            var savedPos = cam.transform.position;
            var savedRot = cam.transform.rotation;
            var savedTarget = cam.targetTexture;
            var rt = new RenderTexture(width, height, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var tex = new Texture2D(width, height, TextureFormat.RGB24, false);
            try {
                if (!string.IsNullOrEmpty(position)) cam.transform.position = Parse(position, savedPos);
                if (!string.IsNullOrEmpty(target)) cam.transform.rotation = Quaternion.LookRotation(Parse(target, savedPos + savedRot * Vector3.forward) - cam.transform.position, Vector3.up);
                string prefix = Path.GetFullPath(outputPrefix);
                Directory.CreateDirectory(Path.GetDirectoryName(prefix));
                foreach (var part in daylights.Split(',')) {
                    float day = Mathf.Clamp01(float.Parse(part.Trim(), CultureInfo.InvariantCulture));
                    StationRenderRig.SetOutdoorDaylight(day);
                    cam.targetTexture = rt;
                    cam.Render();
                    cam.targetTexture = null;
                    var prev = RenderTexture.active;
                    RenderTexture.active = rt;
                    tex.ReadPixels(new Rect(0, 0, width, height), 0, 0);
                    tex.Apply();
                    RenderTexture.active = prev;
                    var px = tex.GetPixels32();
                    double sum = 0;
                    for (int i = 0; i < px.Length; i += 7) sum += 0.2126 * px[i].r + 0.7152 * px[i].g + 0.0722 * px[i].b;
                    double mean = sum / (px.Length / 7 + 1) / 255.0;
                    string path = prefix + "-d" + day.ToString("0.##", CultureInfo.InvariantCulture) + ".png";
                    File.WriteAllBytes(path, tex.EncodeToPNG());
                    cmd.Log.Info("daylight " + day + " mean luma " + mean.ToString("0.000", CultureInfo.InvariantCulture) + " -> " + path);
                }
                return ExitCode.Success;
            } catch (Exception e) {
                cmd.Log.Error("Light probe failed: " + e.GetType().Name + ": " + e.Message);
                return ExitCode.Failed;
            } finally {
                cam.targetTexture = savedTarget;
                cam.transform.SetPositionAndRotation(savedPos, savedRot);
                StationRenderRig.SetOutdoorDaylight(1f);
                UnityEngine.Object.DestroyImmediate(rt);
                UnityEngine.Object.DestroyImmediate(tex);
            }
        }
    }
}
