// The identity of a module as a hover ghost. `SceneRenderer.setModulePreview`
// skips a rebuild whose key matches the one it is already drawing, so this has to
// name everything that changes what the ghost *looks like*: a 闸机's lane or fence
// (Tab), a stair's shape, an escalator's direction, a bench's variant and width, a
// track's bound line and power, and the wall pieces' own choices — a 玻璃板's
// size, a 门's variant, a 站名's hand and axis, a 线网图's mount, a 指示牌's own mount
// (the hung board and the wall board are two different pieces in one cell, so a
// palette click between them with the key unchanged would leave the old ghost
// standing under the pointer). A setting left out of here means Tab or a palette
// click redraws nothing and the stale ghost stays under the pointer — which is
// exactly what the 闸机 toggle did until it was named here.
//
// Pure and three-free — and **import-free but for the gate's own predicate**: this is
// read on every pointer move (the 移动 ghost asks it before it rebuilds anything), so it
// stays a leaf that cannot fail on a module the ghost has no other use for. The 指示牌's
// mount is therefore read here as the two words it is, not through `sim/sign.ts`.

import { gateDoorOf } from '../sim/gates.ts'
import { electricalCabinetVariant } from '../sim/electricalCabinets.ts'
import { acUnitVariant } from '../sim/acUnits.ts'
import { trafficLightVariant } from '../sim/trafficLights.ts'
import { STOREY_HEIGHT } from '../sim/constants.ts'
import { trackBedStyle, trackCatenaryStyle } from '../sim/track.ts'
import type { Module } from '../sim/types.ts'

/** The ghost identity of one module, ignoring its id (a ghost is a prototype). */
export function moduleGhostKey(mod: Module): string {
  const incline = mod.type === 'escalator' ? mod.cfg.incline ?? '' : ''
  const align = mod.cfg?.align ?? ''
  const spanAlign = mod.cfg?.spanAlign ?? ''
  return `${modelGhostKey(mod)}:storey:${mod.storeyHeight ?? STOREY_HEIGHT}:${incline}:${mod.ceilingAnchored ?? false}:${align}:${spanAlign}${mod.axis ? ":axis"+mod.axis : ""}${mod.railOffset ? ":offset"+mod.railOffset : ""}`
}

function modelGhostKey(mod: Module): string {
  if (mod.type === 'building') return `building:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.variant}`
  if (mod.type === 'road') return `road:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.w}x${mod.d}:${mod.cfg.direction}:${mod.cfg.roadside ?? 'none'}:${mod.cfg.width??''}:${mod.cfg.angle??''}:${mod.cfg.from?.join(',')??''}:${mod.cfg.to?.join(',')??''}`
  if (mod.type === 'parking-lot') return `parking-lot:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.w}x${mod.d}:${mod.cfg.arrangement}:${mod.cfg.lines !== false}`
  if (mod.type === 'parking-gate') return `parking-gate:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.w}:${mod.cfg?.open === true}`
  if (mod.type === 'sidewalk') return `sidewalk:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.variant ?? 'standard'}:${mod.cfg.flat ? 'flat' : 'raised'}${mod.cfg.patches ? `:${JSON.stringify(mod.cfg.patches)}` : ''}`
  if (mod.type === 'lawn') return `lawn:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.variant ?? 'standard'}:${mod.cfg.flat ? 'flat' : 'raised'}${mod.cfg.patches ? `:${JSON.stringify(mod.cfg.patches)}` : ''}`
  if (mod.type === 'tree') return `tree:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.variant ?? 'ash'}`
  if (mod.type === 'extinguisher') return `extinguisher:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.variant ?? 'standard'}`
  if (mod.type === 'ac-unit') {
    const wf = mod.cfg?.wallFace
    const wfKey = wf ? `:wf:${wf.x},${wf.y},${wf.turn},${wf.lift}` : ''
    return `ac-unit:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${acUnitVariant(mod.cfg?.variant)}:${mod.cfg?.mount ?? 'floor'}${wfKey}`
  }
  if (mod.type === 'electrical-cabinet') return `electrical-cabinet:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${electricalCabinetVariant(mod.cfg.variant)}`
  if (mod.type === 'traffic-light') return `traffic-light:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${trafficLightVariant(mod.cfg?.variant)}`
  if (mod.type === 'fence') return `fence:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.variant ?? 'glass'}`
  if (mod.type === 'hanger') return `hanger:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.w}:${mod.cfg.mount}`
  if (mod.type === 'cctv') return `cctv:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.variant ?? 'bullet'}`
  if (mod.type === 'tvm' || mod.type === 'vending') return `${mod.type}:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.variant ?? 'standard'}`
  if (mod.type === 'clock') return `clock:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg?.variant ?? 'analogue'}`
  if (mod.type === 'tunnel-fixture') return `tunnel-fixture:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.variant}`
  if (mod.type === 'exit-light') return `exit-light:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${JSON.stringify(mod.cfg)}`
  if (mod.type === 'shelf') return `shelf:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.variant ?? 'dark-tall'}`
  if (mod.type === 'checkout') return `checkout:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.variant ?? 'checkout'}:${mod.w ?? 1}`
  if (mod.type === 'tactile' || mod.type === 'floor-mark') return `${mod.type}:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${JSON.stringify(mod.cfg)}`
  if (mod.type === 'roof') return `roof:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.w ?? 1}x${mod.d ?? 1}:${mod.cfg.variant ?? ''}:${mod.cfg.plateSnap ?? ''}:${mod.cfg.finish ?? ''}:${mod.cfg.bottomFinish ?? ''}`
  if (mod.type === 'guidepost' || mod.type === 'parked-vehicle' || mod.type === 'busstop' || mod.type === 'light' || mod.type === 'pillar' || mod.type === 'exit') return `${mod.type}:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${JSON.stringify(mod)}`
  if (mod.type === 'psd-end') return `${mod.type}:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.cfg.psd}:${JSON.stringify(mod.cfg)}`
  if (mod.type === 'booth') return `booth:${mod.x},${mod.y},${mod.z}:${mod.w}x${mod.h}:${mod.cfg.kind ?? 'ticket'}:${mod.cfg.front ?? 0}`
  const span =
    mod.type === 'stair'
      ? `:${mod.to.x},${mod.to.y},${mod.to.z}:${mod.cfg.width}:${mod.cfg.finish ?? ''}:${mod.cfg.stairLift ?? 'none'}`
      : mod.type === 'escalator' || mod.type === 'walkway'
        ? `:${mod.from.x},${mod.from.y},${mod.from.z}>${mod.to.x},${mod.to.y},${mod.to.z}:${mod.cfg.dir}:${mod.cfg.width ?? 1}:${mod.cfg.style ?? ''}`
        : mod.type === 'lift'
          ? `:${mod.from.z}>${mod.to.z}:${mod.rot ?? 0}:${mod.cfg.style ?? 'glass'}:${mod.cfg.size ?? 2}:${(mod.cfg.rises ?? []).join('.')}:${mod.cfg.exitId ?? ''}`
          : mod.type === 'track'
            ? `${mod.diversion ? JSON.stringify(mod.diversion) : mod.junctionSide ?? ""}:${mod.w}x${mod.d ?? 1}:${mod.cfg.line}:${mod.cfg.dir ?? ''}:${mod.cfg.power}:${trackBedStyle(mod)}:${mod.cfg.bridge ? `b:${mod.cfg.bridgeRailing ?? 'railing'}:${trackCatenaryStyle(mod)}:${mod.cfg.bridgeStopper ?? 'none'}:${mod.cfg.bridgeFinish ?? ''}` : mod.cfg.tunnel ? `t:${mod.cfg.tunnelLining ?? 'blocks'}:${mod.cfg.tunnelFinish ?? ''}:${JSON.stringify(mod.cfg.surfaceFinishes ?? {})}` : `p:${mod.cfg.catenaryStyle ?? 'canopy'}:${mod.cfg.alightSide ?? 'both'}:${mod.cfg.boardSide ?? 'both'}:${JSON.stringify(mod.cfg.surfaceFinishes ?? {})}`}`
            : mod.type === 'billboard'
              ? `:${mod.w}:${mod.cfg.variant}`
              : mod.type === 'bench'
                ? `:${mod.w ?? 1}:${mod.cfg.variant}:${mod.cfg.auto ?? false}:${mod.cfg.seatOffset?.join(',') ?? ''}`
                : mod.type === 'gate'
                  ? `:${gateDoorOf(mod)}:${mod.cfg.variant ?? 'old'}:${mod.cfg.dir}`
                  : mod.type === 'glass'
                    ? `:${mod.w}:${mod.cfg.variant}:${mod.cfg.curtainHeight ?? ''}`
                    : mod.type === 'door'
                      ? `:${mod.w}:${mod.cfg.variant}:${mod.cfg.height ?? ''}`
                    : mod.type === 'calligraphy'
                      ? `:${mod.w}:${mod.panelH}:${mod.cfg.style}:${mod.cfg.axis}:${!!mod.cfg.showEnglish}:${mod.cfg.colour ?? ''}:${mod.cfg.pillarId ?? ''}`
                      : mod.type === 'linemap'
                        ? `:${mod.w}:${mod.cfg.mount}`
                        : mod.type === 'sign'
                          // The mount, as the sign's own rules read it: the wall board is
                          // the wall board, and anything else — including a mount a save
                          // does not spell (`DEFAULT_SIGN_MOUNT`, `sim/sign.ts`) — is the
                          // hanging board it is drawn as.
                          ? `:${mod.cfg.mount ?? 'ceiling'}:${mod.cfg.boothId ?? ''}:${JSON.stringify(mod.cfg.bracketFace ?? mod.cfg.boothOffset ?? mod.cfg.bracketOffset ?? {})}`
                          : ''
  const wf = (mod.cfg as { wallFace?: { x: number; y: number; turn: number; lift: number } } | undefined)?.wallFace
  const wfKey = wf ? `:wf:${wf.x},${wf.y},${wf.turn},${wf.lift}` : ''
  if (mod.type === 'monitor') return `monitor:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.w}:${mod.cfg.mount}${wfKey}`
  if (mod.type === 'mirror') return `mirror:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}:${mod.w}x${mod.cfg.height ?? 1}${wfKey}`
  return `${mod.type}:${mod.x},${mod.y},${mod.z}:${mod.rot ?? 0}${span}${wfKey}`
}
