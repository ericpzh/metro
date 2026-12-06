import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { GlobalFonts } from '@napi-rs/canvas'

const font = new URL('../../game/src/assets/fonts/calligraphy/ZCOOLQingKeHuangYou-Regular.ttf', import.meta.url)
assert.ok(GlobalFonts.registerFromPath(fileURLToPath(font), 'Retail CJK'), 'could not load the bundled retail artwork font')
