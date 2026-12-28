#!/usr/bin/env node
/** Bake the same indexed, raked cab skins used by the game and Studio for Unity.
 * Run with Node 24 after editing CityCabFace.ts or a windshield divider.
 * Coordinates become Unity local +X outward, +Y up, +Z across the cab.
 */
import { writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { cabFaces, makeCabFace } from '../../game/src/render/models/pieces/CityCabFace.ts'
import { withModelDetail } from '../../game/src/render/models/tierGeometry.ts'

const chunks = []
function count(n) {
  if (!Number.isInteger(n) || n > 65535) throw Error('Cab mesh exceeds 16-bit index range')
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16LE(n)
  chunks.push(buffer)
}
function name(text) {
  chunks.push(Buffer.from([text.length]), Buffer.from(text, 'ascii'))
}
name('CAB1')
count(Object.keys(cabFaces).length)
for (const key of Object.keys(cabFaces)) {
  const parts = withModelDetail('high', () => makeCabFace(key, key.at(-1)))
  name(key)
  count(parts.size)
  for (const [role, geometry] of parts) {
    name(role)
    const { position, normal } = geometry.attributes
    count(position.count)
    for (const attr of [position, normal]) {
      const buf = Buffer.alloc(attr.count * 12)
      for (let i=0; i<attr.count; i++) {
        buf.writeFloatLE(attr.getX(i), i*12)
        buf.writeFloatLE(attr.getZ(i), i*12+4)
        buf.writeFloatLE(attr.getY(i), i*12+8)
      }
      chunks.push(buf)
    }
    // Changing handedness reverses triangle winding.
    const indices = geometry.index.array
    count(indices.length)
    const buf = Buffer.alloc(indices.length*2)
    for (let i=0; i<indices.length; i++) buf.writeUInt16LE(indices[indices.length-1-i],i*2)
    chunks.push(buf)
    geometry.dispose()
  }
}
const data = gzipSync(Buffer.concat(chunks),{level:9})
writeFileSync(new URL('../../unity/Assets/StationDesigner/Resources/TrainCabFaces.bytes',import.meta.url),data)
console.log('Baked',Object.keys(cabFaces).length,'city cab fronts in',data.length,'bytes')
