import { isReferenceCityStyle, type CityStyle } from '../sim/cityStyles.ts'

/** Keep the authored layout in logical pixels, with sharper Chengdu print. */
export function exitHeaderScale(city?:CityStyle):number { return city==='chengdu'||city==='chongqing'||city==='wuhan'||city==='nanjing'||(city !== undefined && isReferenceCityStyle(city))?4:1 }
export function exitHeaderResolution(logicalWidth:number,city?:CityStyle):{width:number;height:number} {
  const width=Math.min(4096,Math.round(logicalWidth*exitHeaderScale(city)))
  return {width,height:Math.round(width*96/logicalWidth)}
}

/** The mesh aspect sets the bitmap aspect. Narrow plates fit the 512-unit
 * layout uniformly, and wider plates give the artwork more horizontal room. */
export function exitPlateLayout(metresWide: number, metresHigh: number, city?: CityStyle) {
  const ratio = metresWide / metresHigh
  const aspect = metresWide > 0 && metresHigh > 0 && Number.isFinite(ratio) ? ratio : 512 / 96
  const widthAtFullHeight = aspect * 96
  const layoutWidth = Math.max(512, widthAtFullHeight)
  const density = exitHeaderScale(city)
  const width = Math.max(1, Math.min(4096, Math.floor(4096 * aspect), Math.round(layoutWidth * density)))
  const height = Math.min(4096, Math.max(1, Math.round(width / aspect)))
  const scale = Math.min(width / layoutWidth, height / 96)
  return { width, height, layoutWidth, scale }
}
