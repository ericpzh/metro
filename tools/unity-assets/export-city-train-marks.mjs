import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { REFERENCE_CITY_STYLES } from '../../game/src/sim/cityStyles.ts'
import { drawCityTrainAtlas } from '../../game/src/render/cityBranding.ts'

const output = resolve(import.meta.dirname, '../../unity/Assets/StationDesigner/Resources/CityTrainMarks')
mkdirSync(output, { recursive: true })
for (const city of REFERENCE_CITY_STYLES) {
  const canvas = createCanvas(384, 150)
  const context = canvas.getContext('2d')
  // Imported glTF cabs sample v=0 at the top, so bake rows in glTFast order.
  context.translate(0, canvas.height)
  context.scale(1, -1)
  drawCityTrainAtlas(context, canvas.width, canvas.height, city)
  writeFileSync(resolve(output, `${city}.png`), canvas.toBuffer('image/png'))
}
