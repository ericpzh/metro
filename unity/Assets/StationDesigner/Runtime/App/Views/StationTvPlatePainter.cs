using System;
using System.Collections.Generic;
using System.Globalization;
using Metro.Build;
using Metro.Sim;
using UnityEngine;
using UnityEngine.UI;

namespace Metro.App.Views {
    /// <summary>
    /// 20 §1 — the television's **station plate**: the passenger-information board around the
    /// advertisement.
    ///
    /// The promotion baked the review document's one sample departure into `tvDepartureBoard`
    /// (and `…Board2` on a back-to-back pair), and the 18-era painter drew four lines on a dark
    /// plate, which is not the reference. This is the production layout
    /// (`render/stationDisplay.ts:stationDisplayLayout` / `drawStationDisplay`) at the same
    /// 960 × 540:
    ///
    ///   * a `#258cdd` ground, with the video aperture left dark on the right
    ///     (`x = .25, y = 0, w = .75, h = .82`) for the content-window mesh that sits in front;
    ///   * **three service cards** down the left column — a Chinese label, its printed English
    ///     sub-label, the direction's terminus and the countdown / at-platform / arriving state;
    ///   * the station name card under them;
    ///   * the travel-courtesy strip and the date/HH:mm footer along the bottom.
    ///
    /// The plate is fed from the published frame and repaints only when the **printed** facts
    /// change (station, line, colour, direction, terminus, the three card states, the minute, the
    /// date or the locale), so a paused station keeps its plate and a running one repaints about
    /// once a minute.
    /// </summary>
    public static class StationTvPlatePainter {
        public const int Width = 960;
        public const int Height = 540;

        /// <summary>The video aperture, in plate fractions (`TV_POSTER_RECT`).</summary>
        public const float PosterX = .25f, PosterY = 0f, PosterW = .75f, PosterH = .82f;
        public const int CardInset = 12;

        public struct PlateRect {
            public float X, Y, W, H;
            public override string ToString() =>
                X.ToString("0.#", CultureInfo.InvariantCulture) + "," + Y.ToString("0.#", CultureInfo.InvariantCulture) +
                " " + W.ToString("0.#", CultureInfo.InvariantCulture) + "x" + H.ToString("0.#", CultureInfo.InvariantCulture);
        }

        /// <summary>One plate's rectangles, in top-left origin pixels (the source's own frame).</summary>
        public struct PlateLayout {
            public PlateRect Poster, Station, Strip, Clock;
            public PlateRect Card0, Card1, Card2;
            public PlateRect Card(int index) => index == 0 ? Card0 : index == 1 ? Card1 : Card2;
        }

        /// <summary>`stationDisplayLayout(960, 540)`, restated for the plate painter.</summary>
        public static PlateLayout Layout() {
            float width = Width, height = Height;
            float colW = width * PosterX;
            float footerY = height * .9f;
            float cardH = (footerY - 4 * CardInset) / 3f;
            var card = new PlateRect { X = CardInset, W = colW - 2 * CardInset, H = cardH };
            return new PlateLayout {
                Poster = new PlateRect { X = colW, Y = 0f, W = width * PosterW, H = height * PosterH },
                Card0 = new PlateRect { X = card.X, Y = CardInset, W = card.W, H = card.H },
                Card1 = new PlateRect { X = card.X, Y = CardInset + (cardH + CardInset), W = card.W, H = card.H },
                Card2 = new PlateRect { X = card.X, Y = CardInset + 2 * (cardH + CardInset), W = card.W, H = card.H },
                Station = new PlateRect { X = CardInset, Y = footerY + 3f, W = colW - 2 * CardInset,
                    H = height - footerY - 6f },
                Strip = new PlateRect { X = colW, Y = footerY, W = width - colW - 144f, H = height - footerY },
                Clock = new PlateRect { X = width - 144f, Y = footerY, W = 144f, H = height - footerY },
            };
        }

        /// <summary>True when a station's city style uses the Chongqing CRT PIDS TV layout.</summary>
        public static bool IsChongqing(string city) =>
            string.Equals(city, "chongqing", StringComparison.OrdinalIgnoreCase);

        /// <summary>
        /// Fractional `(x, y)` shift of the promoted `0.75 × 0.82` video window relative to
        /// Guangzhou's baked right-top aperture (`x = 0.25, y = 0`). Positive `x` moves right
        /// along `FrameRight`; positive `y` moves up along `FrameUp`.
        /// </summary>
        public static Vector2 WindowShiftFor(string city) {
            if (string.IsNullOrEmpty(city)) return Vector2.zero;
            if (string.Equals(city, "chongqing", StringComparison.OrdinalIgnoreCase))
                return new Vector2(-0.25f, 0f);
            if (string.Equals(city, "shanghai", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(city, "hangzhou", StringComparison.OrdinalIgnoreCase))
                return new Vector2(-0.25f, -0.09f);
            if (string.Equals(city, "chengdu", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(city, "wuhan", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(city, "zhengzhou", StringComparison.OrdinalIgnoreCase))
                return new Vector2(0f, -0.09f);
            return Vector2.zero;
        }

        /// <summary>The facts one plate prints (its content key is built from them).</summary>
        public struct PlateData {
            public string Station, Line, Direction, Terminus, Clock, Date, Locale, City;
            public Color Accent;
            public StationTvArrival[] Arrivals;
            public bool HasLine;
            /// <summary>What the board selected, for `state.displays` diagnostics.</summary>
            public string StatusKey;
            public string Key;
        }

        /// <summary>
        /// The plate a (document, screen) pair calls for. The screen's sample point is the
        /// television's own cell centre; the schedule answers which line and which three arrivals
        /// it prints.
        /// </summary>
        public static PlateData Describe(StationDocument document, StationMotionFrame frame, bool haveFrame,
            Vector3 sample, string locale) {
            var clock = haveFrame ? frame.Clock : default;
            return Describe(document, StationTvSchedule.Select(document, frame, haveFrame, sample), clock, locale);
        }

        /// <summary>The plate for an already-selected service and a published clock frame.</summary>
        public static PlateData Describe(StationDocument document, StationTvLineStatus status,
            StationClockFrame clock, string locale) {
            var words = StationDisplayWords.For(locale);
            var city = string.IsNullOrEmpty(document?.City) ? "guangzhou" : document.City.Trim().ToLowerInvariant();
            var data = new PlateData {
                Station = document != null ? document.Name : "",
                HasLine = status != null && status.HasLine,
                Line = status != null && status.HasLine ? status.Name : "",
                Direction = status != null ? status.Direction : "",
                Terminus = status != null && status.HasLine ? status.Terminus : "",
                Accent = ParseColour(status != null ? status.Colour : null),
                Arrivals = status != null ? status.Arrivals : new StationTvArrival[3],
                Locale = words.Locale,
                City = city,
                Clock = ClockText(clock.Clock, clock.TimeOfDaySeconds),
                Date = DateText(clock.DateKey, words),
                StatusKey = status != null ? StationTvSchedule.KeyOf(status) : "",
            };
            var key = new System.Text.StringBuilder(128);
            key.Append("plate|").Append(data.Station).Append('|').Append(data.Locale).Append('|')
                .Append(data.Line).Append('|').Append(data.Direction).Append('|').Append(data.Terminus)
                .Append('|').Append(data.Clock).Append('|').Append(data.Date)
                .Append('|').Append(data.StatusKey);
            if (!string.Equals(city, "guangzhou", StringComparison.OrdinalIgnoreCase)) {
                key.Append('|').Append(city).Append('|')
                    .Append(ColorUtility.ToHtmlStringRGB(data.Accent));
            }
            data.Key = key.ToString();
            return data;
        }

        /// <summary>`hh:mm` from the published frame (a frame without one is formatted from seconds).</summary>
        public static string ClockText(string published, double simTime) {
            if (!string.IsNullOrEmpty(published)) return published;
            if (double.IsNaN(simTime) || double.IsInfinity(simTime) || simTime < 0) return "--:--";
            int total = (int)Math.Floor(simTime);
            int hours = (total / 3600) % 24, minutes = (total / 60) % 60;
            return hours.ToString("00", CultureInfo.InvariantCulture) + ":" + minutes.ToString("00", CultureInfo.InvariantCulture);
        }

        /// <summary>
        /// `stampAt(...).dateLabel`, translated: `{0}月{1}日` in Chinese, `{0}/{1}` in English.
        /// A frame with no date key prints nothing rather than a made-up day.
        /// </summary>
        public static string DateText(string dateKey, StationDisplayWords words) {
            if (string.IsNullOrEmpty(dateKey)) return "";
            var parts = dateKey.Split('-');
            if (parts.Length < 3) return dateKey;
            if (!int.TryParse(parts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out int month) ||
                !int.TryParse(parts[2], NumberStyles.Integer, CultureInfo.InvariantCulture, out int day))
                return dateKey;
            return StationDisplayWords.IsChinese(words != null ? words.Locale : "zh-CN")
                ? month.ToString(CultureInfo.InvariantCulture) + "月" + day.ToString(CultureInfo.InvariantCulture) + "日"
                : month.ToString(CultureInfo.InvariantCulture) + "/" + day.ToString(CultureInfo.InvariantCulture);
        }

        /// <summary>`#rrggbb` to a colour; the source's default line blue when unparseable.</summary>
        public static Color ParseColour(string value) {
            var fallback = new Color(.12f, .47f, .82f);
            if (string.IsNullOrEmpty(value)) return fallback;
            var text = value.Trim();
            if (text.StartsWith("#", StringComparison.Ordinal)) text = text.Substring(1);
            if (text.Length == 3) text = new string(new[] { text[0], text[0], text[1], text[1], text[2], text[2] });
            if (text.Length != 6 ||
                !int.TryParse(text, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int rgb)) return fallback;
            return new Color(((rgb >> 16) & 0xFF) / 255f, ((rgb >> 8) & 0xFF) / 255f, (rgb & 0xFF) / 255f);
        }

        const int OffscreenPainterLayer = 31;
        static readonly Vector3 PainterOrigin = new Vector3(-100000f, -100000f, -100000f);
        static Vector3 RigOrigin(int slot) => PainterOrigin + new Vector3(slot * 4000f, 0f, 0f);

        static void RenderCanvas(Camera camera, GameObject canvasObject, RenderTexture target) {
            if (!camera || !canvasObject) return;
            canvasObject.SetActive(true);
            camera.targetTexture = target;
            try {
                Canvas.ForceUpdateCanvases();
                camera.Render();
            } finally {
                camera.targetTexture = null;
                canvasObject.SetActive(false);
            }
        }

        sealed class PainterRig {
            public GameObject CameraObject;
            public Camera Camera;
            public GameObject CanvasObject;
            public RenderTexture ScratchTarget;
            public readonly Text[] CardLabels = new Text[3];
            public readonly Text[] CardSubLabels = new Text[3];
            public readonly Text[] CardTermini = new Text[3];
            public readonly Text[] CardStatuses = new Text[3];
            public Text StationText;
            public Text CourtesyText;
            public Text DateText;
            public Text ClockText;

            public bool IsAlive => CameraObject != null && Camera != null && CanvasObject != null;

            public void Dispose() {
                if (Camera != null) Camera.targetTexture = null;
                if (ScratchTarget != null) {
                    if (ScratchTarget.IsCreated()) ScratchTarget.Release();
                    SafeDestroy(ScratchTarget);
                    ScratchTarget = null;
                }
                if (CameraObject != null) SafeDestroy(CameraObject);
                if (CanvasObject != null) SafeDestroy(CanvasObject);
                CameraObject = null;
                Camera = null;
                CanvasObject = null;
            }
        }

        sealed class ChongqingPainterRig {
            public GameObject CameraObject;
            public Camera Camera;
            public GameObject CanvasObject;
            public RenderTexture ScratchTarget;
            public Image AccentBar;
            public Text TowardText;
            public Text LineNameText;
            public Text HeaderTerminusText;
            public Text HeaderStationText;
            public Text ClockText;
            public Text DateText;
            public readonly Text[] CardLabels = new Text[2];
            public readonly Text[] CardTermini = new Text[2];
            public readonly Text[] CardCaptions = new Text[2];
            public readonly Text[] CardStatuses = new Text[2];
            public Text TickerRow1;
            public Text TickerBadge;
            public Text TickerRow2;

            public bool IsAlive => CameraObject != null && Camera != null && CanvasObject != null;

            public void Dispose() {
                if (Camera != null) Camera.targetTexture = null;
                if (ScratchTarget != null) {
                    if (ScratchTarget.IsCreated()) ScratchTarget.Release();
                    SafeDestroy(ScratchTarget);
                    ScratchTarget = null;
                }
                if (CameraObject != null) SafeDestroy(CameraObject);
                if (CanvasObject != null) SafeDestroy(CanvasObject);
                CameraObject = null;
                Camera = null;
                CanvasObject = null;
            }
        }

        sealed class RightVideoCityRig {
            public GameObject CameraObject;
            public Camera Camera;
            public GameObject CanvasObject;
            public RenderTexture ScratchTarget;
            public Image SidebarBg;
            public Image SidebarSeam;
            public Image TickerBg;
            public Image TickerTopRule;
            public Text TickerText;
            public Text TickerSubText;
            public Image HeaderBorder;
            public Image HeaderFill;
            public Image HeaderEmblem;
            public Text HeaderTopText;
            public Text HeaderMidText;
            public Text HeaderBotText;
            public Image StationBoxBorder;
            public Image StationBoxFill;
            public Text StationBoxCaption;
            public Text StationBoxName;
            public readonly Image[] CardBorders = new Image[2];
            public readonly Image[] CardFills = new Image[2];
            public readonly Image[] CardDividers = new Image[2];
            public readonly Text[] CardLabels = new Text[2];
            public readonly Text[] CardTermini = new Text[2];
            public readonly Text[] CardCaptions = new Text[2];
            public readonly Text[] CardStatuses = new Text[2];
            public Image ClockBorder;
            public Image ClockFill;
            public Image ClockTopRule;
            public Text ClockTime;
            public Text ClockDate;
            public Text ClockSub;
            public Image TrainBarBg;
            public Image TrainBarTopRule;
            public Image TrainChassis;
            public readonly Image[] CarTiles = new Image[6];
            public readonly Image[] CarStrips = new Image[6];
            public readonly Text[] CarNumbers = new Text[6];

            public bool IsAlive => CameraObject != null && Camera != null && CanvasObject != null;

            public void Dispose() {
                if (Camera != null) Camera.targetTexture = null;
                if (ScratchTarget != null) {
                    if (ScratchTarget.IsCreated()) ScratchTarget.Release();
                    SafeDestroy(ScratchTarget);
                    ScratchTarget = null;
                }
                if (CameraObject != null) SafeDestroy(CameraObject);
                if (CanvasObject != null) SafeDestroy(CanvasObject);
                CameraObject = null;
                Camera = null;
                CanvasObject = null;
            }
        }

        sealed class TopBarRightVideoRig {
            public GameObject CameraObject;
            public Camera Camera;
            public GameObject CanvasObject;
            public RenderTexture ScratchTarget;
            public Image SidebarBg;
            public Image TopBarLeftBg;
            public Image TopBarRightBg;
            public Image TopBarBottomRule;
            public Image BrandAccent;
            public Image LineBadgeBg;
            public Text LineBadgeText;
            public Text BrandText;
            public Text TopStationText;
            public Text TopDateText;
            public Text TopClockText;
            public readonly Image[] RowBgs = new Image[3];
            public readonly Image[] RowDividers = new Image[3];
            public readonly Text[] RowLabels = new Text[3];
            public readonly Text[] RowSubLabels = new Text[3];
            public readonly Text[] RowTermini = new Text[3];
            public readonly Text[] RowStatuses = new Text[3];
            public Image ChengduLineStrip;
            public Image WuhanGoldBand;
            public Image BottomLeftBg;
            public Image BottomRightBg;
            public Image BottomTopRule;
            public Text BottomLeftText;
            public Text BottomTickerText;
            public Image TrainChassis;
            public readonly Image[] CarTiles = new Image[6];
            public readonly Text[] CarNumbers = new Text[6];

            public bool IsAlive => CameraObject != null && Camera != null && CanvasObject != null;

            public void Dispose() {
                if (Camera != null) Camera.targetTexture = null;
                if (ScratchTarget != null) {
                    if (ScratchTarget.IsCreated()) ScratchTarget.Release();
                    SafeDestroy(ScratchTarget);
                    ScratchTarget = null;
                }
                if (CameraObject != null) SafeDestroy(CameraObject);
                if (CanvasObject != null) SafeDestroy(CanvasObject);
                CameraObject = null;
                Camera = null;
                CanvasObject = null;
            }
        }

        sealed class TopBarLeftVideoRig {
            public GameObject CameraObject;
            public Camera Camera;
            public GameObject CanvasObject;
            public RenderTexture ScratchTarget;
            public Image SidebarBg;
            public Image SidebarLeftRule;
            public Image TopBarBg;
            public Image TopBarBottomRule;
            public Image Emblem;
            public Image LineBadgeBg;
            public Text LineBadgeText;
            public Text BrandText;
            public Text TopStationText;
            public Text TopDateText;
            public Text TopClockText;
            public readonly Image[] RowTopRules = new Image[3];
            public readonly Image[] RowLeftBrackets = new Image[3];
            public readonly Image[] RowBotTicks = new Image[3];
            public readonly Text[] RowLabels = new Text[3];
            public readonly Text[] RowTermini = new Text[3];
            public readonly Text[] RowStatuses = new Text[3];
            public Image BottomBg;
            public Image BottomTopRule;
            public Image BottomSplitRule;
            public Text BottomTickerText;
            public Image TrainChassis;
            public readonly Image[] CarTiles = new Image[6];
            public readonly Text[] CarNumbers = new Text[6];

            public bool IsAlive => CameraObject != null && Camera != null && CanvasObject != null;

            public void Dispose() {
                if (Camera != null) Camera.targetTexture = null;
                if (ScratchTarget != null) {
                    if (ScratchTarget.IsCreated()) ScratchTarget.Release();
                    SafeDestroy(ScratchTarget);
                    ScratchTarget = null;
                }
                if (CameraObject != null) SafeDestroy(CameraObject);
                if (CanvasObject != null) SafeDestroy(CanvasObject);
                CameraObject = null;
                Camera = null;
                CanvasObject = null;
            }
        }

        static PainterRig pooledRig;
        static ChongqingPainterRig pooledChongqingRig;
        static RightVideoCityRig pooledRightVideoRig;
        static TopBarRightVideoRig pooledTopBarRightRig;
        static TopBarLeftVideoRig pooledTopBarLeftRig;
        static readonly string[] CarDigits = new[] { "1", "2", "3", "4", "5", "6" };
        public const int MaxPooledPlateTextures = 16;
        static readonly Dictionary<(int width, int height), Stack<RenderTexture>> plateRtPool =
            new Dictionary<(int width, int height), Stack<RenderTexture>>();
        static int pooledPlateCount;

        public static int PooledPlateTextureCount => pooledPlateCount;
        public static int TotalPlateRtAllocated { get; private set; }
        public static int TotalPlateRtReused { get; private set; }

        public static void ResetPoolStats() {
            TotalPlateRtAllocated = 0;
            TotalPlateRtReused = 0;
        }

        static void SafeDestroy(UnityEngine.Object obj) {
            if (!obj) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(obj);
            else UnityEngine.Object.DestroyImmediate(obj);
        }

        /// <summary>Acquire a pooled or freshly created offscreen plate RenderTexture.</summary>
        public static RenderTexture AcquirePlateTarget(int width, int height, string name) {
            if (width <= 0) width = Width;
            if (height <= 0) height = Height;
            var key = (width, height);
            if (plateRtPool.TryGetValue(key, out var stack)) {
                while (stack.Count > 0) {
                    var pooled = stack.Pop();
                    pooledPlateCount--;
                    if (pooled) {
                        pooled.name = name ?? "tv plate";
                        if (!pooled.IsCreated()) pooled.Create();
                        TotalPlateRtReused++;
                        return pooled;
                    }
                }
            }
            var plateRt = new RenderTexture(width, height, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) {
                name = name ?? "tv plate",
                hideFlags = HideFlags.HideAndDontSave,
                useMipMap = false,
                autoGenerateMips = false,
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                anisoLevel = 4,
            };
            plateRt.Create();
            TotalPlateRtAllocated++;
            return plateRt;
        }

        /// <summary>
        /// Return an evicted TV plate texture to the bounded RT pool when eligible, or release and
        /// destroy it immediately. Returns true when pooled (caller must not destroy it).
        /// </summary>
        public static bool ReleasePlateTarget(Texture texture) {
            if (!texture) return false;
            if (texture is RenderTexture rt) {
                if (RenderTexture.active == rt) RenderTexture.active = null;
                if (rt.width > 0 && rt.height > 0 &&
                    rt.depth == 0 &&
                    rt.format == RenderTextureFormat.ARGB32 &&
                    !rt.useMipMap) {
                    var key = (rt.width, rt.height);
                    if (plateRtPool.TryGetValue(key, out var existingStack) && existingStack.Contains(rt)) {
                        return true;
                    }
                    if (pooledPlateCount < MaxPooledPlateTextures) {
                        if (existingStack == null) {
                            existingStack = new Stack<RenderTexture>(MaxPooledPlateTextures);
                            plateRtPool[key] = existingStack;
                        }
                        existingStack.Push(rt);
                        pooledPlateCount++;
                        return true;
                    }
                }
                if (rt.IsCreated()) rt.Release();
                SafeDestroy(rt);
                return false;
            }
            SafeDestroy(texture);
            return false;
        }

        /// <summary>Release and destroy all pooled TV plate RenderTextures.</summary>
        public static void ClearPlateTargetPool() {
            foreach (var stack in plateRtPool.Values) {
                while (stack.Count > 0) {
                    var rt = stack.Pop();
                    if (!rt) continue;
                    if (RenderTexture.active == rt) RenderTexture.active = null;
                    if (rt.IsCreated()) rt.Release();
                    SafeDestroy(rt);
                }
            }
            plateRtPool.Clear();
            pooledPlateCount = 0;
        }

        /// <summary>Release the pooled offscreen TV painter rigs and RT pool (safe to call on shutdown or tests).</summary>
        public static void DisposePool() {
            ClearPlateTargetPool();
            if (pooledRig != null) {
                pooledRig.Dispose();
                pooledRig = null;
            }
            if (pooledChongqingRig != null) {
                pooledChongqingRig.Dispose();
                pooledChongqingRig = null;
            }
            if (pooledRightVideoRig != null) {
                pooledRightVideoRig.Dispose();
                pooledRightVideoRig = null;
            }
            if (pooledTopBarRightRig != null) {
                pooledTopBarRightRig.Dispose();
                pooledTopBarRightRig = null;
            }
            if (pooledTopBarLeftRig != null) {
                pooledTopBarLeftRig.Dispose();
                pooledTopBarLeftRig = null;
            }
        }

        static PainterRig EnsureRig() {
            if (pooledRig != null && pooledRig.IsAlive) {
                if (pooledRig.ScratchTarget == null || !pooledRig.ScratchTarget.IsCreated()) {
                    pooledRig.ScratchTarget = CreateScratchTarget();
                }
                return pooledRig;
            }
            pooledRig?.Dispose();
            var rig = new PainterRig {
                ScratchTarget = CreateScratchTarget(),
            };
            rig.CameraObject = new GameObject("tv plate camera (pooled)") {
                hideFlags = HideFlags.HideAndDontSave,
                layer = OffscreenPainterLayer,
            };
            var camera = rig.CameraObject.AddComponent<Camera>();
            camera.enabled = false;
            camera.clearFlags = CameraClearFlags.SolidColor;
            // The reference ground is `#258cdd`; the aperture is painted over it.
            camera.backgroundColor = new Color(.145f, .549f, .867f, 1f);
            camera.orthographic = true;
            camera.orthographicSize = Height * .5f;
            camera.nearClipPlane = .01f;
            camera.farClipPlane = 100f;
            camera.cullingMask = 1 << OffscreenPainterLayer;
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.useOcclusionCulling = false;
            camera.transform.position = PainterOrigin + new Vector3(Width * .5f, Height * .5f, -10f);
            rig.Camera = camera;

            rig.CanvasObject = new GameObject("tv plate canvas (pooled)", typeof(Canvas)) {
                hideFlags = HideFlags.HideAndDontSave,
                layer = OffscreenPainterLayer,
            };
            var canvas = rig.CanvasObject.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.WorldSpace;
            var rect = rig.CanvasObject.GetComponent<RectTransform>();
            rect.sizeDelta = new Vector2(Width, Height);
            rect.position = PainterOrigin + new Vector3(Width * .5f, Height * .5f, 0f);
            rect.localScale = Vector3.one;
            var root = rig.CanvasObject.transform;
            var layout = Layout();
            var fallbackFont = StationUiFont();

            // `drawStationDisplay`: `g.fillRect(layout.poster.x, 0, layout.poster.w, layout.strip.y)`
            // paints `#080a0c` all the way down to the footer strip (`0.90 H`), leaving the
            // dark band below the `0.82 H` content window (`Layout().Poster.H` remains `0.82 H`).
            Panel(root, "poster", new PlateRect {
                X = layout.Poster.X, Y = 0f, W = layout.Poster.W, H = layout.Strip.Y,
            }, new Color(.031f, .039f, .047f, 1f), null);
            var cardColor = new Color(.945f, .949f, .941f, 1f);
            var inkColor = new Color(.063f, .078f, .094f);
            for (int card = 0; card < 3; card++) {
                var box = layout.Card(card);
                Panel(root, "card " + card, box, cardColor, RoundedSprite());
                rig.CardLabels[card] = Row(root, fallbackFont, "", 28, Inset(box, 6f, 6f, 6f, 33f), FontStyle.Bold, inkColor);
                rig.CardSubLabels[card] = Row(root, fallbackFont, "", 15, Inset(box, 8f, 37f, 8f, 22f), FontStyle.Bold, inkColor);
                rig.CardTermini[card] = Row(root, fallbackFont, "", 32, Inset(box, 8f, 62f, 8f, 40f), FontStyle.Normal, inkColor);
                rig.CardStatuses[card] = Row(root, fallbackFont, "", 32, Inset(box, 8f, box.H - 44f, 8f, 40f), FontStyle.Normal, inkColor);
            }
            Panel(root, "station", layout.Station, cardColor, RoundedSprite());
            rig.StationText = Row(root, fallbackFont, "", 27, Inset(layout.Station, 8f, 0f, 8f, layout.Station.H), FontStyle.Normal, inkColor);
            rig.CourtesyText = Row(root, fallbackFont, "", 26,
                new PlateRect { X = layout.Strip.X + 16f, Y = layout.Strip.Y, W = layout.Strip.W - 24f, H = layout.Strip.H },
                FontStyle.Normal, new Color(.933f, .965f, 1f), TextAnchor.MiddleLeft);
            var footerInk = new Color(.024f, .137f, .275f);
            rig.DateText = Row(root, fallbackFont, "", 18,
                new PlateRect { X = layout.Clock.X, Y = layout.Clock.Y + 2f, W = layout.Clock.W, H = 22f },
                FontStyle.Bold, footerInk);
            rig.ClockText = Row(root, fallbackFont, "", 29,
                new PlateRect { X = layout.Clock.X, Y = layout.Clock.Y + 21f, W = layout.Clock.W, H = 32f },
                FontStyle.Bold, footerInk);

            rig.CanvasObject.SetActive(false);
            pooledRig = rig;
            return rig;
        }

        static RenderTexture CreateScratchTarget() {
            var rt = new RenderTexture(Width, Height, 16, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB) {
                name = "tv plate scratch rt",
                hideFlags = HideFlags.HideAndDontSave,
                useMipMap = false,
                autoGenerateMips = false,
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
            };
            rt.Create();
            return rt;
        }

        static void PopulateAndRender(PainterRig rig, PlateData data, Font font, RenderTexture target) {
            var face = font != null ? font : StationUiFont();
            var words = StationDisplayWords.For(data.Locale);
            var arrivals = data.Arrivals ?? new StationTvArrival[3];
            for (int card = 0; card < 3; card++) {
                var arrival = card < arrivals.Length ? arrivals[card] : default;
                SetRow(rig.CardLabels[card], face, words.CardLabel(card));
                SetRow(rig.CardSubLabels[card], face, words.CardSubLabel(card));
                SetRow(rig.CardTermini[card], face, data.HasLine ? data.Terminus : words.NoLines);
                SetRow(rig.CardStatuses[card], face, data.HasLine ? words.StatusText(arrival) : words.NoServices);
            }
            SetRow(rig.StationText, face, data.Station);
            SetRow(rig.CourtesyText, face, words.Courtesy);
            SetRow(rig.DateText, face, data.Date);
            SetRow(rig.ClockText, face, data.Clock);

            RenderCanvas(rig.Camera, rig.CanvasObject, target);
        }

        static void SetRow(Text ui, Font font, string text) {
            if (!ui) return;
            if (!ReferenceEquals(ui.font, font)) ui.font = font;
            string next = text ?? "";
            if (!string.Equals(ui.text, next, StringComparison.Ordinal)) ui.text = next;
        }

        static ChongqingPainterRig EnsureChongqingRig() {
            if (pooledChongqingRig != null && pooledChongqingRig.IsAlive) {
                if (pooledChongqingRig.ScratchTarget == null || !pooledChongqingRig.ScratchTarget.IsCreated()) {
                    pooledChongqingRig.ScratchTarget = CreateScratchTarget();
                }
                return pooledChongqingRig;
            }
            pooledChongqingRig?.Dispose();
            var rig = new ChongqingPainterRig {
                ScratchTarget = CreateScratchTarget(),
            };
            rig.CameraObject = new GameObject("tv chongqing plate camera (pooled)") {
                hideFlags = HideFlags.HideAndDontSave,
                layer = OffscreenPainterLayer,
            };
            var camera = rig.CameraObject.AddComponent<Camera>();
            camera.enabled = false;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color(.031f, .039f, .047f, 1f);
            camera.orthographic = true;
            camera.orthographicSize = Height * .5f;
            camera.nearClipPlane = .01f;
            camera.farClipPlane = 100f;
            camera.cullingMask = 1 << OffscreenPainterLayer;
            camera.allowHDR = false;
            camera.allowMSAA = false;
            camera.useOcclusionCulling = false;
            var cqOrigin = RigOrigin(1);
            camera.transform.position = cqOrigin + new Vector3(Width * .5f, Height * .5f, -10f);
            rig.Camera = camera;

            rig.CanvasObject = new GameObject("tv chongqing plate canvas (pooled)", typeof(Canvas)) {
                hideFlags = HideFlags.HideAndDontSave,
                layer = OffscreenPainterLayer,
            };
            var canvas = rig.CanvasObject.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.WorldSpace;
            var rect = rig.CanvasObject.GetComponent<RectTransform>();
            rect.sizeDelta = new Vector2(Width, Height);
            rect.position = cqOrigin + new Vector3(Width * .5f, Height * .5f, 0f);
            rect.localScale = Vector3.one;
            var root = rig.CanvasObject.transform;
            var fallbackFont = StationUiFont();

            float posterW = Width * PosterW; // 720
            float posterH = Mathf.Round(Height * PosterH); // 443
            float sideX = posterW;
            float sideW = Width - posterW; // 240
            float stripH = Height - posterH; // 97
            float row1H = Mathf.Round(stripH * .5f); // 48
            float row2Y = posterH + row1H;
            float row2H = Height - row2Y;

            // Bottom-left two-row deep navy welcome/courtesy ticker.
            Panel(root, "cq ticker row1", new PlateRect { X = 0f, Y = posterH, W = posterW, H = row1H },
                new Color(.102f, .192f, .365f, 1f), null);
            Panel(root, "cq ticker top border", new PlateRect { X = 0f, Y = posterH, W = posterW, H = 2f },
                new Color(.176f, .302f, .533f, 1f), null);
            Panel(root, "cq ticker row2", new PlateRect { X = 0f, Y = row2Y, W = posterW, H = row2H },
                new Color(.071f, .141f, .275f, 1f), null);
            Panel(root, "cq ticker mid border", new PlateRect { X = 0f, Y = row2Y, W = posterW, H = 2f },
                new Color(.176f, .302f, .533f, 1f), null);

            rig.TickerRow1 = Row(root, fallbackFont, "", 24,
                new PlateRect { X = 18f, Y = posterH + 2f, W = posterW - 36f, H = row1H - 2f },
                FontStyle.Bold, new Color(.953f, .969f, 1f), TextAnchor.MiddleLeft);

            float badgeY = row2Y + (row2H - 26f) * .5f + 1f;
            Panel(root, "cq crt badge", new PlateRect { X = 16f, Y = badgeY, W = 68f, H = 26f },
                new Color(.098f, .663f, .322f, 1f), RoundedSprite());
            rig.TickerBadge = Row(root, fallbackFont, "CRT", 17,
                new PlateRect { X = 18f, Y = badgeY, W = 64f, H = 26f },
                FontStyle.Bold, Color.white);
            rig.TickerRow2 = Row(root, fallbackFont, "", 22,
                new PlateRect { X = 98f, Y = row2Y + 2f, W = posterW - 114f, H = row2H - 2f },
                FontStyle.Normal, new Color(.906f, .941f, 1f), TextAnchor.MiddleLeft);

            // Right dark charcoal-slate arrival & clock sidebar.
            Panel(root, "cq sidebar", new PlateRect { X = sideX, Y = 0f, W = sideW, H = Height },
                new Color(.133f, .157f, .200f, 1f), null);
            Panel(root, "cq sidebar seam", new PlateRect { X = sideX, Y = 0f, W = 2f, H = Height },
                new Color(.063f, .078f, .110f, 1f), null);
            var accentRt = Panel(root, "cq accent", new PlateRect { X = sideX + 2f, Y = 0f, W = sideW - 2f, H = 7f },
                new Color(0f, .549f, .267f, 1f), null);
            rig.AccentBar = accentRt.GetComponent<Image>();

            var mutedLabel = new Color(.608f, .690f, .788f);
            var lightSub = new Color(.749f, .816f, .890f);
            var dividerColour = new Color(.239f, .286f, .369f, 1f);

            // Section 1: Direction / Line / Station.
            rig.TowardText = Row(root, fallbackFont, "", 15,
                new PlateRect { X = sideX + 14f, Y = 12f, W = 90f, H = 22f },
                FontStyle.Bold, mutedLabel, TextAnchor.MiddleLeft);
            rig.LineNameText = Row(root, fallbackFont, "", 15,
                new PlateRect { X = sideX + 104f, Y = 12f, W = sideW - 118f, H = 22f },
                FontStyle.Bold, new Color(.788f, .843f, .910f), TextAnchor.MiddleRight);
            rig.HeaderTerminusText = Row(root, fallbackFont, "", 28,
                new PlateRect { X = sideX + 12f, Y = 38f, W = sideW - 24f, H = 38f },
                FontStyle.Bold, Color.white);
            rig.HeaderStationText = Row(root, fallbackFont, "", 17,
                new PlateRect { X = sideX + 12f, Y = 78f, W = sideW - 24f, H = 26f },
                FontStyle.Normal, lightSub);

            // Section 2: Prominent Clock & Date.
            const float clockY = 110f, clockH = 104f;
            Panel(root, "cq clock bg", new PlateRect { X = sideX + 2f, Y = clockY, W = sideW - 2f, H = clockH },
                new Color(.169f, .200f, .259f, 1f), null);
            Panel(root, "cq clock div top", new PlateRect { X = sideX + 10f, Y = clockY, W = sideW - 20f, H = 2f },
                dividerColour, null);
            Panel(root, "cq clock div bot", new PlateRect { X = sideX + 10f, Y = clockY + clockH - 2f, W = sideW - 20f, H = 2f },
                dividerColour, null);
            rig.ClockText = Row(root, fallbackFont, "", 44,
                new PlateRect { X = sideX + 12f, Y = clockY + 12f, W = sideW - 24f, H = 52f },
                FontStyle.Bold, Color.white);
            rig.DateText = Row(root, fallbackFont, "", 18,
                new PlateRect { X = sideX + 12f, Y = clockY + 66f, W = sideW - 24f, H = 26f },
                FontStyle.Normal, lightSub);

            // Sections 3 & 4: First & Next train arrival blocks.
            float cardStart = clockY + clockH;
            float cardH = (Height - cardStart) * .5f;
            for (int i = 0; i < 2; i++) {
                float by = cardStart + i * cardH;
                if (i > 0) {
                    Panel(root, "cq card div " + i, new PlateRect { X = sideX + 10f, Y = by, W = sideW - 20f, H = 2f },
                        dividerColour, null);
                }
                rig.CardLabels[i] = Row(root, fallbackFont, "", 15,
                    new PlateRect { X = sideX + 12f, Y = by + 8f, W = sideW - 24f, H = 22f },
                    FontStyle.Bold, mutedLabel);
                rig.CardTermini[i] = Row(root, fallbackFont, "", 24,
                    new PlateRect { X = sideX + 12f, Y = by + 32f, W = sideW - 24f, H = 34f },
                    FontStyle.Bold, new Color(.906f, .937f, .973f));
                rig.CardCaptions[i] = Row(root, fallbackFont, "", 14,
                    new PlateRect { X = sideX + 12f, Y = by + 70f, W = sideW - 24f, H = 20f },
                    FontStyle.Normal, new Color(.561f, .643f, .749f));
                rig.CardStatuses[i] = Row(root, fallbackFont, "", 34,
                    new PlateRect { X = sideX + 12f, Y = by + 94f, W = sideW - 24f, H = 48f },
                    FontStyle.Bold, Color.white);
            }

            rig.CanvasObject.SetActive(false);
            pooledChongqingRig = rig;
            return rig;
        }

        static void PopulateAndRenderChongqing(ChongqingPainterRig rig, PlateData data, Font font, RenderTexture target) {
            var face = font != null ? font : StationUiFont();
            var words = StationDisplayWords.For(data.Locale);
            var arrivals = data.Arrivals ?? new StationTvArrival[3];
            string terminus = data.HasLine ? data.Terminus : words.NoLines;

            if (rig.AccentBar != null) {
                rig.AccentBar.color = data.HasLine ? data.Accent : new Color(0f, .549f, .267f, 1f);
            }
            SetRow(rig.TowardText, face, words.Toward);
            SetRow(rig.LineNameText, face, data.HasLine ? data.Line : "");
            SetRow(rig.HeaderTerminusText, face, terminus);
            SetRow(rig.HeaderStationText, face, data.Station);
            SetRow(rig.ClockText, face, data.Clock);
            SetRow(rig.DateText, face, data.Date);
            SetRow(rig.TickerRow1, face, words.WelcomeChongqing + "   " + words.Courtesy);
            SetRow(rig.TickerBadge, face, words.CrtBadge);
            SetRow(rig.TickerRow2, face, string.IsNullOrEmpty(data.Station)
                ? words.WelcomeChongqing
                : words.WelcomeChongqing + "   " + data.Station);

            for (int i = 0; i < 2; i++) {
                var arrival = i < arrivals.Length ? arrivals[i] : default;
                SetRow(rig.CardLabels[i], face, words.CardLabel(i));
                SetRow(rig.CardTermini[i], face, terminus);
                SetRow(rig.CardCaptions[i], face, words.ArriveAfter);
                SetRow(rig.CardStatuses[i], face, data.HasLine ? words.StatusText(arrival) : words.NoServices);
                if (rig.CardStatuses[i] != null) {
                    rig.CardStatuses[i].color = data.HasLine && arrival.Present
                        ? (arrival.AtPlatform ? new Color(.431f, .890f, .616f)
                            : arrival.Arriving ? new Color(1f, .839f, .349f)
                            : Color.white)
                        : Color.white;
                }
            }

            RenderCanvas(rig.Camera, rig.CanvasObject, target);
        }

        static Color Hex(uint rgb) =>
            new Color(((rgb >> 16) & 0xFF) / 255f, ((rgb >> 8) & 0xFF) / 255f, (rgb & 0xFF) / 255f, 1f);

        static void SetupOffscreenRig(string prefix, int slot, Color bg, out GameObject camObj, out Camera cam, out GameObject canvasObj) {
            var origin = RigOrigin(slot);
            camObj = new GameObject(prefix + " camera (pooled)") {
                hideFlags = HideFlags.HideAndDontSave,
                layer = OffscreenPainterLayer,
            };
            cam = camObj.AddComponent<Camera>();
            cam.enabled = false;
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = bg;
            cam.orthographic = true;
            cam.orthographicSize = Height * .5f;
            cam.nearClipPlane = .01f;
            cam.farClipPlane = 100f;
            cam.cullingMask = 1 << OffscreenPainterLayer;
            cam.allowHDR = false;
            cam.allowMSAA = false;
            cam.useOcclusionCulling = false;
            cam.transform.position = origin + new Vector3(Width * .5f, Height * .5f, -10f);

            canvasObj = new GameObject(prefix + " canvas (pooled)", typeof(Canvas)) {
                hideFlags = HideFlags.HideAndDontSave,
                layer = OffscreenPainterLayer,
            };
            var canvas = canvasObj.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.WorldSpace;
            var rect = canvasObj.GetComponent<RectTransform>();
            rect.sizeDelta = new Vector2(Width, Height);
            rect.position = origin + new Vector3(Width * .5f, Height * .5f, 0f);
            rect.localScale = Vector3.one;
        }

        static Image PanelImage(Transform root, string name, PlateRect box, Color colour, Sprite sprite) =>
            Panel(root, name, box, colour, sprite).GetComponent<Image>();

        static void SetBox(Graphic graphic, float x, float y, float w, float h) {
            if (!graphic) return;
            var rect = graphic.rectTransform;
            rect.anchoredPosition = new Vector2(x, -y);
            rect.sizeDelta = new Vector2(Mathf.Max(1f, w), Mathf.Max(1f, h));
        }

        static void SetPanel(Image img, bool active, float x, float y, float w, float h, Color colour, Sprite sprite = null) {
            if (!img) return;
            if (img.gameObject.activeSelf != active) img.gameObject.SetActive(active);
            if (!active) return;
            SetBox(img, x, y, w, h);
            img.color = colour;
            if (!ReferenceEquals(img.sprite, sprite)) {
                img.sprite = sprite;
                img.type = sprite != null ? Image.Type.Sliced : Image.Type.Simple;
            }
        }

        static void HidePanel(Image img) {
            if (img && img.gameObject.activeSelf) img.gameObject.SetActive(false);
        }

        static void SetTextBox(Text ui, bool active, Font font, string text, int size, FontStyle style, Color colour,
            TextAnchor anchor, float x, float y, float w, float h) {
            if (!ui) return;
            if (ui.gameObject.activeSelf != active) ui.gameObject.SetActive(active);
            if (!active) return;
            SetRow(ui, font, text);
            if (ui.fontSize != size) ui.fontSize = size;
            if (ui.resizeTextMaxSize != size) ui.resizeTextMaxSize = size;
            if (ui.fontStyle != style) ui.fontStyle = style;
            ui.color = colour;
            if (ui.alignment != anchor) ui.alignment = anchor;
            var rect = ui.rectTransform;
            rect.anchoredPosition = new Vector2(x, -y);
            rect.sizeDelta = new Vector2(Mathf.Max(8f, w), Mathf.Max(4f, h));
        }

        static void HideText(Text ui) {
            if (ui && ui.gameObject.activeSelf) ui.gameObject.SetActive(false);
        }

        static void ConfigureTrainBar6(Image chassis, Image[] cars, Image[] strips, Text[] nums, Font font,
            bool active, float x, float y, float w, float h, Color chassisCol, Color carCol,
            bool hasStrip, Color stripCol, Color numCol) {
            SetPanel(chassis, active, x, y, w, h, chassisCol, RoundedSprite());
            if (!active) {
                for (int i = 0; i < 6; i++) {
                    HidePanel(cars[i]);
                    if (strips != null) HidePanel(strips[i]);
                    HideText(nums[i]);
                }
                return;
            }
            float padX = Mathf.Min(24f, Mathf.Max(14f, h * 0.45f));
            float gap = Mathf.Max(4f, Mathf.Round(w * 0.008f));
            float carW = (w - padX * 2f - gap * 5f) / 6f;
            float carY = y + 4f;
            float carH = h - 8f;
            float stripH = hasStrip ? Mathf.Max(5f, Mathf.Round(carH * 0.26f)) : 0f;
            int digitSize = Mathf.Clamp(Mathf.RoundToInt(carH * 0.5f), 12, 18);
            for (int i = 0; i < 6; i++) {
                float cx = x + padX + i * (carW + gap);
                SetPanel(cars[i], true, cx, carY, carW, carH, carCol, RoundedSprite());
                if (strips != null) {
                    if (hasStrip) {
                        SetPanel(strips[i], true, cx + 3f, carY + carH - stripH - 2f, carW - 6f, stripH, stripCol, null);
                    } else {
                        HidePanel(strips[i]);
                    }
                }
                float numH = hasStrip ? (carH - stripH) : carH;
                SetTextBox(nums[i], true, font, CarDigits[i], digitSize, FontStyle.Bold, numCol,
                    TextAnchor.MiddleCenter, cx, carY, carW, numH);
            }
        }

        static string JoinSpaced(string a, string b, string c = null) {
            bool ha = !string.IsNullOrEmpty(a);
            bool hb = !string.IsNullOrEmpty(b);
            bool hc = !string.IsNullOrEmpty(c);
            if (ha && hb && hc) return a + "   " + b + "   " + c;
            if (ha && hb) return a + "   " + b;
            if (ha && hc) return a + "   " + c;
            if (hb && hc) return b + "   " + c;
            return ha ? a : hb ? b : hc ? c : "";
        }

        static RightVideoCityRig EnsureRightVideoRig() {
            if (pooledRightVideoRig != null && pooledRightVideoRig.IsAlive) {
                if (pooledRightVideoRig.ScratchTarget == null || !pooledRightVideoRig.ScratchTarget.IsCreated()) {
                    pooledRightVideoRig.ScratchTarget = CreateScratchTarget();
                }
                return pooledRightVideoRig;
            }
            pooledRightVideoRig?.Dispose();
            var rig = new RightVideoCityRig { ScratchTarget = CreateScratchTarget() };
            SetupOffscreenRig("tv right-video plate", 2, Hex(0x0a1530), out rig.CameraObject, out rig.Camera, out rig.CanvasObject);
            var root = rig.CanvasObject.transform;
            var font = StationUiFont();
            var zero = new PlateRect { X = 0f, Y = 0f, W = 10f, H = 10f };

            rig.SidebarBg = PanelImage(root, "rv sidebar", new PlateRect { X = 0f, Y = 0f, W = 240f, H = Height }, Hex(0x0a1530), null);
            Panel(root, "rv aperture", new PlateRect { X = 240f, Y = 0f, W = 720f, H = 443f }, Hex(0x080a0c), null);
            rig.TickerBg = PanelImage(root, "rv ticker bg", zero, Hex(0x0c2a58), null);
            rig.TickerTopRule = PanelImage(root, "rv ticker rule", zero, Color.white, null);
            rig.TickerText = Row(root, font, "", 20, zero, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft);
            rig.TickerSubText = Row(root, font, "", 18, zero, FontStyle.Normal, Color.white, TextAnchor.MiddleLeft);

            rig.HeaderBorder = PanelImage(root, "rv header border", zero, Color.white, null);
            rig.HeaderFill = PanelImage(root, "rv header fill", zero, Color.white, null);
            rig.HeaderEmblem = PanelImage(root, "rv header emblem", zero, Color.white, RoundedSprite());
            rig.HeaderTopText = Row(root, font, "", 32, zero, FontStyle.Bold, Color.white);
            rig.HeaderMidText = Row(root, font, "", 18, zero, FontStyle.Bold, Color.white);
            rig.HeaderBotText = Row(root, font, "", 24, zero, FontStyle.Bold, Color.white);

            rig.StationBoxBorder = PanelImage(root, "rv station border", zero, Color.white, RoundedSprite());
            rig.StationBoxFill = PanelImage(root, "rv station fill", zero, Color.white, RoundedSprite());
            rig.StationBoxCaption = Row(root, font, "", 15, zero, FontStyle.Bold, Color.white);
            rig.StationBoxName = Row(root, font, "", 24, zero, FontStyle.Bold, Color.white);

            for (int i = 0; i < 2; i++) {
                rig.CardBorders[i] = PanelImage(root, "rv card border " + i, zero, Color.white, null);
                rig.CardFills[i] = PanelImage(root, "rv card fill " + i, zero, Color.white, null);
                rig.CardDividers[i] = PanelImage(root, "rv card div " + i, zero, Color.white, null);
                rig.CardLabels[i] = Row(root, font, "", 18, zero, FontStyle.Bold, Color.white);
                rig.CardTermini[i] = Row(root, font, "", 24, zero, FontStyle.Bold, Color.white);
                rig.CardCaptions[i] = Row(root, font, "", 15, zero, FontStyle.Normal, Color.white);
                rig.CardStatuses[i] = Row(root, font, "", 42, zero, FontStyle.Bold, Color.white);
            }

            rig.ClockBorder = PanelImage(root, "rv clock border", zero, Color.white, null);
            rig.ClockFill = PanelImage(root, "rv clock fill", zero, Color.white, null);
            rig.ClockTopRule = PanelImage(root, "rv clock rule", zero, Color.white, null);
            rig.ClockTime = Row(root, font, "", 38, zero, FontStyle.Bold, Color.white);
            rig.ClockDate = Row(root, font, "", 17, zero, FontStyle.Normal, Color.white);
            rig.ClockSub = Row(root, font, "", 17, zero, FontStyle.Normal, Color.white);

            rig.SidebarSeam = PanelImage(root, "rv seam", zero, Color.white, null);

            rig.TrainBarBg = PanelImage(root, "rv bar bg", zero, Hex(0x0a1530), null);
            rig.TrainBarTopRule = PanelImage(root, "rv bar rule", zero, Color.white, null);
            rig.TrainChassis = PanelImage(root, "rv bar chassis", zero, Color.blue, RoundedSprite());
            for (int i = 0; i < 6; i++) {
                rig.CarTiles[i] = PanelImage(root, "rv car " + i, zero, Color.white, RoundedSprite());
                rig.CarStrips[i] = PanelImage(root, "rv strip " + i, zero, Color.green, null);
                rig.CarNumbers[i] = Row(root, font, CarDigits[i], 16, zero, FontStyle.Bold, Color.white);
            }

            rig.CanvasObject.SetActive(false);
            pooledRightVideoRig = rig;
            return rig;
        }

        static void PopulateAndRenderRightVideo(RightVideoCityRig rig, string city, PlateData data, Font font, RenderTexture target) {
            var face = font != null ? font : StationUiFont();
            var words = StationDisplayWords.For(data.Locale);
            var arrivals = data.Arrivals;
            string terminus = data.HasLine ? data.Terminus : words.NoLines;
            var rounded = RoundedSprite();

            HidePanel(rig.SidebarSeam);
            HidePanel(rig.HeaderBorder);
            HidePanel(rig.HeaderFill);
            HidePanel(rig.HeaderEmblem);
            HideText(rig.HeaderTopText);
            HideText(rig.HeaderMidText);
            HideText(rig.HeaderBotText);
            HidePanel(rig.StationBoxBorder);
            HidePanel(rig.StationBoxFill);
            HideText(rig.StationBoxCaption);
            HideText(rig.StationBoxName);
            HidePanel(rig.ClockBorder);
            HidePanel(rig.ClockFill);
            HidePanel(rig.ClockTopRule);
            HideText(rig.ClockTime);
            HideText(rig.ClockDate);
            HideText(rig.ClockSub);
            HideText(rig.TickerSubText);
            HidePanel(rig.TrainBarBg);
            HidePanel(rig.TrainBarTopRule);
            for (int i = 0; i < 2; i++) {
                HidePanel(rig.CardBorders[i]);
                HidePanel(rig.CardFills[i]);
                HidePanel(rig.CardDividers[i]);
                HideText(rig.CardCaptions[i]);
            }

            if (string.Equals(city, "shenzhen", StringComparison.OrdinalIgnoreCase)) {
                Color iceBg = Hex(0xd8e6f5), crimson = Hex(0xcc2238), ink = Hex(0x162942), deepBlue = Hex(0x173154), heroRed = Hex(0xd6242c);
                rig.Camera.backgroundColor = iceBg;
                SetPanel(rig.SidebarBg, true, 0f, 0f, 240f, 482f, iceBg);
                // Top clock/date box.
                SetPanel(rig.HeaderBorder, true, 0f, 0f, 240f, 92f, crimson);
                SetPanel(rig.HeaderFill, true, 2f, 2f, 236f, 88f, Hex(0xdbe8f6));
                SetTextBox(rig.HeaderTopText, true, face, data.Clock, 38, FontStyle.Bold, ink, TextAnchor.MiddleCenter, 8f, 8f, 224f, 46f);
                SetTextBox(rig.HeaderBotText, !string.IsNullOrEmpty(data.Date), face, data.Date, 17, FontStyle.Bold, ink, TextAnchor.MiddleCenter, 8f, 56f, 224f, 28f);
                // Row 1 tall hero arrival card & Row 2 compact card.
                for (int i = 0; i < 2; i++) {
                    float y = i == 0 ? 92f : 326f;
                    float h = i == 0 ? 234f : 156f;
                    var arr = arrivals != null && i < arrivals.Length ? arrivals[i] : default;
                    string statusText = data.HasLine ? words.StatusText(arr) : words.NoServices;
                    SetPanel(rig.CardBorders[i], true, 0f, y, 240f, h, crimson);
                    SetPanel(rig.CardFills[i], true, 2f, y + 2f, 236f, h - 4f, iceBg);
                    SetTextBox(rig.CardLabels[i], true, face, words.ShortCardLabel(i), i == 0 ? 20 : 18, FontStyle.Bold, deepBlue, TextAnchor.MiddleCenter, 10f, y + 12f, 220f, 28f);
                    string dest = i == 0 ? (words.Toward + " " + terminus) : terminus;
                    SetTextBox(rig.CardTermini[i], true, face, dest, i == 0 ? 26 : 23, FontStyle.Bold, deepBlue, TextAnchor.MiddleCenter, 10f, y + 44f, 220f, 38f);
                    if (i == 0) {
                        SetTextBox(rig.CardCaptions[i], true, face, words.ArriveAfter, 15, FontStyle.Normal, Hex(0x4a6584), TextAnchor.MiddleCenter, 10f, y + 96f, 220f, 22f);
                        SetTextBox(rig.CardStatuses[i], true, face, statusText, 48, FontStyle.Bold, heroRed, TextAnchor.MiddleCenter, 10f, y + 128f, 220f, 72f);
                    } else {
                        SetTextBox(rig.CardStatuses[i], true, face, statusText, 34, FontStyle.Bold, heroRed, TextAnchor.MiddleCenter, 10f, y + 90f, 220f, 50f);
                    }
                }
                // Right ticker (`240..960, 443..482`).
                SetPanel(rig.TickerBg, true, 240f, 443f, 720f, 39f, Hex(0xe8f0f9));
                SetPanel(rig.TickerTopRule, true, 240f, 443f, 720f, 2f, crimson);
                SetTextBox(rig.TickerText, true, face, JoinSpaced(words.WelcomeFor("shenzhen"), data.Line, data.Station),
                    20, FontStyle.Bold, Hex(0x18304d), TextAnchor.MiddleLeft, 256f, 445f, 688f, 37f);
                // Bottom 6-car bar (`0..960, 482..540`).
                SetPanel(rig.TrainBarBg, true, 0f, 482f, Width, 58f, iceBg);
                SetPanel(rig.TrainBarTopRule, true, 0f, 482f, Width, 2f, crimson);
                ConfigureTrainBar6(rig.TrainChassis, rig.CarTiles, rig.CarStrips, rig.CarNumbers, face,
                    true, 24f, 489f, Width - 48f, 46f, Hex(0x1a6ed8), Hex(0xe6f2fc), true, Hex(0x14b54a), ink);
            } else if (string.Equals(city, "beijing", StringComparison.OrdinalIgnoreCase)) {
                Color steelBlue = Hex(0x5d87c2);
                rig.Camera.backgroundColor = steelBlue;
                SetPanel(rig.SidebarBg, true, 0f, 0f, 240f, 443f, steelBlue);
                SetPanel(rig.SidebarSeam, true, 238.5f, 0f, 1.5f, Height, Color.white);
                // Navy brand pill + terminus header (`0..240, 0..124`).
                SetPanel(rig.HeaderEmblem, true, 14f, 12f, 212f, 36f, Hex(0x0c2c5e), rounded);
                string pill = string.IsNullOrEmpty(data.Line) ? words.BrandFor("beijing") : (words.BrandFor("beijing") + " · " + data.Line);
                SetTextBox(rig.HeaderTopText, true, face, pill, 18, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 20f, 12f, 200f, 36f);
                SetTextBox(rig.HeaderMidText, true, face, words.Toward, 15, FontStyle.Bold, Hex(0xdceaff), TextAnchor.MiddleCenter, 12f, 54f, 216f, 22f);
                SetTextBox(rig.HeaderBotText, true, face, terminus, 28, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 10f, 78f, 220f, 40f);
                // Rows 1 & 2 separated ONLY by crisp 1.5px white hairlines.
                float rowH = (443f - 124f) * 0.5f;
                for (int i = 0; i < 2; i++) {
                    float ry = 124f + i * rowH;
                    var arr = arrivals != null && i < arrivals.Length ? arrivals[i] : default;
                    string statusText = data.HasLine ? words.StatusText(arr) : words.NoServices;
                    Color valCol = data.HasLine && arr.Present && (arr.AtPlatform || arr.Arriving) ? Hex(0xffe066) : Color.white;
                    SetPanel(rig.CardDividers[i], true, 0f, ry, 240f, 1.5f, Color.white);
                    SetTextBox(rig.CardLabels[i], true, face, words.ShortCardLabel(i), 18, FontStyle.Bold, Hex(0xe5f0ff), TextAnchor.MiddleCenter, 10f, ry + 12f, 220f, 26f);
                    SetTextBox(rig.CardTermini[i], true, face, terminus, 24, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 10f, ry + 44f, 220f, 36f);
                    SetTextBox(rig.CardStatuses[i], true, face, statusText, 38, FontStyle.Bold, valCol, TextAnchor.MiddleCenter, 10f, ry + 88f, 220f, 54f);
                }
                // Bottom-left clock (`0..240, 443..540`).
                SetPanel(rig.ClockFill, true, 0f, 443f, 240f, 97f, Hex(0x4d77b2));
                SetPanel(rig.ClockTopRule, true, 0f, 443f, 240f, 1.5f, Color.white);
                SetTextBox(rig.ClockTime, true, face, data.Clock, 38, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 10f, 454f, 220f, 46f);
                SetTextBox(rig.ClockDate, !string.IsNullOrEmpty(data.Date), face, data.Date, 18, FontStyle.Normal, Hex(0xdceaff), TextAnchor.MiddleCenter, 10f, 502f, 220f, 28f);
                // Bottom-right ticker (`240..960, 443..540`).
                SetPanel(rig.TickerBg, true, 240f, 443f, 720f, 97f, Hex(0x0c2a58));
                SetPanel(rig.TickerTopRule, true, 240f, 443f, 720f, 1.5f, Color.white);
                SetTextBox(rig.TickerText, true, face, JoinSpaced(words.WelcomeFor("beijing"), data.Station),
                    24, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft, 258f, 452f, 684f, 40f);
                SetTextBox(rig.TickerSubText, true, face, words.Courtesy,
                    20, FontStyle.Normal, Hex(0xcfe2ff), TextAnchor.MiddleLeft, 258f, 494f, 684f, 36f);
                ConfigureTrainBar6(rig.TrainChassis, rig.CarTiles, rig.CarStrips, rig.CarNumbers, face,
                    false, 0f, 0f, 10f, 10f, Color.black, Color.black, false, Color.black, Color.white);
            } else if (string.Equals(city, "nanjing", StringComparison.OrdinalIgnoreCase)) {
                Color ground = Hex(0x111316), crimson = Hex(0xb82218), rim = Hex(0xdce4ee);
                rig.Camera.backgroundColor = ground;
                SetPanel(rig.SidebarBg, true, 0f, 0f, 240f, Height, ground);
                // Card 0: Clock, date & station name.
                SetPanel(rig.HeaderBorder, true, 10f, 12f, 220f, 136f, rim, rounded);
                SetPanel(rig.HeaderFill, true, 12f, 14f, 216f, 132f, crimson, rounded);
                SetTextBox(rig.HeaderTopText, true, face, data.Clock, 38, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 18f, 20f, 204f, 46f);
                SetTextBox(rig.HeaderMidText, !string.IsNullOrEmpty(data.Date), face, data.Date, 17, FontStyle.Bold, Hex(0xf5dce0), TextAnchor.MiddleCenter, 18f, 66f, 204f, 26f);
                SetTextBox(rig.HeaderBotText, !string.IsNullOrEmpty(data.Station), face, data.Station, 23, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 18f, 96f, 204f, 40f);
                // Cards 1 & 2.
                for (int i = 0; i < 2; i++) {
                    float y = i == 0 ? 160f : 354f;
                    float h = i == 0 ? 182f : 174f;
                    var arr = arrivals != null && i < arrivals.Length ? arrivals[i] : default;
                    string statusText = data.HasLine ? words.StatusText(arr) : words.NoServices;
                    SetPanel(rig.CardBorders[i], true, 10f, y, 220f, h, rim, rounded);
                    SetPanel(rig.CardFills[i], true, 12f, y + 2f, 216f, h - 4f, crimson, rounded);
                    SetTextBox(rig.CardLabels[i], true, face, words.ShortCardLabel(i), 18, FontStyle.Bold, Hex(0xf8dde0), TextAnchor.MiddleCenter, 18f, y + 12f, 204f, 28f);
                    SetTextBox(rig.CardStatuses[i], true, face, statusText, 40, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 16f, y + 48f, 208f, 60f);
                    SetTextBox(rig.CardTermini[i], true, face, words.Toward + " " + terminus, 22, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 16f, y + h - 50f, 208f, 36f);
                }
                // Bottom-right deep crimson ticker (`240..960, 443..540`).
                SetPanel(rig.TickerBg, true, 240f, 443f, 720f, 97f, Hex(0x981914));
                SetPanel(rig.TickerTopRule, true, 240f, 443f, 720f, 2f, rim);
                SetTextBox(rig.TickerText, true, face, JoinSpaced(words.WelcomeFor("nanjing"), data.Line, data.Station),
                    24, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft, 258f, 452f, 684f, 40f);
                SetTextBox(rig.TickerSubText, true, face, words.Courtesy,
                    20, FontStyle.Normal, Hex(0xf8e1e2), TextAnchor.MiddleLeft, 258f, 494f, 684f, 36f);
                ConfigureTrainBar6(rig.TrainChassis, rig.CarTiles, rig.CarStrips, rig.CarNumbers, face,
                    false, 0f, 0f, 10f, 10f, Color.black, Color.black, false, Color.black, Color.white);
            } else if (string.Equals(city, "tianjin", StringComparison.OrdinalIgnoreCase)) {
                Color navy = Hex(0x0a1530), cobalt = Hex(0x0e4ad4), rim = Hex(0x5ea4ff), yellow = Hex(0xffe629);
                rig.Camera.backgroundColor = navy;
                SetPanel(rig.SidebarBg, true, 0f, 0f, 240f, 482f, navy);
                for (int i = 0; i < 2; i++) {
                    float y = i == 0 ? 10f : 182f;
                    var arr = arrivals != null && i < arrivals.Length ? arrivals[i] : default;
                    string statusText = data.HasLine ? words.StatusText(arr) : words.NoServices;
                    SetPanel(rig.CardBorders[i], true, 10f, y, 220f, 162f, rim, rounded);
                    SetPanel(rig.CardFills[i], true, 12f, y + 2f, 216f, 158f, cobalt, rounded);
                    SetTextBox(rig.CardLabels[i], true, face, words.ShortCardLabel(i), 18, FontStyle.Bold, Hex(0xd8ebff), TextAnchor.MiddleCenter, 18f, y + 10f, 204f, 26f);
                    SetTextBox(rig.CardTermini[i], true, face, terminus, 24, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 16f, y + 40f, 208f, 36f);
                    SetTextBox(rig.CardStatuses[i], true, face, statusText, 42, FontStyle.Bold, yellow, TextAnchor.MiddleCenter, 16f, y + 82f, 208f, 62f);
                }
                // Card 3: Clock & Date.
                SetPanel(rig.ClockBorder, true, 10f, 354f, 220f, 118f, rim, rounded);
                SetPanel(rig.ClockFill, true, 12f, 356f, 216f, 114f, cobalt, rounded);
                SetTextBox(rig.ClockTime, true, face, data.Clock, 38, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 18f, 362f, 204f, 46f);
                SetTextBox(rig.ClockDate, !string.IsNullOrEmpty(data.Date), face, data.Date, 18, FontStyle.Bold, Hex(0xd8ebff), TextAnchor.MiddleCenter, 18f, 410f, 204f, 26f);
                SetTextBox(rig.ClockSub, !string.IsNullOrEmpty(data.Station), face, data.Station, 17, FontStyle.Normal, Color.white, TextAnchor.MiddleCenter, 18f, 438f, 204f, 26f);
                // Right ticker (`240..960, 443..482`).
                SetPanel(rig.TickerBg, true, 240f, 443f, 720f, 39f, Hex(0x0b1a42));
                SetPanel(rig.TickerTopRule, true, 240f, 443f, 720f, 2f, Hex(0x4c8bf5));
                SetTextBox(rig.TickerText, true, face, JoinSpaced(words.WelcomeFor("tianjin"), data.Station, words.Courtesy),
                    20, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft, 256f, 445f, 688f, 37f);
                // Bottom 6-car bar (`0..960, 482..540`).
                SetPanel(rig.TrainBarBg, true, 0f, 482f, Width, 58f, navy);
                ConfigureTrainBar6(rig.TrainChassis, rig.CarTiles, rig.CarStrips, rig.CarNumbers, face,
                    true, 24f, 488f, Width - 48f, 46f, Hex(0x0b3cb5), Hex(0x36a2f5), true, Hex(0x32e84b), Color.white);
            } else {
                // Xi'an: royal indigo-violet chrome + frosted indigo station & arrival cards + mint-green 6-car bar.
                Color indigo = Hex(0x3b55c8), frosted = Hex(0x526be0), rim = Hex(0x9eb4f7), softText = Hex(0xdce5ff);
                rig.Camera.backgroundColor = indigo;
                SetPanel(rig.SidebarBg, true, 0f, 0f, 240f, 482f, indigo);
                SetPanel(rig.HeaderEmblem, true, 18f, 16f, 20f, 20f, Color.white, rounded);
                SetTextBox(rig.HeaderTopText, true, face, words.BrandFor("xian"), 20, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft, 46f, 10f, 184f, 32f);
                SetTextBox(rig.HeaderMidText, true, face, data.Clock, 34, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 12f, 44f, 216f, 40f);
                SetTextBox(rig.HeaderBotText, !string.IsNullOrEmpty(data.Date), face, data.Date, 16, FontStyle.Normal, softText, TextAnchor.MiddleCenter, 12f, 82f, 216f, 22f);
                // Frosted `本站` station box (`10..230, 110..176`).
                SetPanel(rig.StationBoxBorder, true, 10f, 110f, 220f, 66f, rim, rounded);
                SetPanel(rig.StationBoxFill, true, 11.5f, 111.5f, 217f, 63f, frosted, rounded);
                SetTextBox(rig.StationBoxCaption, true, face, words.ThisStation, 15, FontStyle.Bold, softText, TextAnchor.MiddleCenter, 16f, 114f, 208f, 22f);
                SetTextBox(rig.StationBoxName, true, face, string.IsNullOrEmpty(data.Station) ? words.BrandFor("xian") : data.Station,
                    24, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 16f, 136f, 208f, 34f);
                // 2 frosted arrival cards (`186..326`, `336..474`).
                for (int i = 0; i < 2; i++) {
                    float y = i == 0 ? 186f : 336f;
                    float h = i == 0 ? 140f : 138f;
                    var arr = arrivals != null && i < arrivals.Length ? arrivals[i] : default;
                    string statusText = data.HasLine ? words.StatusText(arr) : words.NoServices;
                    Color valCol = data.HasLine && arr.Present && (arr.AtPlatform || arr.Arriving) ? Hex(0x7ef5b3) : Color.white;
                    SetPanel(rig.CardBorders[i], true, 10f, y, 220f, h, rim, rounded);
                    SetPanel(rig.CardFills[i], true, 11.5f, y + 1.5f, 217f, h - 3f, frosted, rounded);
                    SetTextBox(rig.CardLabels[i], true, face, words.ShortCardLabel(i), 16, FontStyle.Bold, softText, TextAnchor.MiddleCenter, 16f, y + 8f, 208f, 24f);
                    SetTextBox(rig.CardTermini[i], true, face, terminus, 24, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 16f, y + 34f, 208f, 36f);
                    SetTextBox(rig.CardStatuses[i], true, face, statusText, 36, FontStyle.Bold, valCol, TextAnchor.MiddleCenter, 16f, y + 76f, 208f, 50f);
                }
                // Right ticker (`240..960, 443..482`).
                SetPanel(rig.TickerBg, true, 240f, 443f, 720f, 39f, Hex(0x2a3ea6));
                SetPanel(rig.TickerTopRule, true, 240f, 443f, 720f, 1.5f, rim);
                SetTextBox(rig.TickerText, true, face, JoinSpaced(words.WelcomeFor("xian"), data.Line, words.Courtesy),
                    20, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft, 256f, 445f, 688f, 37f);
                // Bottom 6-car bar (`0..960, 482..540`).
                SetPanel(rig.TrainBarBg, true, 0f, 482f, Width, 58f, Hex(0x24348e));
                ConfigureTrainBar6(rig.TrainChassis, rig.CarTiles, rig.CarStrips, rig.CarNumbers, face,
                    true, 24f, 488f, Width - 48f, 46f, Hex(0x1d2b78), Hex(0x42e085), false, Color.black, Hex(0x142264));
            }

            RenderCanvas(rig.Camera, rig.CanvasObject, target);
        }

        static TopBarRightVideoRig EnsureTopBarRightRig() {
            if (pooledTopBarRightRig != null && pooledTopBarRightRig.IsAlive) {
                if (pooledTopBarRightRig.ScratchTarget == null || !pooledTopBarRightRig.ScratchTarget.IsCreated()) {
                    pooledTopBarRightRig.ScratchTarget = CreateScratchTarget();
                }
                return pooledTopBarRightRig;
            }
            pooledTopBarRightRig?.Dispose();
            var rig = new TopBarRightVideoRig { ScratchTarget = CreateScratchTarget() };
            SetupOffscreenRig("tv top-right plate", 3, Hex(0x252b35), out rig.CameraObject, out rig.Camera, out rig.CanvasObject);
            var root = rig.CanvasObject.transform;
            var font = StationUiFont();
            var zero = new PlateRect { X = 0f, Y = 0f, W = 10f, H = 10f };

            rig.SidebarBg = PanelImage(root, "tr sidebar", new PlateRect { X = 0f, Y = 49f, W = 240f, H = Height - 49f }, Hex(0x343a46), null);
            Panel(root, "tr aperture", new PlateRect { X = 240f, Y = 49f, W = 720f, H = 442f }, Hex(0x080a0c), null);

            rig.TopBarLeftBg = PanelImage(root, "tr top left", zero, Hex(0x252b35), null);
            rig.TopBarRightBg = PanelImage(root, "tr top right", zero, Hex(0x1352a8), null);
            rig.TopBarBottomRule = PanelImage(root, "tr top rule", zero, Color.white, null);
            rig.BrandAccent = PanelImage(root, "tr accent", zero, Color.blue, RoundedSprite());
            rig.LineBadgeBg = PanelImage(root, "tr line bg", zero, Color.blue, RoundedSprite());
            rig.LineBadgeText = Row(root, font, "", 17, zero, FontStyle.Bold, Color.white);
            rig.BrandText = Row(root, font, "", 20, zero, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft);
            rig.TopStationText = Row(root, font, "", 24, zero, FontStyle.Bold, Color.white);
            rig.TopDateText = Row(root, font, "", 17, zero, FontStyle.Bold, Color.white, TextAnchor.MiddleRight);
            rig.TopClockText = Row(root, font, "", 25, zero, FontStyle.Bold, Color.white, TextAnchor.MiddleRight);

            for (int i = 0; i < 3; i++) {
                rig.RowBgs[i] = PanelImage(root, "tr row bg " + i, zero, Hex(0x1c68c9), null);
                rig.RowDividers[i] = PanelImage(root, "tr row div " + i, zero, Color.white, null);
                rig.RowLabels[i] = Row(root, font, "", 18, zero, FontStyle.Bold, Color.white);
                rig.RowSubLabels[i] = Row(root, font, "", 15, zero, FontStyle.Normal, Color.white);
                rig.RowTermini[i] = Row(root, font, "", 26, zero, FontStyle.Bold, Color.white);
                rig.RowStatuses[i] = Row(root, font, "", 40, zero, FontStyle.Bold, Color.white);
            }

            rig.ChengduLineStrip = PanelImage(root, "tr cd strip", new PlateRect { X = 214f, Y = 49f, W = 26f, H = 491f }, Hex(0x006bb1), null);
            rig.WuhanGoldBand = PanelImage(root, "tr wh gold", new PlateRect { X = 0f, Y = 465f, W = 240f, H = 26f }, Hex(0xd6aa3b), null);

            rig.BottomLeftBg = PanelImage(root, "tr bot left", zero, Hex(0x2568c4), null);
            rig.BottomRightBg = PanelImage(root, "tr bot right", zero, Hex(0xe5a435), null);
            rig.BottomTopRule = PanelImage(root, "tr bot rule", zero, Color.white, null);
            rig.BottomLeftText = Row(root, font, "", 20, zero, FontStyle.Bold, Color.white);
            rig.BottomTickerText = Row(root, font, "", 21, zero, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft);

            rig.TrainChassis = PanelImage(root, "tr bar chassis", zero, Hex(0x1b67c9), RoundedSprite());
            for (int i = 0; i < 6; i++) {
                rig.CarTiles[i] = PanelImage(root, "tr car " + i, zero, Hex(0x22c56e), RoundedSprite());
                rig.CarNumbers[i] = Row(root, font, CarDigits[i], 15, zero, FontStyle.Bold, Color.white);
            }

            rig.CanvasObject.SetActive(false);
            pooledTopBarRightRig = rig;
            return rig;
        }

        static void PopulateAndRenderTopBarRight(TopBarRightVideoRig rig, string city, PlateData data, Font font, RenderTexture target) {
            var face = font != null ? font : StationUiFont();
            var words = StationDisplayWords.For(data.Locale);
            var arrivals = data.Arrivals;
            string terminus = data.HasLine ? data.Terminus : words.NoLines;
            var rounded = RoundedSprite();

            HidePanel(rig.TopBarRightBg);
            HidePanel(rig.TopBarBottomRule);
            HidePanel(rig.BrandAccent);
            HidePanel(rig.LineBadgeBg);
            HideText(rig.LineBadgeText);
            HidePanel(rig.ChengduLineStrip);
            HidePanel(rig.WuhanGoldBand);
            HidePanel(rig.BottomLeftBg);
            HidePanel(rig.BottomTopRule);
            HideText(rig.BottomLeftText);
            HideText(rig.BottomTickerText);
            for (int i = 0; i < 3; i++) {
                HidePanel(rig.RowBgs[i]);
                HidePanel(rig.RowDividers[i]);
                HideText(rig.RowLabels[i]);
                HideText(rig.RowSubLabels[i]);
                HideText(rig.RowTermini[i]);
                HideText(rig.RowStatuses[i]);
            }

            if (string.Equals(city, "chengdu", StringComparison.OrdinalIgnoreCase)) {
                Color charcoal = Hex(0x252b35), slate = Hex(0x343a46), divider = Hex(0x1a1e26), amber = Hex(0xeea236);
                Color lineCol = data.HasLine ? data.Accent : Hex(0x006bb1);
                rig.Camera.backgroundColor = slate;
                SetPanel(rig.SidebarBg, true, 0f, 49f, 240f, 491f, slate);
                // Top charcoal bar (`0..49`).
                SetPanel(rig.TopBarLeftBg, true, 0f, 0f, Width, 49f, charcoal);
                SetPanel(rig.TopBarBottomRule, true, 0f, 47f, Width, 2f, divider);
                SetPanel(rig.BrandAccent, true, 12f, 9f, 44f, 30f, Hex(0x006bb1), rounded);
                SetTextBox(rig.BrandText, true, face, words.BrandFor("chengdu"), 21, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft, 66f, 6f, 126f, 36f);
                if (data.HasLine && !string.IsNullOrEmpty(data.Line)) {
                    SetPanel(rig.LineBadgeBg, true, 198f, 10f, 88f, 28f, lineCol, rounded);
                    SetTextBox(rig.LineBadgeText, true, face, data.Line, 17, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 202f, 10f, 80f, 28f);
                }
                SetTextBox(rig.TopStationText, !string.IsNullOrEmpty(data.Station), face, data.Station, 23, FontStyle.Bold, Hex(0xeef2f7), TextAnchor.MiddleCenter, 340f, 6f, 340f, 36f);
                SetTextBox(rig.TopDateText, !string.IsNullOrEmpty(data.Date), face, data.Date, 17, FontStyle.Bold, amber, TextAnchor.MiddleRight, 724f, 6f, 114f, 36f);
                SetTextBox(rig.TopClockText, true, face, data.Clock, 26, FontStyle.Bold, amber, TextAnchor.MiddleRight, 842f, 6f, 102f, 36f);
                // Left 3-row sidebar + right edge line-colour strip (`214..240`).
                SetPanel(rig.ChengduLineStrip, true, 214f, 49f, 26f, 491f, lineCol);
                float rowH = (Height - 49f) / 3f;
                for (int i = 0; i < 3; i++) {
                    float ry = 49f + i * rowH;
                    var arr = arrivals != null && i < arrivals.Length ? arrivals[i] : default;
                    string statusText = data.HasLine ? words.StatusText(arr) : words.NoServices;
                    if (i > 0) SetPanel(rig.RowDividers[i], true, 0f, ry, 214f, 2f, divider);
                    SetTextBox(rig.RowLabels[i], true, face, words.ShortCardLabel(i), 18, FontStyle.Bold, amber, TextAnchor.MiddleCenter, 8f, ry + 12f, 198f, 28f);
                    SetTextBox(rig.RowTermini[i], true, face, terminus, 25, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 8f, ry + 46f, 198f, 38f);
                    SetTextBox(rig.RowStatuses[i], true, face, statusText, 36, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 8f, ry + 94f, 198f, 52f);
                }
                // Golden-amber bottom-right ticker (`240..960, 491..540`).
                SetPanel(rig.BottomRightBg, true, 240f, 491f, 720f, 49f, Hex(0xe5a435));
                SetTextBox(rig.BottomTickerText, true, face, JoinSpaced(words.WelcomeFor("chengdu"), words.Courtesy),
                    22, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft, 258f, 493f, 684f, 45f);
                ConfigureTrainBar6(rig.TrainChassis, rig.CarTiles, null, rig.CarNumbers, face,
                    false, 0f, 0f, 10f, 10f, Color.black, Color.black, false, Color.black, Color.white);
            } else if (string.Equals(city, "wuhan", StringComparison.OrdinalIgnoreCase)) {
                Color ivory = Hex(0xeaeff5), navy = Hex(0x162d50), cobalt = Hex(0x1249a8);
                Color lineCol = data.HasLine ? data.Accent : Hex(0x0067a1);
                rig.Camera.backgroundColor = ivory;
                SetPanel(rig.SidebarBg, true, 0f, 49f, 240f, 416f, ivory);
                // Top cobalt-navy bar (`0..49`) with `#4ca4e8` 3px bottom accent line.
                SetPanel(rig.TopBarLeftBg, true, 0f, 0f, Width, 49f, Hex(0x123c7d));
                SetPanel(rig.TopBarBottomRule, true, 0f, 46f, Width, 3f, Hex(0x4ca4e8));
                SetPanel(rig.LineBadgeBg, true, 12f, 9f, 86f, 30f, lineCol, rounded);
                SetTextBox(rig.LineBadgeText, true, face, string.IsNullOrEmpty(data.Line) ? words.BrandFor("wuhan") : data.Line,
                    17, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 16f, 9f, 78f, 30f);
                SetTextBox(rig.BrandText, true, face, words.BrandFor("wuhan"), 19, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft, 108f, 6f, 140f, 36f);
                SetTextBox(rig.TopStationText, !string.IsNullOrEmpty(data.Station), face, data.Station, 24, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 320f, 6f, 320f, 36f);
                SetTextBox(rig.TopDateText, !string.IsNullOrEmpty(data.Date), face, data.Date, 17, FontStyle.Bold, Color.white, TextAnchor.MiddleRight, 724f, 6f, 114f, 36f);
                SetTextBox(rig.TopClockText, true, face, data.Clock, 24, FontStyle.Bold, Color.white, TextAnchor.MiddleRight, 842f, 6f, 102f, 36f);
                // Left pale ivory 2-row sidebar (`49..465`) + warm-gold band (`465..491`).
                float rowH = (465f - 49f) * 0.5f;
                for (int i = 0; i < 2; i++) {
                    float ry = 49f + i * rowH;
                    var arr = arrivals != null && i < arrivals.Length ? arrivals[i] : default;
                    string statusText = data.HasLine ? words.StatusText(arr) : words.NoServices;
                    if (i > 0) SetPanel(rig.RowDividers[i], true, 10f, ry, 220f, 1.5f, Hex(0xc5d2e2));
                    SetTextBox(rig.RowLabels[i], true, face, words.ShortCardLabel(i), 19, FontStyle.Bold, navy, TextAnchor.MiddleCenter, 10f, ry + 14f, 220f, 28f);
                    SetTextBox(rig.RowSubLabels[i], true, face, words.Toward, 15, FontStyle.Normal, Hex(0x3a5375), TextAnchor.MiddleCenter, 10f, ry + 46f, 220f, 22f);
                    SetTextBox(rig.RowTermini[i], true, face, terminus, 28, FontStyle.Bold, navy, TextAnchor.MiddleCenter, 10f, ry + 72f, 220f, 40f);
                    SetTextBox(rig.RowStatuses[i], true, face, statusText, 40, FontStyle.Bold, cobalt, TextAnchor.MiddleCenter, 10f, ry + 124f, 220f, 58f);
                }
                SetPanel(rig.WuhanGoldBand, true, 0f, 465f, 240f, 26f, Hex(0xd6aa3b));
                // Bottom full-width strip (`491..540`).
                SetPanel(rig.BottomLeftBg, true, 0f, 491f, 240f, 49f, Hex(0x2568c4));
                SetTextBox(rig.BottomLeftText, true, face, string.IsNullOrEmpty(data.Station) ? words.ThisStation : data.Station,
                    22, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 10f, 493f, 220f, 45f);
                SetPanel(rig.BottomRightBg, true, 240f, 491f, 720f, 49f, Hex(0x144ca4));
                SetTextBox(rig.BottomTickerText, true, face, JoinSpaced(words.WelcomeFor("wuhan"), words.Courtesy),
                    21, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft, 258f, 493f, 684f, 45f);
                ConfigureTrainBar6(rig.TrainChassis, rig.CarTiles, null, rig.CarNumbers, face,
                    false, 0f, 0f, 10f, 10f, Color.black, Color.black, false, Color.black, Color.white);
            } else {
                // Zhengzhou 2025 PIDS: split white/royal-blue header, cobalt 2-card sidebar, ice-white 6-car bar.
                Color cobalt = Hex(0x1c68c9), deepBlue = Hex(0x1352a8), iceWhite = Hex(0xe8f1fb);
                Color lineCol = data.HasLine ? data.Accent : Hex(0xe60012);
                rig.Camera.backgroundColor = cobalt;
                SetPanel(rig.SidebarBg, true, 0f, 49f, 240f, 442f, cobalt);
                // Split top header (`0..240` white `#f7f9fc`, `240..960` royal blue `#1352a8`).
                SetPanel(rig.TopBarLeftBg, true, 0f, 0f, 240f, 49f, Hex(0xf7f9fc));
                SetPanel(rig.TopBarRightBg, true, 240f, 0f, 720f, 49f, deepBlue);
                SetPanel(rig.BrandAccent, true, 10f, 11f, 26f, 26f, Hex(0xc99a45), rounded);
                SetTextBox(rig.BrandText, true, face, words.BrandFor("zhengzhou"), 17, FontStyle.Bold, deepBlue, TextAnchor.MiddleLeft, 42f, 6f, 104f, 36f);
                if (data.HasLine && !string.IsNullOrEmpty(data.Line)) {
                    SetPanel(rig.LineBadgeBg, true, 152f, 10f, 78f, 28f, lineCol, rounded);
                    SetTextBox(rig.LineBadgeText, true, face, data.Line, 16, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 156f, 10f, 70f, 28f);
                }
                SetTextBox(rig.TopStationText, !string.IsNullOrEmpty(data.Station), face, data.Station, 24, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft, 260f, 6f, 360f, 36f);
                SetTextBox(rig.TopDateText, !string.IsNullOrEmpty(data.Date), face, data.Date, 17, FontStyle.Normal, Hex(0xdbeaff), TextAnchor.MiddleRight, 724f, 6f, 114f, 36f);
                SetTextBox(rig.TopClockText, true, face, data.Clock, 25, FontStyle.Bold, Color.white, TextAnchor.MiddleRight, 842f, 6f, 102f, 36f);
                // Left royal-cobalt 2-card sidebar (`49..270` hero yellow, `270..491` white).
                float midY = 270f;
                SetPanel(rig.RowBgs[0], true, 0f, 49f, 240f, midY - 49f, Hex(0x1557b3));
                SetPanel(rig.RowBgs[1], true, 0f, midY, 240f, 491f - midY, cobalt);
                SetPanel(rig.RowDividers[1], true, 10f, midY, 220f, 1.5f, Color.white);
                for (int i = 0; i < 2; i++) {
                    float y = i == 0 ? 49f : midY;
                    Color countCol = i == 0 ? Hex(0xffe234) : Color.white;
                    int countSize = i == 0 ? 44 : 38;
                    var arr = arrivals != null && i < arrivals.Length ? arrivals[i] : default;
                    string statusText = data.HasLine ? words.StatusText(arr) : words.NoServices;
                    SetTextBox(rig.RowLabels[i], true, face, words.ShortCardLabel(i), 19, FontStyle.Bold, Hex(0xdbeaff), TextAnchor.MiddleCenter, 10f, y + 16f, 220f, 28f);
                    SetTextBox(rig.RowTermini[i], true, face, terminus, 27, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 10f, y + 54f, 220f, 40f);
                    SetTextBox(rig.RowStatuses[i], true, face, statusText, countSize, FontStyle.Bold, countCol, TextAnchor.MiddleCenter, 10f, y + 118f, 220f, 66f);
                }
                // Bottom ice-white 6-car bar (`491..540`).
                SetPanel(rig.BottomLeftBg, true, 0f, 491f, Width, 49f, iceWhite);
                HidePanel(rig.BottomRightBg);
                SetPanel(rig.BottomTopRule, true, 0f, 491f, Width, 2f, Hex(0x1b67c9));
                SetTextBox(rig.BottomLeftText, true, face, JoinSpaced(words.WelcomeFor("zhengzhou"), data.Station),
                    20, FontStyle.Bold, Hex(0x153b73), TextAnchor.MiddleLeft, 16f, 493f, 386f, 45f);
                ConfigureTrainBar6(rig.TrainChassis, rig.CarTiles, null, rig.CarNumbers, face,
                    true, 416f, 499f, Width - 432f, 35f, Hex(0x1b67c9), Hex(0x22c56e), false, Color.black, Color.white);
            }

            RenderCanvas(rig.Camera, rig.CanvasObject, target);
        }

        static TopBarLeftVideoRig EnsureTopBarLeftRig() {
            if (pooledTopBarLeftRig != null && pooledTopBarLeftRig.IsAlive) {
                if (pooledTopBarLeftRig.ScratchTarget == null || !pooledTopBarLeftRig.ScratchTarget.IsCreated()) {
                    pooledTopBarLeftRig.ScratchTarget = CreateScratchTarget();
                }
                return pooledTopBarLeftRig;
            }
            pooledTopBarLeftRig?.Dispose();
            var rig = new TopBarLeftVideoRig { ScratchTarget = CreateScratchTarget() };
            SetupOffscreenRig("tv top-left plate", 4, Hex(0x1066c4), out rig.CameraObject, out rig.Camera, out rig.CanvasObject);
            var root = rig.CanvasObject.transform;
            var font = StationUiFont();
            var zero = new PlateRect { X = 0f, Y = 0f, W = 10f, H = 10f };

            rig.SidebarBg = PanelImage(root, "tl sidebar", new PlateRect { X = 720f, Y = 49f, W = 240f, H = 442f }, Hex(0x0e5cb8), null);
            Panel(root, "tl aperture", new PlateRect { X = 0f, Y = 49f, W = 720f, H = 442f }, Hex(0x080a0c), null);

            rig.TopBarBg = PanelImage(root, "tl top bg", new PlateRect { X = 0f, Y = 0f, W = Width, H = 49f }, Hex(0x1066c4), null);
            rig.TopBarBottomRule = PanelImage(root, "tl top rule", zero, Color.white, null);
            rig.Emblem = PanelImage(root, "tl emblem", zero, Hex(0xe60012), RoundedSprite());
            rig.LineBadgeBg = PanelImage(root, "tl line bg", zero, Hex(0xe3002b), null);
            rig.LineBadgeText = Row(root, font, "", 19, zero, FontStyle.Bold, Color.white);
            rig.BrandText = Row(root, font, "", 19, zero, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft);
            rig.TopStationText = Row(root, font, "", 24, zero, FontStyle.Bold, Color.white);
            rig.TopDateText = Row(root, font, "", 17, zero, FontStyle.Normal, Color.white, TextAnchor.MiddleRight);
            rig.TopClockText = Row(root, font, "", 25, zero, FontStyle.Bold, Color.white, TextAnchor.MiddleRight);

            rig.SidebarLeftRule = PanelImage(root, "tl side rule", zero, Hex(0x66c2ff), null);
            for (int i = 0; i < 3; i++) {
                rig.RowTopRules[i] = PanelImage(root, "tl row top " + i, zero, Color.white, null);
                rig.RowLeftBrackets[i] = PanelImage(root, "tl row left " + i, zero, Color.white, null);
                rig.RowBotTicks[i] = PanelImage(root, "tl row bot " + i, zero, Color.white, null);
                rig.RowLabels[i] = Row(root, font, "", 17, zero, FontStyle.Bold, Color.white);
                rig.RowTermini[i] = Row(root, font, "", 24, zero, FontStyle.Bold, Color.white);
                rig.RowStatuses[i] = Row(root, font, "", 36, zero, FontStyle.Bold, Color.white);
            }

            rig.BottomBg = PanelImage(root, "tl bot bg", new PlateRect { X = 0f, Y = 491f, W = Width, H = 49f }, Hex(0x072b5e), null);
            rig.BottomTopRule = PanelImage(root, "tl bot rule", zero, Color.white, null);
            rig.BottomSplitRule = PanelImage(root, "tl bot split", zero, Hex(0x66c2ff), null);
            rig.BottomTickerText = Row(root, font, "", 20, zero, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft);

            rig.TrainChassis = PanelImage(root, "tl bar chassis", zero, Hex(0x0c3f84), RoundedSprite());
            for (int i = 0; i < 6; i++) {
                rig.CarTiles[i] = PanelImage(root, "tl car " + i, zero, Hex(0x28d638), RoundedSprite());
                rig.CarNumbers[i] = Row(root, font, CarDigits[i], 15, zero, FontStyle.Bold, Hex(0x072b5e));
            }

            rig.CanvasObject.SetActive(false);
            pooledTopBarLeftRig = rig;
            return rig;
        }

        static void PopulateAndRenderTopBarLeft(TopBarLeftVideoRig rig, string city, PlateData data, Font font, RenderTexture target) {
            var face = font != null ? font : StationUiFont();
            var words = StationDisplayWords.For(data.Locale);
            var arrivals = data.Arrivals;
            string terminus = data.HasLine ? data.Terminus : words.NoLines;
            var rounded = RoundedSprite();

            HidePanel(rig.Emblem);
            HidePanel(rig.LineBadgeBg);
            HideText(rig.LineBadgeText);
            HideText(rig.BrandText);
            HidePanel(rig.SidebarLeftRule);
            HidePanel(rig.BottomSplitRule);
            for (int i = 0; i < 3; i++) {
                HidePanel(rig.RowTopRules[i]);
                HidePanel(rig.RowLeftBrackets[i]);
                HidePanel(rig.RowBotTicks[i]);
            }

            float rowH = 442f / 3f;
            if (string.Equals(city, "shanghai", StringComparison.OrdinalIgnoreCase)) {
                Color cobalt = Hex(0x1066c4), cellBg = Hex(0x0e5cb8), grid = Hex(0x66c2ff), cyan = Hex(0x33f2ff);
                Color lineCol = data.HasLine ? data.Accent : Hex(0xe3002b);
                rig.Camera.backgroundColor = cobalt;
                SetPanel(rig.TopBarBg, true, 0f, 0f, Width, 49f, cobalt);
                SetPanel(rig.TopBarBottomRule, true, 0f, 47.5f, Width, 1.5f, grid);
                // Sharp-square line-colour badge.
                SetPanel(rig.LineBadgeBg, true, 10f, 6f, 98f, 36f, lineCol, null);
                SetTextBox(rig.LineBadgeText, true, face, string.IsNullOrEmpty(data.Line) ? words.BrandFor("shanghai") : data.Line,
                    20, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 14f, 6f, 90f, 36f);
                if (data.HasLine && !string.IsNullOrEmpty(data.Line)) {
                    SetTextBox(rig.BrandText, true, face, words.BrandFor("shanghai"), 17, FontStyle.Bold, Hex(0xd9f1ff), TextAnchor.MiddleLeft, 120f, 6f, 140f, 36f);
                }
                SetTextBox(rig.TopStationText, !string.IsNullOrEmpty(data.Station), face, data.Station, 26, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 310f, 6f, 340f, 36f);
                SetTextBox(rig.TopDateText, !string.IsNullOrEmpty(data.Date), face, data.Date, 17, FontStyle.Normal, Hex(0xa8e8ff), TextAnchor.MiddleRight, 724f, 6f, 114f, 36f);
                SetTextBox(rig.TopClockText, true, face, data.Clock, 25, FontStyle.Bold, Color.white, TextAnchor.MiddleRight, 842f, 6f, 102f, 36f);

                // Right 3-train arrival column (`720..960, 49..491`).
                SetPanel(rig.SidebarBg, true, 720f, 49f, 240f, 442f, cellBg);
                SetPanel(rig.SidebarLeftRule, true, 720f, 49f, 1.5f, 442f, grid);
                for (int i = 0; i < 3; i++) {
                    float ry = 49f + i * rowH;
                    var arr = arrivals != null && i < arrivals.Length ? arrivals[i] : default;
                    string statusText = data.HasLine ? words.StatusText(arr) : words.NoServices;
                    if (i > 0) SetPanel(rig.RowTopRules[i], true, 720f, ry, 240f, 1.5f, grid);
                    SetTextBox(rig.RowLabels[i], true, face, words.ShortCardLabel(i), 17, FontStyle.Bold, Hex(0xd9f1ff), TextAnchor.MiddleCenter, 730f, ry + 8f, 220f, 26f);
                    SetTextBox(rig.RowTermini[i], true, face, terminus, 24, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 730f, ry + 36f, 220f, 36f);
                    SetTextBox(rig.RowStatuses[i], true, face, statusText, 36, FontStyle.Bold, cyan, TextAnchor.MiddleCenter, 730f, ry + 80f, 220f, 52f);
                }

                // Bottom full-width bar (`491..540`).
                SetPanel(rig.BottomBg, true, 0f, 491f, Width, 49f, Hex(0x072b5e));
                SetPanel(rig.BottomTopRule, true, 0f, 491f, Width, 1.5f, grid);
                SetPanel(rig.BottomSplitRule, true, 580f, 491f, 1.5f, 49f, grid);
                SetTextBox(rig.BottomTickerText, true, face, JoinSpaced(words.WelcomeFor("shanghai"), words.Courtesy),
                    20, FontStyle.Bold, Hex(0xeef7ff), TextAnchor.MiddleLeft, 16f, 493f, 550f, 45f);
                ConfigureTrainBar6(rig.TrainChassis, rig.CarTiles, null, rig.CarNumbers, face,
                    true, 594f, 499f, Width - 608f, 35f, Hex(0x0c3f84), Hex(0x28d638), false, Color.black, Hex(0x072b5e));
            } else {
                // Hangzhou: sleek near-black UI, C-bracket 3-row right column (red row 1, yellow rows 2-3), off-white ticker.
                Color ground = Hex(0x111315), silver = Hex(0xd8dfe6), rule = Hex(0xcfd4da);
                Color lineCol = data.HasLine ? data.Accent : Hex(0xdf4661);
                rig.Camera.backgroundColor = ground;
                SetPanel(rig.TopBarBg, true, 0f, 0f, Width, 49f, Hex(0x16181b));
                SetPanel(rig.TopBarBottomRule, true, 0f, 47f, Width, 2f, rule);
                SetPanel(rig.Emblem, true, 15f, 11f, 26f, 26f, Hex(0xe60012), rounded);
                SetTextBox(rig.BrandText, true, face, words.BrandFor("hangzhou"), 20, FontStyle.Bold, Color.white, TextAnchor.MiddleLeft, 48f, 6f, 124f, 36f);
                if (data.HasLine && !string.IsNullOrEmpty(data.Line)) {
                    SetPanel(rig.LineBadgeBg, true, 178f, 10f, 88f, 28f, lineCol, rounded);
                    SetTextBox(rig.LineBadgeText, true, face, data.Line, 17, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 182f, 10f, 80f, 28f);
                }
                SetTextBox(rig.TopStationText, !string.IsNullOrEmpty(data.Station), face, data.Station, 23, FontStyle.Bold, Color.white, TextAnchor.MiddleCenter, 340f, 6f, 320f, 36f);
                SetTextBox(rig.TopDateText, !string.IsNullOrEmpty(data.Date), face, data.Date, 17, FontStyle.Normal, Hex(0xd0d5dc), TextAnchor.MiddleRight, 724f, 6f, 114f, 36f);
                SetTextBox(rig.TopClockText, true, face, data.Clock, 25, FontStyle.Bold, Color.white, TextAnchor.MiddleRight, 842f, 6f, 102f, 36f);

                // Right 3-train arrival column (`720..960, 49..491`).
                SetPanel(rig.SidebarBg, true, 720f, 49f, 240f, 442f, ground);
                for (int i = 0; i < 3; i++) {
                    float ry = 49f + i * rowH;
                    float by = ry + 8f;
                    float bh = rowH - 14f;
                    var arr = arrivals != null && i < arrivals.Length ? arrivals[i] : default;
                    string statusText = data.HasLine ? words.StatusText(arr) : words.NoServices;
                    Color accent = i == 0 ? Hex(0xef3b33) : Hex(0xf0e838);
                    // Pale-silver C-bracket framing top, left & bottom-left return.
                    SetPanel(rig.RowTopRules[i], true, 730f, by, 222f, 2.5f, silver);
                    SetPanel(rig.RowLeftBrackets[i], true, 730f, by, 2.5f, bh, silver);
                    SetPanel(rig.RowBotTicks[i], true, 730f, by + bh - 2.5f, 36f, 2.5f, silver);
                    SetTextBox(rig.RowLabels[i], true, face, words.ShortCardLabel(i), 16, FontStyle.Bold, rule, TextAnchor.MiddleCenter, 738f, by + 8f, 212f, 24f);
                    SetTextBox(rig.RowTermini[i], true, face, terminus, 25, FontStyle.Bold, accent, TextAnchor.MiddleCenter, 738f, by + 34f, 212f, 36f);
                    SetTextBox(rig.RowStatuses[i], true, face, statusText, 36, FontStyle.Bold, accent, TextAnchor.MiddleCenter, 738f, by + 74f, 212f, 48f);
                }

                // Bottom full-width off-white ticker (`491..540`) with crimson-red text.
                SetPanel(rig.BottomBg, true, 0f, 491f, Width, 49f, Hex(0xeaecf0));
                SetPanel(rig.BottomTopRule, true, 0f, 491f, Width, 2f, rule);
                SetTextBox(rig.BottomTickerText, true, face, JoinSpaced(words.WelcomeFor("hangzhou"), data.Station, words.Courtesy),
                    22, FontStyle.Bold, Hex(0xc42026), TextAnchor.MiddleLeft, 18f, 493f, Width - 36f, 45f);
                ConfigureTrainBar6(rig.TrainChassis, rig.CarTiles, null, rig.CarNumbers, face,
                    false, 0f, 0f, 10f, 10f, Color.black, Color.black, false, Color.black, Color.white);
            }

            RenderCanvas(rig.Camera, rig.CanvasObject, target);
        }

        static RenderTexture RenderPlateToScratch(PlateData data, Font font) {
            string city = data.City;
            if (IsChongqing(city)) {
                var cq = EnsureChongqingRig();
                PopulateAndRenderChongqing(cq, data, font, cq.ScratchTarget);
                return cq.ScratchTarget;
            }
            if (string.Equals(city, "shanghai", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(city, "hangzhou", StringComparison.OrdinalIgnoreCase)) {
                var left = EnsureTopBarLeftRig();
                PopulateAndRenderTopBarLeft(left, city, data, font, left.ScratchTarget);
                return left.ScratchTarget;
            }
            if (string.Equals(city, "chengdu", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(city, "wuhan", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(city, "zhengzhou", StringComparison.OrdinalIgnoreCase)) {
                var topRight = EnsureTopBarRightRig();
                PopulateAndRenderTopBarRight(topRight, city, data, font, topRight.ScratchTarget);
                return topRight.ScratchTarget;
            }
            if (string.Equals(city, "shenzhen", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(city, "beijing", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(city, "nanjing", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(city, "tianjin", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(city, "xian", StringComparison.OrdinalIgnoreCase)) {
                var right = EnsureRightVideoRig();
                PopulateAndRenderRightVideo(right, city, data, font, right.ScratchTarget);
                return right.ScratchTarget;
            }
            var rig = EnsureRig();
            PopulateAndRender(rig, data, font, rig.ScratchTarget);
            return rig.ScratchTarget;
        }

        /// <summary>
        /// Runtime GPU-owned plate paint: renders with the pooled camera into a depth-capable
        /// target and copies on the GPU into a dedicated RenderTexture (zero ReadPixels stalls).
        /// Falls back to CPU-readable <see cref="Paint"/> outside PlayMode for EditMode tests.
        /// </summary>
        public static Texture PaintRuntime(PlateData data, Font font) {
            if (!Application.isPlaying) return Paint(data, font);
            var scratch = RenderPlateToScratch(data, font);
            var plateRt = AcquirePlateTarget(Width, Height, "tv plate " + Stable(data.Key));
            if ((SystemInfo.copyTextureSupport & UnityEngine.Rendering.CopyTextureSupport.Basic) != 0) {
                Graphics.CopyTexture(scratch, 0, 0, plateRt, 0, 0);
            } else {
                Graphics.Blit(scratch, plateRt);
            }
            return plateRt;
        }

        /// <summary>Paint one plate to a CPU-readable RGBA Texture2D (the caller owns it).</summary>
        public static Texture2D Paint(PlateData data, Font font) {
            RenderTexture previous = RenderTexture.active;
            Texture2D texture = null;
            try {
                var target = RenderPlateToScratch(data, font);
                RenderTexture.active = target;
                texture = new Texture2D(Width, Height, TextureFormat.RGBA32, false) {
                    name = "tv plate " + Stable(data.Key),
                    wrapMode = TextureWrapMode.Clamp,
                    filterMode = FilterMode.Bilinear,
                    anisoLevel = 4,
                };
                texture.ReadPixels(new Rect(0, 0, Width, Height), 0, 0);
                texture.Apply(false, false);
            } finally {
                RenderTexture.active = previous;
            }
            return texture;
        }

        /// <summary>A rectangle inside one card: the card's own box, inset and one row tall.</summary>
        static PlateRect Inset(PlateRect box, float x, float y, float w, float h) =>
            new PlateRect { X = box.X + x, Y = box.Y + y, W = Mathf.Max(8f, box.W - w * 2f), H = h };

        /// <summary>A stable suffix for a texture name (never `string.GetHashCode`, which is per-run).</summary>
        static string Stable(string text) {
            uint hash = 2166136261u;
            foreach (var ch in text ?? "") {
                hash ^= ch;
                hash *= 16777619u;
            }
            return hash.ToString("x8", CultureInfo.InvariantCulture);
        }

        /// <summary>
        /// A solid rectangle in plate pixels with a **top-left anchor and pivot**, so every
        /// element is placed in the source's own top-left frame and nesting never re-bases a
        /// coordinate.
        /// </summary>
        static RectTransform Panel(Transform root, string name, PlateRect box, Color colour, Sprite sprite) {
            var go = new GameObject(name, typeof(RectTransform)) {
                hideFlags = HideFlags.HideAndDontSave,
                layer = OffscreenPainterLayer,
            };
            go.transform.SetParent(root, false);
            var rect = (RectTransform)go.transform;
            rect.anchorMin = rect.anchorMax = new Vector2(0f, 1f);
            rect.pivot = new Vector2(0f, 1f);
            rect.sizeDelta = new Vector2(Mathf.Max(1f, box.W), Mathf.Max(1f, box.H));
            rect.anchoredPosition = new Vector2(box.X, -box.Y);
            var image = go.AddComponent<Image>();
            if (sprite != null) {
                image.sprite = sprite;
                image.type = Image.Type.Sliced;
            }
            image.color = colour;
            image.raycastTarget = false;
            return rect;
        }

        /// <summary>
        /// One text run in its own box. `resizeTextForBestFit` ports `fitText`: the reference
        /// shrinks a label until it fits its box rather than clipping or overflowing it.
        /// </summary>
        static Text Row(Transform root, Font font, string text, int size, PlateRect box, FontStyle style,
            Color colour, TextAnchor anchor = TextAnchor.MiddleCenter) {
            var go = new GameObject("text", typeof(RectTransform)) {
                hideFlags = HideFlags.HideAndDontSave,
                layer = OffscreenPainterLayer,
            };
            go.transform.SetParent(root, false);
            var ui = go.AddComponent<Text>();
            ui.font = font;
            ui.text = text ?? "";
            ui.fontSize = size;
            ui.fontStyle = style;
            ui.color = colour;
            ui.alignment = anchor;
            ui.horizontalOverflow = HorizontalWrapMode.Overflow;
            ui.verticalOverflow = VerticalWrapMode.Overflow;
            ui.raycastTarget = false;
            ui.resizeTextForBestFit = true;
            ui.resizeTextMinSize = 8;
            ui.resizeTextMaxSize = size;
            var rect = (RectTransform)go.transform;
            rect.anchorMin = rect.anchorMax = new Vector2(0f, 1f);
            rect.pivot = new Vector2(0f, 1f);
            rect.sizeDelta = new Vector2(Mathf.Max(8f, box.W), Mathf.Max(4f, box.H));
            rect.anchoredPosition = new Vector2(box.X, -box.Y);
            return ui;
        }

        static Font uiFont;

        /// <summary>The plate's typeface when the caller supplied none.</summary>
        public static Font StationUiFont() {
            if (uiFont) return uiFont;
            try { uiFont = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf"); } catch (Exception) { uiFont = null; }
            return uiFont;
        }

        static Sprite rounded;
        static bool roundedTried;

        /// <summary>
        /// The cards' 12 px rounded corners. Generated once as a 9-sliced sprite so a 216 × 146
        /// card and a 48 px station card share one texture; a plain rectangle is the fallback if
        /// the runtime refuses to build the sprite.
        /// </summary>
        static Sprite RoundedSprite() {
            if (roundedTried) return rounded;
            roundedTried = true;
            const int radius = CardInset, size = radius * 2 + 1;
            try {
                var texture = new Texture2D(size, size, TextureFormat.RGBA32, false) {
                    name = "tv plate card",
                    wrapMode = TextureWrapMode.Clamp,
                    filterMode = FilterMode.Bilinear,
                };
                var pixels = new Color32[size * size];
                for (int y = 0; y < size; y++) {
                    for (int x = 0; x < size; x++) {
                        float dx = Mathf.Max(0f, Mathf.Max(radius - x, x - radius));
                        float dy = Mathf.Max(0f, Mathf.Max(radius - y, y - radius));
                        float distance = Mathf.Sqrt(dx * dx + dy * dy);
                        float alpha = Mathf.Clamp01(radius - distance + .5f);
                        pixels[y * size + x] = new Color32(255, 255, 255, (byte)Mathf.RoundToInt(alpha * 255f));
                    }
                }
                texture.SetPixels32(pixels);
                texture.Apply(false, false);
                // `Canvas.referencePixelsPerUnit` defaults to 100; matching 100 PPU keeps the
                // 9-slice border at 12 canvas pixels instead of scaling it 100× into an oval.
                rounded = Sprite.Create(texture, new UnityEngine.Rect(0, 0, size, size), new Vector2(.5f, .5f), 100f, 0,
                    SpriteMeshType.FullRect, new Vector4(radius, radius, radius, radius));
                rounded.name = "tv plate card";
            } catch (Exception) {
                rounded = null;
            }
            return rounded;
        }
    }
}
