import { INK, VehicleKit } from './VehicleKit.ts'

/** Six-metre cab-over delivery chassis. Local +Y is the front bumper. */
export function buildRoadTruck(k: VehicleKit, box: boolean) {
  const { rubber, glass, paint, pale, metal, lamp, tail, amber } = INK
  k.box(rubber, [0, 0, .53], [1.36, 5.68, .27])
  k.loft(paint, [[1.02,.94,.82,2.29], [1.23,1,.8,2.38],
    [2.48,1,.8,2.36], [2.72,.955,.77,2.26], [2.88,.91,.76,1.41]])
  k.panel(glass, [[-.876,2.881,1.44], [-.848,2.739,2.22], [.848,2.739,2.22], [.876,2.881,1.44]])
  k.box(paint, [0,2.64,.699], [1.9,.48,.406])
  k.box(metal, [0,2.83,.46], [1.94,.22,.215])
  k.box(rubber, [0,2.888,.92], [1.18,.036,.49])
  for (let i = 0; i < 4; i++) k.box(metal, [0,2.91,.78+i*.098], [1.12,.022,.028])
  k.box(metal, [0,-2.78,.426], [2,.12,.13])
  k.box(metal, [0,-.99,.841], [2.12,3.94,.127])
  const top = box ? 3.14 : 1.36
  if (box) k.box(pale, [0,-.99,2.01], [2.08,3.9,2.24])
  else k.box(paint, [0,.92,1.45], [2.11,.09,1.16])
  for (const s of [-1,1]) {
    for (const y of [-1.84,1.93]) {
      k.wheel(.898*s, y, .38, .24)
      k.box(rubber, [.9*s,y-.431,.531], [.29,.046,.529])
      k.box(rubber, [.9*s,y+.431,.531], [.29,.046,.529])
      k.box(rubber, [.9*s,y,.79], [.29,.9,.06])
    }
    const x = 1.006*s
    k.sidePanel(glass, -s, [[x,1.24,1.52],[x,2.48,1.44],[x,2.45,2.22],[x,1.24,2.22]])
    k.box(rubber, [x,1.43,1.37], [.04,.19,.049])
    k.box(metal, [s,1.24,.57], [.19,.42,.058])
    k.box(lamp, [s*.776,2.89,.788], [.305,.045,.172])
    k.box(amber, [s*.787,2.89,.929], [.299,.045,.058])
    k.rod(rubber, [s,2.45,2.18], [s*1.21,2.61,2.05], .023)
    k.box(rubber, [s*1.21,2.61,1.9], [.162,.11,.35])
    k.box(glass, [s*1.21,2.55,1.9], [.14,.014,.32])
    k.box(tail, [s*.83,-2.95,.686], [.28,.06,.12])
    k.box(box ? pale : paint, [s*.526,-2.958,(top+.91)/2], [1.03,.045,top-.91])
    k.rod(metal, [s*.31,-2.987,.946], [s*.31,-2.987,top-.04], .018)
    k.box(metal, [s*.42,-2.99,1.11], [.251,.015,.041])
    if (!box) k.box(paint, [s*1.03,-.99,1.122], [.041,3.9,.45])
    for (const z of [.932,top]) k.box(metal, [s*1.05,-.99,z], [.05,3.94,.057])
    for (const y of [-2.92,.94]) k.box(metal, [s*1.05,y,(top+.9)/2], [.054,.072,top-.9])
    if (k.low) continue
    k.rod(rubber, [s*.53,2.91,1.39], [s*.53-.35,2.864,1.57], .014)
    for (let y=-2.73; y<.94; y+=box ? .19 : .52)
      k.box(box ? pale : metal, [s*1.048,y,(top+.92)/2], [.038,.046,top-.958])
    for (let i=0; i<14; i++) k.box(i%2 ? tail : pale, [s*1.077,-2.81+i*.28,1.025], [.016,.28,.061])
    for (const z of [.419,.62]) k.box(metal, [s*.987,.14,z], [.054,1.89,.066])
    for (const y of [-.62,.9]) k.box(metal, [s*.955,y,.58], [.05,.06,.46])
  }
}
