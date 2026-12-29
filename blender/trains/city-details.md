# City train details

Each row pairs a city and stock with local photo evidence from `.preview/wiki-train-ref/images/<city>/[Type <stock>] …`. Filenames below omit that prefix. Cab and cabin photos can show different lines of the same stock. The colours and divider offsets are visual approximations for the existing models. A blank cabin entry keeps the stock interior.

[TrainCityLiveries.json](../../unity/Assets/StationDesigner/Resources/TrainCityLiveries.json) stores the finishes and Type B divider offsets in metres. The frontAccent and frontPanel colours follow the photographed fleet. Side bands marked line continue to use the route colour. [TrainDetailSlots.json](../../unity/Assets/StationDesigner/Resources/TrainDetailSlots.json) maps Blender object names to independent finishes before Unity and Web combine meshes. Re-export the Web cars after changing that mapping.

[CityCabFace.ts](../../game/src/render/models/pieces/CityCabFace.ts) defines the 20 photographed A, B, C and L fronts outside Guangzhou. It cuts the windows and paint fields into the cab skin and fits closed escape doors where visible. [CityCabLights.ts](../../game/src/render/models/pieces/CityCabLights.ts) builds the seals, housings and lenses. These parts are shared by the Web game and Train Studio. Guangzhou and unreferenced combinations keep their stock fronts. After changing a shape or divider, run `node tools/blender-trains/bake-city-fronts.mjs` to update Unity’s `TrainCabFaces.bytes`. Unity uses the new lenses to position beams and flares.

## Body sections and wipers

The optional `section` in `TrainCityLiveries.json` gives waist height in metres, then upper and lower inset per vertical metre. These are visual estimates from the supplied front and side photos. Guangzhou, Chengdu, Shenzhen and Zhengzhou A have individual profiles. All L trains use the Guangzhou L section, independent of paint. Other combinations retain the stock section. The Blender car remains the neutral source. `trainSection.ts` and Unity's `TrainSection.cs` split and fold the complete body in the closed pose, including doors, glazing, lining and roof. The replacement city cab receives the same section once in `makeCabFace`. Rebake city fronts when changing a section.

`TrainWiper.ts` supplies the parallel arms and framed blade for stock and city cabs. To regenerate the ten Blender cab sources after changing stock wipers, run `node tools/blender-trains/bake-wipers.mjs` then Blender with `-b --factory-startup --python-exit-code 1 -P tools/blender-trains/py/wipers.py` from the repo root. The Python script writes the ten cab files. Export all car tiers and run `node tools/blender-trains/check-walkthrough.mjs` and `node tools/blender-trains/check-crew-doors.mjs`. The latter checks both banks against the fixed tracks through the pull and swing. The hinge pins share a straight axis, with variable-length straps and mounting blocks connecting them to the tapered skin.

## Photo references

| City and type | Cab | Cabin |
| --- | --- | --- |
| Guangzhou A | Gunmetal lamp trim<br>`A10 Train (12A093-B093) at Canton Fair Complex Area C, Guangzhou Metro 20251120-A.jpg` | Burgundy grips and grey flooring<br>`GZMTR A11 Train Interior 1.jpg` |
| Guangzhou B | Dark red lamp recesses<br>`CSR Zhuzhou-Siemens train of Line 3, Guangzhou Metro.jpg` | Cherry red grips and green-grey flooring<br>`Guangzhou Metro B12 trains Interior 20241004.jpg` |
| Guangzhou D | Dark surrounds on the tapered nose<br>`Guangzhou Metro D train(Line22) at Dazhou Depot.jpg` | Taupe transverse seats with red armrest trim<br>`Interior of D1 Train (18C018), Guangzhou Metro 20210929.jpg` |
| Guangzhou L | Silver vertical lamp housings<br>`04x061-062 leaving Shiqi.jpg` | Red rail sleeves and handles<br>`Interior of L1 Train (04A058), Guangzhou Metro 20230604.jpg` |
| Shenzhen A | A centre escape hatch, pale recessed lamps and five-lobed outer reflectors.<br>`Shenzhen Metro Line 11 2016 CRRC Zhuzhou A Stock.jpg` | Steel grey grips and a slate blue floor<br>`Huanzhong Line rolling stock interior.jpg` |
| Shenzhen B | Silver vertical lamp pockets, a narrow blue band and a rounded windshield.<br>`03B3306浦型列车驶入大芬站.jpg` | Deep blue flooring<br>`Inside the train of Long Gang Line.jpg` |
| Shanghai A | A solid centre door flanked by two panes and paired round lights.<br>`20140820上海地铁11号线AC16列车进入南翔站.jpg` | Apple green benches and red straps<br>`Interior of Shanghai Metro 02A02 0236 20250619153203.jpg` |
| Shanghai C | Right-hand door, offset glass and rectangular low corner lights.<br>`05C01 train set 05005 at Dongchuan Road Station 20250620132810.jpg` | Pink benches and rose handles<br>`Interior of Shanghai Metro 06C01.jpg` |
| Beijing A | A pinched black mask over a yellow apron. The offset door encloses the right triangular lamp.<br>`13 006 entering Zhichunlu (20250322102038).jpg` | Lime seats and yellow pole sleeves<br>`Interior of 302M3 (20170228155438).jpg` |
| Beijing B | Turquoise side pillars, stacked lenses in one housing and a right-hand escape door.<br>`046 entering Anheqiao North (20210218151153).jpg` | Blue benches, yellow handles and blue-grey flooring<br>`Interior of H4141 (20240201052446).jpg` |
| Beijing D | Burgundy lamp recesses<br>`JC008 at Beiwangchang (20190926151008).jpg` | — |
| Beijing L | Blue flanks frame the narrow black centre and horizontal light strips.<br>`L1-111 leaving Terminal 3 (20211231133006).jpg` | Brown seating and cream rail trim<br>`Interior of L1-1072 (20241215164629).jpg` |
| Chengdu A | A blue face, pale blue sill and rectangular lamps beside the central dark panel.<br>`Train of Chengdu Metro Line 17 (No. 17020) at Huangshi Station (cropped).jpg` | Warm orange handles visible beneath the display<br>`成都地铁 18号线 中间LCD总览 - 04.jpg` |
| Chengdu B | The dark curved face sits in a mint surround with red divided lights.<br>`Chengdu Metro Line 3 Panda Themed Train (cropped).jpeg` | — |
| Chongqing B | Pink apron with triangular reflectors and a seam enclosing the right window and lamp.<br>`Chongqing Rail Transit Line 6 Train at Grand Theater Station (Feb 2026).jpg` | Pink handles and pole trim<br>`Chongqing Rail Transit - Line 6 train.JPG` |
| Wuhan A | Upright amber light guides flank a glazed centre hatch.<br>`NO.G03 Train of Wuhan Metro Line 7.jpg` | — |
| Wuhan B | Blue pillars end at the tops of the curved three-lens housings.<br>`1号线循礼门-大智路区间.jpg` | Green rail sleeves and trim<br>`Train of Wuhan Metro Line 4-01.jpg` |
| Nanjing A | Tapered silver lamp panels, round projectors and a right-hand escape door.<br>`20211030 南京地铁1号线北延增购车 浦镇试车.jpg` | Red benches and silver grips<br>`20211031 南京地铁2号线 NJ02-03型列车內部.jpg` |
| Nanjing B | A right-hand door, silver reflector housings and a narrow black belt below the purple paint.<br>`Nanjing Metro Line 4 Train.jpg` | Violet pink benches and silver grips<br>`南京地铁S6列车内部显示屏(en).jpg` |
| Nanjing D | Charcoal frame and warm grey lamp surrounds<br>`Nanjing-Chuzhou Line Train № 8 approaching HUABOYUAN station, Jun 28 2023.png` | — |
| Tianjin B | Offset door and swept chrome lamp housings with separate rectangular inner lenses.<br>`1004 reversing at Yudongcheng (20230621165932).jpg` | Pale blue seats with cobalt handles and trim<br>`Interior of L11 Train (11063), Tianjin Metro 20251112.jpg` |
| Hangzhou A | Gold sides and lower chevron with a silver insert beneath the glass.<br>`20230310PM170型列车正进入黄龙体育中心站.jpg` | — |
| Hangzhou B | Orange pinstripe around a silver badge panel with tapered corner lamps.<br>`杭州地铁16号线列车在北京环行铁道试验（2019年7月）.jpg` | — |
| Xi’an B | Separate turquoise cheeks leave the centre badge on brushed grey. The right panel includes a door.<br>`Train of Line 14 in Xi'an Metro, May 3 2023 (New 14).jpg` | — |
| Zhengzhou A | Wide chamfered windshield and silver light strips with red inner tips.<br>`20231013 Train 0613 at CRRC Zhengzhou.jpg` | Green bench trim<br>`20201209 Interior of a train on Line 5, Zhengzhou Metro.jpg` |
| Zhengzhou B | An inset warm grey panel below the glass with tapered silver light housings.<br>`20201227 Train 0427 approaching CBD Station.jpg` | Orange bench trim<br>`20201227 Interior of a train on ZZM Line 3.jpg` |
