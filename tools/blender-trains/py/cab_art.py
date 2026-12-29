"""Cab atlas layout in top-left pixels. Run with Pillow and Microsoft YaHei to refresh the packed artwork."""

from pathlib import Path
import math

ROOT = Path(__file__).parent
LABELS = (
    "紧急停车 主断合 空调开 空调关 蜂鸣器 客室照明 门模式 头灯 "
    "备用 灯测试 窗加热 电加热 强迫缓解 司机室通风 雨刮器 复位 "
    "受电弓升 受电弓降 高速合 高速分 方向选择 驾驶模式 钥匙 清洗 "
    "左开门 左关门 右开门 右关门 自动启动 警惕 鸣笛 确认 "
    "广播 对讲 调度 监听 停放制动 制动缓解 电压表 压力表 "
    "辅助设备 电气柜 应急用品 检修盖板 牵引 制动 向前 向后"
).split()
STRIPS = ["动车三确认：灯、岔、路", "800M 放置区", "非工作人员禁止操作", "断电后方可检修"]


def render():
    from PIL import Image, ImageDraw, ImageFont

    white, green, cyan, yellow = "#edf5ff", "#66f187", "#72e2ff", "#ffdf46"
    ink, navy, paper = "#151a21", "#142036", "#f3f1e9"
    image = Image.new("RGB", (1536, 576), navy)
    d = ImageDraw.Draw(image)

    def text(x, y, s, size=20, color=white):
        d.text((x, y), str(s), fill=color, font=ImageFont.truetype("msyhbd.ttc", size), anchor="mm")

    def rect(x, y, w, h, c):
        d.rectangle((x, y, x + w - 1, y + h - 1), fill=c)

    def dial(x, y, r, limit, light=False, speed=False):
        def pt(value, length):
            a = math.radians(120 + value * 300 / limit)
            return x + r * length * math.cos(a), y + r * length * math.sin(a)

        color = ink if light else white
        if light:
            d.circle((x, y), r, paper)
        for i in range(61):
            v = i * limit / 60
            d.line(
                [pt(v, 0.84 if i % 5 == 0 else 0.94), pt(v, 1)],
                color if i % 5 == 0 or light else green,
                4 if i % 5 == 0 else 2,
            )
            if i % 5 == 0:
                text(*pt(v, 0.72), int(v), int(r * 0.12), color)
        text(x, y + r * 0.46, "km/h" if speed else "V" if light else "bar", int(r * 0.12), color)
        d.line([pt(0, -0.15), pt(0 if speed else limit * 0.67, 0.91)], color, 6)
        if not speed and not light:
            d.line([pt(3, -0.2), pt(3, 0.9)], "#ff4427", 6)
        d.circle((x, y), r * 0.095, color)
        if speed:
            d.circle((x, y), 36, navy, outline=white, width=3)
            text(x, y, "0", 26)

    # Vehicle status, six-car door diagram, subsystem states and soft keys.
    rect(0, 0, 768, 576, "#263955")
    rect(0, 0, 768, 62, navy)
    for i, s in enumerate(["列车监控", "自动驾驶", "0.0 km/h", "1617 V", "12:11:08"]):
        text(77 + i * 152, 30, s, 24, [white, yellow, green, green, white][i])
    rect(18, 94, 648, 158, "#26584c")
    for i in range(6):
        x = 24 + i * 106
        rect(x, 125, 100, 93, "#496078")
        for y in (100, 221):
            for j in range(5):
                rect(x + j * 20, y, 17, 22, "#47bb51")
        text(x + 50, 146, f"0402{i + 1}", 18)
        for j in range(4):
            d.circle((x + 20 + j * 20, 177), 5, white)
            rect(x + 14 + j * 20, 184, 12, 14, white)
    for i, s in enumerate(["广播", "车门", "空调", "制动", "牵引"]):
        rect(680, 91 + i * 69, 78, 63, "#405b79")
        text(719, 122 + i * 69, s)
    for i, (s, v) in enumerate(
        zip("模式 工况 限速 门模式 载荷 总风".split(), "ATO 制动 80 AM 48% 8.0".split())
    ):
        x = 69 + 108 * i
        rect(x - 46, 279, 95, 46, "#415874")
        text(x, 301, ["DC", "AC", "ATP", "TC", "BC", "MR"][i], 21)
        text(x, 360, s, 19, cyan)
        text(x, 397, v, 22, yellow)
    rect(18, 441, 732, 53, navy)
    text(163, 467, "00     列车状态正常", 22, green)
    for i, s in enumerate("首页 事件 设置 通讯状态 紧急广播 维护 帮助".split()):
        rect(i * 110, 513, 107, 63, "#008fb6" if not i else "#425774")
        text(i * 110 + 53, 544, s, 20)
    dial(1083, 278, 208, 120, speed=True)
    for i, s in enumerate(["0 km/h", "限速  80", "T29009", "CBTC"]):
        text(866 + i * 185, 30, s, 23, cyan)
    for i, s in enumerate(["INFO", "ATOM", "A/M", "车门关闭"]):
        text(1418, 115 + i * 87, s, 32, green if i == 3 else white)
    for i in range(23):
        rect(807, 90 + i * 17, 25 if i % 4 == 0 else 12, 3, white)
    rect(832, 92, 6, 378, green)
    text(1147, 539, "12:11:08         RATO 正常         ATOM         信号正常", 24)
    image.save(ROOT / "cab-displays.png")

    image = Image.new("RGB", (1024, 1024), "#292e35")
    d = ImageDraw.Draw(image)
    for i, s in enumerate(LABELS):
        text(64 + i % 8 * 128, 20 + i // 8 * 40, s, 24)
    for i, s in enumerate(STRIPS):
        x, y = i % 2 * 512, 240 + i // 2 * 64
        rect(x, y, 512, 64, "#ffc414")
        text(x + 256, y + 30, s, 39, ink)
    rect(0, 368, 512, 256, ink)
    dial(128, 496, 122, 1200, True)
    dial(384, 496, 122, 12)
    rect(512, 368, 512, 256, "#ab1017")
    for y, s, n in [
        (417, "逃 生 梯", 62),
        (480, "Escape Ladder", 33),
        (547, "非紧急情况下禁止使用", 34),
        (593, "EMERGENCY USE ONLY", 24),
    ]:
        text(768, y, s, n)
    rect(0, 624, 512, 400, paper)
    text(256, 664, "使 用 方 法", 37, ink)
    for i in range(6):
        x, y = 12 + 166 * (i % 3), 706 + 151 * (i // 3)
        rect(x, y, 154, 134, "#ced8e9")
        text(x + 18, y + 19, i + 1, 22, ink)
        d.line([(x + 50, y + 10), (x + 50, y + 112), (x + 142, y + 112)], ink, 5)
        a = math.radians(-84 + 20 * i)
        for j in range(2):
            d.line(
                [(x + 51, y + 102 + j * 6), (x + 51 + 92 * math.cos(a), y + 102 + j * 6 + 92 * math.sin(a))],
                "#36578a",
                4,
            )
        d.line([(x + 85, y + 24), (x + 119, y + 53), (x + 119, y + 36)], "red", 4)
    rect(512, 624, 512, 240, paper)
    rect(512, 624, 512, 42, "#e69724")
    text(768, 645, "列车运行时刻表", 24, ink)
    for i in range(8):
        y = 667 + i * 24
        if i % 2:
            rect(512, y, 512, 24, "#d8bcbc")
        for j in range(6):
            text(554 + j * 85, y + 11, f"12:{10 + i * 2:02}:{j * 10:02}", 15, ink)
    rect(512, 864, 256, 160, "#194083")
    text(640, 894, "列车无线调度", 23)
    text(640, 940, "01    行车组", 25, cyan)
    for j, s in enumerate(["组呼", "单呼", "消息"]):
        rect(518 + j * 83, 980, 78, 36, "#2879bf")
        text(557 + j * 83, 997, s, 18)
    rect(768, 864, 256, 160, paper)
    for j, s in enumerate(["关", "开", "自动"]):
        text(808 + j * 83, 891, s, 23, ink)
    image.save(ROOT / "cab-print.png")


if __name__ == "__main__":
    render()
