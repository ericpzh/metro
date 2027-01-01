"""Run python tools/studio-video/render.py (or npm run video:studio) from the repo root
with npm run dev:model on port 5175.
Requires playwright, Pillow, Chrome, FFmpeg/NVENC and Noto Sans SC / Microsoft YaHei / Bahnschrift.
Keep camera.js and overlay.css alongside this script.
--proof checks cuts at 1080p. --only A,B selects retakes. --mix encodes cached frames.
--audio rebuilds the mix. Only combine takes made with the same timing and Studio build.
"""

import subprocess as sp
import sys
from pathlib import Path
from io import BytesIO
from PIL import Image
from playwright.sync_api import sync_playwright

lang = (
    sys.argv[sys.argv.index("--lang") + 1]
    if "--lang" in sys.argv
    else "zh"
)
if lang not in ("zh", "en"):
    raise SystemExit(f"Unsupported --lang {lang} (use zh or en)")
is_en = lang == "en"
work = Path(".preview/studio-video-en" if is_en else ".preview/studio-video")
work.mkdir(parents=True, exist_ok=True)
proof = "--proof" in sys.argv
fps = 30
title = (
    "Built with GPT-6.3 Astra\nGuangzhou Metro Trains"
    if is_en
    else "用 GPT-6.3 Astra 复刻羊角列车"
)
cta = "Start Exploring Now" if is_en else "立即开始探索"
url = "stationdesigner.com/studio/en/" if is_en else "stationdesigner.com/studio/"

# End time, cam, title, subtitle, stock, psd, clock_begin, clock_end,
# rail_idx (None=hidden; 0=车型, 1=客室, 2=进站, 3=城市), badge_code, badge_sub, badge_bg, zone, ink
shots = (
    [
        (3.5, "title", title, "Switch trains, walk the cabin, and watch station runs in your browser", "A", "none", None, None, None, "", "", "#59621d", "mid-left", "dark"),
        (7.4, "A", "Type A", "3.0 m wide body · High-capacity trunk line workhorse", "A", "none", None, None, 0, "A", "TYPE A", "#59621d", "top-left", "dark"),
        (11.3, "B", "Type B", "2.8 m standard body · Versatile urban rail", "B", "none", None, None, 0, "B", "TYPE B", "#00679e", "top-left", "dark"),
        (15.2, "C", "Type C", "2.6 m compact body · Medium-capacity lines", "C", "none", None, None, 0, "C", "TYPE C", "#01824a", "top-left", "dark"),
        (19.1, "D", "Type D", "Streamlined nose · 160 km/h regional express", "D", "none", None, None, 0, "D", "TYPE D", "#364c9c", "top-left", "dark"),
        (23.0, "L", "Type L", "Linear motor drive · Steep grades & tight curves", "L", "none", None, None, 0, "L", "TYPE L", "#c70541", "top-left", "dark"),
        (27.5, "six", "6-Car Consist", "Low fly-along from headlamps to crimson taillights", "A", "none", None, None, 0, "6×", "6 CARS", "#59621d", "top-left", "light"),
        (30.5, "cabin-A", "Type A Saloon", "Longitudinal steel benches · Spacious standing room", "A", "none", None, None, 1, "A", "SALOON A", "#59621d", "bottom-left", "dark"),
        (33.5, "cabin-D", "Type D Saloon", "2+2 transverse seating · Regional express cabin", "D", "none", None, None, 1, "D", "SALOON D", "#364c9c", "bottom-left", "dark"),
        (36.1, "arrive", "Station Arrival", "Smooth deceleration and precision platform berthing", "A", "half", 11.2, 15.0, 2, "IN", "ARRIVE", "#59621d", "top-left", "dark"),
        (38.3, "driver", "Driver Dispatch", "Cab side door opens as the driver steps out on duty", "A", "half", 17.0, 19.6, 2, "CAB", "DRIVER", "#59621d", "bottom-left", "dark"),
        (41.3, "half", "Half-Height PSD", "Platform pan · Train doors and PSDs open in sync", "A", "half", 20.0, 23.0, 2, "PSD", "HALF", "#59621d", "bottom-right", "dark"),
        (46.1, "full", "Full-Height PSD", "Switch to full-height doors · Synced close for departure", "A", "full", 29.0, 33.8, 2, "PSD", "FULL", "#364c9c", "bottom-right", "dark"),
        (52.1, "ui", "12 City Styles", "Click to switch liveries and wayfinding across 12 cities", "A", "none", None, None, 3, "12", "CITIES", "#59621d", "top-left", "dark"),
        (56.0, "end", cta, url, "A", "none", 39.8, 50.2, None, "", "", "#59621d", "mid-left", "dark"),
    ]
    if is_en
    else [
    (
        3.5,
        "title",
        title,
        "在浏览器里，换车型、逛车厢、看列车进站",
        "A",
        "none",
        None,
        None,
        None,
        "",
        "",
        "#59621d",
        "mid-left",
        "dark",
    ),
    (
        7.4,
        "A",
        "A 型车",
        "3.0 m 宽体 · 大运量干线主力",
        "A",
        "none",
        None,
        None,
        0,
        "A型",
        "TYPE A",
        "#59621d",
        "top-left",
        "dark",
    ),
    (
        11.3,
        "B",
        "B 型车",
        "2.8 m 标准车体 · 线路适配广",
        "B",
        "none",
        None,
        None,
        0,
        "B型",
        "TYPE B",
        "#00679e",
        "top-left",
        "dark",
    ),
    (
        15.2,
        "C",
        "C 型车",
        "2.6 m 紧凑车体 · 中运量线路",
        "C",
        "none",
        None,
        None,
        0,
        "C型",
        "TYPE C",
        "#01824a",
        "top-left",
        "dark",
    ),
    (
        19.1,
        "D",
        "D 型车",
        "流线型车头 · 160 km/h 市域快线",
        "D",
        "none",
        None,
        None,
        0,
        "D型",
        "TYPE D",
        "#364c9c",
        "top-left",
        "dark",
    ),
    (
        23.0,
        "L",
        "L 型车",
        "直线电机驱动 · 擅长爬坡与小半径",
        "L",
        "none",
        None,
        None,
        0,
        "L型",
        "TYPE L",
        "#c70541",
        "top-left",
        "dark",
    ),
    (
        27.5,
        "six",
        "六节编组",
        "低空掠过六节编组，一览整车长度与车尾",
        "A",
        "none",
        None,
        None,
        0,
        "6节",
        "6 CARS",
        "#59621d",
        "top-left",
        "light",
    ),
    (
        30.5,
        "cabin-A",
        "A 型车客室",
        "纵向不锈钢座椅 · 宽敞站立空间",
        "A",
        "none",
        None,
        None,
        1,
        "A客室",
        "SALOON A",
        "#59621d",
        "bottom-left",
        "dark",
    ),
    (
        33.5,
        "cabin-D",
        "D 型车客室",
        "横纵混合软座 · 市域快线客室",
        "D",
        "none",
        None,
        None,
        1,
        "D客室",
        "SALOON D",
        "#364c9c",
        "bottom-left",
        "dark",
    ),
    (
        36.1,
        "arrive",
        "进站对位",
        "完整演示减速进站与精准停车",
        "A",
        "half",
        11.2,
        15.0,
        2,
        "进站",
        "ARRIVE",
        "#59621d",
        "top-left",
        "dark",
    ),
    (
        38.3,
        "driver",
        "司机立岗",
        "回看司机开启侧门、下车立岗",
        "A",
        "half",
        17.0,
        19.6,
        2,
        "司机",
        "DRIVER",
        "#59621d",
        "bottom-left",
        "dark",
    ),
    (
        41.3,
        "half",
        "半高安全门",
        "沿站台平移 · 车门与安全门同步开启",
        "A",
        "half",
        20.0,
        23.0,
        2,
        "PSD",
        "HALF",
        "#59621d",
        "bottom-right",
        "dark",
    ),
    (
        46.1,
        "full",
        "全高屏蔽门",
        "切换全高屏蔽门 · 同步关闭准备发车",
        "A",
        "full",
        29.0,
        33.8,
        2,
        "PSD",
        "FULL",
        "#364c9c",
        "bottom-right",
        "dark",
    ),
    (
        52.1,
        "ui",
        "12 座城市风格",
        "点击切换 12 座城市的涂装与导向标识",
        "A",
        "none",
        None,
        None,
        3,
        "城市",
        "12 CITIES",
        "#59621d",
        "top-left",
        "dark",
    ),
    (
        56.0,
        "end",
        cta,
        url,
        "A",
        "none",
        39.8,
        50.2,
        None,
        "",
        "",
        "#59621d",
        "mid-left",
        "dark",
    ),
]
)

# 12 clicks spaced evenly across the 6.0s `ui` shot (0.45s..5.40s)
clicks = [(0.45 + i * 0.45, '[data-step="city"][data-dir="1"]') for i in range(12)]


def record():
    only = (
        sys.argv[sys.argv.index("--only") + 1].split(",")
        if "--only" in sys.argv
        else None
    )
    js = Path(__file__).with_name("camera.js").read_text(encoding="utf8")
    css = Path(__file__).with_name("overlay.css").read_text(encoding="utf8")
    with sync_playwright() as p:
        browser = p.chromium.launch(
            channel="chrome",
            headless=True,
            args=["--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"],
        )
        page = browser.new_page(
            viewport={"width": 1920, "height": 1080},
            device_scale_factor=1 if proof else 2,
            locale="en-US" if is_en else "zh-CN",
        )
        page.set_default_timeout(120000)
        # Prevent Vite HMR from ever reloading the page mid-capture
        page.route(
            "**/@vite/client*",
            lambda r: r.fulfill(
                body="export const createHotContext=()=>({accept(){},dispose(){},prune(){},invalidate(){},on(){},off(){},send(){}});export const updateStyle=()=>{};export const removeStyle=()=>{};",
                content_type="application/javascript",
            ),
        )
        ev = page.evaluate
        ready = (
            "document.querySelector('#stats-pill').innerText.includes('triangles')"
            if is_en
            else "document.querySelector('#stats-pill').innerText.includes('三角面')"
        )
        current = None
        end = 0
        for (
            out,
            cam,
            label,
            sub,
            stock,
            psd,
            begin,
            finish,
            rail,
            code,
            sub_code,
            badge_bg,
            zone,
            ink,
        ) in shots:
            start, end = end, round(out * fps)
            if only and cam not in only:
                continue
            print(start, cam, flush=True)
            cars = 6 if cam == "six" else 3
            key = (stock, cars)
            if current and current[1] == key[1] and current != key:
                ev("s=>document.querySelector('[data-stock='+s+']').click()", stock)
                page.wait_for_function(ready)
                if stock == "A":
                    ev("applyLine12Olive()")
                current = key
            if current != key:
                lang_qs = "lang=en&" if is_en else ""
                page.goto(
                    f"http://127.0.0.1:5175/trains.html?{lang_qs}stock={stock}&cars={cars}&light=daylight&psd={psd}&tier=ultra"
                )
                page.wait_for_function(ready)
                if stock != "A":
                    ev("s=>document.querySelector('[data-stock='+s+']').click()", stock)
                    page.wait_for_function(ready)
                page.add_style_tag(content=css)
                page.add_script_tag(content=js)
                ev("mountStudioCamera()")
                if stock == "A":
                    ev("applyLine12Olive()")
                current = key
            elif stock == "A" and cam != "end":
                ev("applyLine12Olive()")

            ev(
                "o=>setup(o)",
                dict(
                    cam=cam,
                    label=label,
                    sub=sub,
                    psd=psd,
                    rail=rail,
                    code=code,
                    subCode=sub_code,
                    badgeBg=badge_bg,
                    zone=zone,
                    ink=ink,
                    lang=lang,
                ),
            )
            page.wait_for_timeout(300)
            count = end - start
            targets = []
            if cam == "ui":
                for t, sel in clicks:
                    box = page.locator(sel).bounding_box()
                    targets.append(
                        (
                            round(t * fps),
                            box["x"] + box["width"] / 2,
                            box["y"] + box["height"] / 2,
                        )
                    )
            samples = {0, count // 2, count - 1}
            if cam in ("title", "A", "B", "C", "D", "L", "six", "half", "full", "end"):
                samples.update([count // 4, 3 * count // 4])
            if cam == "ui":
                samples.update([14, 28, 60, 105, 145, 170])
            for j in range(count):
                if targets:
                    old, x, y = 0, 860, 720
                    for when, tx, ty in targets:
                        if j <= when:
                            u_m = max(0, 1 - (when - j) / min(14, max(1, when - old)))
                            k_m = u_m * u_m * (3 - 2 * u_m)
                            x, y = x + (tx - x) * k_m, y + (ty - y) * k_m
                            break
                        old, x, y = when, tx, ty
                    page.mouse.move(x, y)
                    if j == when:
                        assert ev(
                            "([x,y])=>!!document.elementFromPoint(x,y).closest('button')",
                            [x, y],
                        )
                        page.mouse.click(x, y)
                        if when == targets[-1][0]:
                            ev("applyLine12Olive()")
                    pulse = min([j - t for t, _, _ in targets if t <= j] or [99])
                    ev("a=>cursorAt(...a)", [x, y, pulse])
                if proof and j not in samples:
                    continue
                u = j / (count - 1)
                clock = None if begin is None else begin + (finish - begin) * u
                ev("a=>direct(...a)", [u, clock])
                if proof:
                    page.wait_for_timeout(60)
                data = page.screenshot(type="jpeg", quality=96)
                assert Image.open(BytesIO(data)).size == (
                    (1920, 1080) if proof else (3840, 2160)
                )
                (
                    work / (f"p{start + j:04}.jpg" if proof else f"u{start + j:04}.jpg")
                ).write_bytes(data)
        browser.close()


def mix():
    sounds = Path("model/public/sounds")
    args = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        "video/station-studio-bgm.wav",
    ]
    # Smooth duck under station arrival, crew door, and 1.0x real-time PSD open/close (33.5s..46.1s).
    filters = [
        "[0:a]volume='1.32-0.31*clip(min(t-33.5,46.1-t)*2,0,1)':eval=frame,afade=t=out:st=54.8:d=1.2[a0]"
    ]

    def cue(name, time, gain, duration, offset=0, speed=1, attack=0.004, release=None):
        path = sounds / name if "." in name else sounds / "station" / (name + ".mp3")
        args.extend(["-ss", str(offset), "-i", str(path)])
        i = len(filters)
        ramp = min(0.21, duration / 5) if release is None else release
        filters.append(
            f"[{i}:a]aresample=48000,atempo={speed},atrim=duration={duration},asetpts=PTS-STARTPTS,"
            f"volume={gain}dB,afade=t=in:d={attack},afade=t=out:st={max(0, duration - ramp)}:d={ramp},adelay={round(time * 1000)}:all=1[a{i}]"
        )

    for t in (7.4, 11.3, 15.2, 19.1, 23.0, 27.5, 30.5, 33.5):
        cue("soft-move.wav", t - 0.1, 0, 0.28)
    cue("station-base-noise", 27.5, -13, 18.6, 0, 1, 0.6)
    cue("train-slow-down", 33.4, -5, 2.75, 8.2, 1.45, 0.25)
    cue("swing-door-open", 36.3, -2, 0.56)
    # Half-height PSD: exact 1.0x real-time OPEN (38.3s..41.3s = clock 20.0..23.0, bump at +2.70s!)
    # Includes Train Studio's DOOR_OPEN_ALARM_CUE (door-closing-warning looped across the 3.0s opening stroke)
    cue("door-open-movement", 38.3, -4, 3.05, 0, 1.0, 0.04, 0.22)
    cue("door-closing-warning", 38.3, -8, 2.15, 0.45, 1.0, 0.04, 0.04)
    cue("door-closing-warning", 40.45, -8, 0.85, 0.60, 1.0, 0.03, 0.14)
    # Full-height PSD: exact 1.0x real-time WARNING + CLOSE (41.3s..46.1s = clock 29.0..33.8, 4.8s!)
    # Matches sound-events.js loop (0.45..2.60 then 0.60..2.60 + 0.60..1.25) and close slam at +4.22s (+0.58s = 46.10s!)
    cue("door-closing-warning", 41.3, -8, 2.15, 0.45, 1.0, 0.04, 0.04)
    cue("door-closing-warning", 43.45, -8, 2.00, 0.60, 1.0, 0.03, 0.04)
    cue("door-closing-warning", 45.45, -8, 0.65, 0.60, 1.0, 0.03, 0.14)
    cue("door-close-movement", 45.52, -3, 1.15, 0, 1.0, 0.02, 0.18)
    for t, _ in clicks:
        cue("click_001.ogg", 46.1 + t, 4, 0.1)
    cue("train-speed-up", 52.05, -4, 3.95, 0, 1.9, 0.08)
    filters.append(
        "".join(f"[a{i}]" for i in range(len(filters)))
        + f"amix=inputs={len(filters)}:duration=first:normalize=0,alimiter=limit=0.79:level=false:latency=1,afade=t=out:st=55.3:d=0.7[mix]"
    )
    sp.run(
        args
        + [
            "-filter_complex",
            ";".join(filters),
            "-map",
            "[mix]",
            "-ar",
            "48000",
            "-ac",
            "2",
            work / "mix.wav",
        ],
        check=True,
    )


def encode():
    assert all(
        (work / f"u{i:04}.jpg").is_file() for i in range(round(shots[-1][0] * fps))
    )
    out_mp4 = Path("video") / ("station-studio-en.mp4" if is_en else "station-studio-zh.mp4")
    sp.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-framerate",
            str(fps),
            "-i",
            work / "u%04d.jpg",
            "-i",
            work / "mix.wav",
            "-vf",
            "scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p,fade=t=out:st=55.6:d=0.4",
            "-color_primaries",
            "bt709",
            "-colorspace",
            "bt709",
            "-color_trc",
            "bt709",
            "-c:v",
            "h264_nvenc",
            "-preset",
            "p6",
            "-rc",
            "vbr",
            "-cq",
            "18",
            "-b:v",
            "24M",
            "-maxrate",
            "80M",
            "-bufsize",
            "100M",
            "-c:a",
            "aac",
            "-af",
            "aresample=192000,alimiter=limit=0.75:level=false:latency=1,aresample=48000",
            "-b:a",
            "256k",
            "-t",
            "56",
            "-metadata",
            "title=" + title.replace("\n", " "),
            "-movflags",
            "+faststart",
            out_mp4,
        ],
        check=True,
    )
    print("Encoded ->", out_mp4, flush=True)


if __name__ == "__main__":
    if not {"--mix", "--audio"}.intersection(sys.argv):
        record()
    if not proof and "--only" not in sys.argv:
        mix()
        if "--audio" not in sys.argv:
            encode()
