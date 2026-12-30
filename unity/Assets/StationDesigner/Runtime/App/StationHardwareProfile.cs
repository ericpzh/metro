using System;
using System.Text.RegularExpressions;
using Metro.View;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.App {
    /// <summary>
    /// Snapshot of desktop hardware and display capabilities used to resolve
    /// explicit <c>auto</c> graphics settings deterministically.
    /// </summary>
    public readonly struct StationHardwareSignals {
        public readonly string GpuName;
        public readonly string GpuVendor;
        public readonly GraphicsDeviceType GraphicsDeviceType;
        public readonly int VramMb;
        public readonly int RamMb;
        public readonly int CpuCores;
        public readonly int ScreenWidth;
        public readonly int ScreenHeight;

        public StationHardwareSignals(
            string gpuName,
            string gpuVendor,
            GraphicsDeviceType graphicsDeviceType,
            int vramMb,
            int ramMb,
            int cpuCores,
            int screenWidth,
            int screenHeight) {
            GpuName = gpuName ?? "";
            GpuVendor = gpuVendor ?? "";
            GraphicsDeviceType = graphicsDeviceType;
            VramMb = vramMb;
            RamMb = ramMb;
            CpuCores = cpuCores;
            ScreenWidth = screenWidth;
            ScreenHeight = screenHeight;
        }
    }

    /// <summary>
    /// Capability-first hardware classifier for Unity desktop.
    /// High-end discrete GPUs (≥ 12 GB VRAM, ≥ 24 GB RAM, ≥ 8 CPU cores) default to
    /// <see cref="ModelDetailTier.Ultra"/>; other discrete or unknown future GPUs default
    /// to <see cref="ModelDetailTier.High"/> and <c>msaa4</c> unless software, weak,
    /// integrated, low-VRAM, or low-RAM signals are detected.
    /// </summary>
    public static class StationHardwareProfile {
        static readonly Regex SoftwareGpuPattern = new Regex(
            @"swiftshader|llvmpipe|softpipe|microsoft basic render|warp|software",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        static readonly Regex WeakGpuPattern = new Regex(
            @"intel.*\bhd\s*graphics\s*[2-5]\d{2,3}\b|geforce\s*(?:gt|mx)\s*\d{3,4}\b|radeon\s*(?:r[2-5]|hd\s*[2-7]\d{3}|rx\s*550)\b",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        static readonly Regex DiscreteIntelArcPattern = new Regex(
            @"intel.*\barc(?:\(tm\))?\s*(?:a\d{3}|b\d{3}|pro\s*[ab]\d{2,3})\b",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        static readonly Regex IntegratedGpuPattern = new Regex(
            @"intel.*\b(?:uhd|iris|xe|hd\s*graphics|arc(?:\(tm\))?\s*graphics)\b|radeon.*\b(?:graphics|vega\s*(?:[3-9]|1[01])|6[168]0m|7[468]0m|8[4689]0m)\b",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        public static StationHardwareSignals Probe() => new StationHardwareSignals(
            SystemInfo.graphicsDeviceName,
            SystemInfo.graphicsDeviceVendor,
            SystemInfo.graphicsDeviceType,
            SystemInfo.graphicsMemorySize,
            SystemInfo.systemMemorySize,
            SystemInfo.processorCount,
            Screen.width,
            Screen.height);

        static bool IsIntegratedGpu(string gpu) =>
            gpu.Length > 0 && !DiscreteIntelArcPattern.IsMatch(gpu) && IntegratedGpuPattern.IsMatch(gpu);

        public static ModelDetailTier RecommendModelDetail() => RecommendModelDetail(Probe());

        public static ModelDetailTier RecommendModelDetail(in StationHardwareSignals s) {
            if (s.GraphicsDeviceType == GraphicsDeviceType.Null) return ModelDetailTier.Balanced;

            string gpu = s.GpuName ?? "";
            if (gpu.Length > 0 && SoftwareGpuPattern.IsMatch(gpu)) return ModelDetailTier.Low;
            if (s.RamMb > 0 && s.RamMb <= 6144) return ModelDetailTier.Low;
            if (s.CpuCores > 0 && s.CpuCores <= 2) return ModelDetailTier.Low;
            if (gpu.Length > 0 && WeakGpuPattern.IsMatch(gpu)) return ModelDetailTier.Low;

            // Check integrated GPUs before VRAM thresholds: Windows iGPUs often report
            // a 128-1024 MB BIOS carve-out even on 16-32 GB unified-memory laptops.
            if (IsIntegratedGpu(gpu)) {
                return (s.RamMb > 0 && s.RamMb <= 8192) ? ModelDetailTier.Low : ModelDetailTier.Balanced;
            }

            if (s.VramMb > 0 && s.VramMb <= 2048) return ModelDetailTier.Low;
            if (s.VramMb > 2048 && s.VramMb <= 4096) return ModelDetailTier.Balanced;
            if (s.VramMb >= 12288 && s.RamMb >= 24576 && (s.CpuCores <= 0 || s.CpuCores >= 8)) {
                return ModelDetailTier.Ultra;
            }
            return ModelDetailTier.High;
        }

        public static string RecommendAntiAliasing() {
            string raw = RecommendAntiAliasing(Probe());
            int requested = StationAntiAliasing.MsaaSamplesFor(raw);
            if (requested > 1) {
                int clamped = StationAntiAliasing.ClampSupportedMsaa(requested);
                if (clamped >= 4) return "msaa4";
                if (clamped >= 2) return "msaa2";
                return "smaa";
            }
            return raw;
        }

        public static string RecommendAntiAliasing(in StationHardwareSignals s) {
            if (s.GraphicsDeviceType == GraphicsDeviceType.Null) return "smaa";

            string gpu = s.GpuName ?? "";
            bool highRes = (long)s.ScreenWidth * s.ScreenHeight >= 3840L * 2160L;

            if (gpu.Length > 0 && SoftwareGpuPattern.IsMatch(gpu)) return "off";
            if ((s.RamMb > 0 && s.RamMb <= 6144) || (s.CpuCores > 0 && s.CpuCores <= 2)) return "fxaa";
            if (gpu.Length > 0 && WeakGpuPattern.IsMatch(gpu)) return "fxaa";

            if (IsIntegratedGpu(gpu)) {
                return (s.RamMb > 0 && s.RamMb <= 8192) ? "fxaa" : "smaa";
            }

            if (s.VramMb > 0 && s.VramMb <= 2048) return "fxaa";
            if (s.VramMb > 2048 && s.VramMb <= 4096) return "smaa";
            if (highRes && s.VramMb > 0 && s.VramMb <= 8192) return "msaa2";
            return "msaa4";
        }
    }
}
