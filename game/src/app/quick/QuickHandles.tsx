import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { LuArrowLeftRight, LuArrowUpDown, LuCheck, LuLayers, LuMagnet, LuMove, LuRotateCcw, LuScan, LuX } from 'react-icons/lu'
import { t } from '../../sim/i18n.ts'
import { tracksOnly, deg, heading, previewSpan } from '../../sim/quickBuild.ts'
import { snappedRun, trackSockets, type TrackSocket } from '../../build/quickSnap.ts'
import { quickPlacement } from '../../build/quickTemplate.ts'
import type { SceneRenderer } from '../../render/scene.ts'
import { useStore } from '../store.ts'
import { confirmQuick } from './QuickBuild.tsx'

const NO_SOCKETS: ReturnType<typeof trackSockets> = []
type Handle = 'turn' | 'lift' | 'height' | 'width'
type Gesture = { handle: Handle; cx:number; cy:number; start:number; x:number; y:number; angle:number; height:number; width:number; level:number }

export function QuickHandles({sceneRef}:{sceneRef:RefObject<SceneRenderer|null>}) {
  const root = useRef<HTMLDivElement>(null)
  const ends = useRef<(HTMLButtonElement|null)[]>([])
  const draft = useStore(s=>s.quick)
  const station = useStore(s=>s.station)
  const z = useStore(s=>s.activeZ)
  const line = useStore(s=>s.railLineId)
  const {blocked,spec,data,openData,snap,x,y} = quickPlacement(station,draft,z,line)
  const platform = !tracksOnly(spec)
  const sockets = platform ? NO_SOCKETS : trackSockets(station,z,line)
  const opposite=snap && sockets.find(s=>s.pair[0]===snap.pair[0] && s.end!==snap.end)
  const choose=(socket:TrackSocket)=>{
    if(socket===snap) {
      useStore.getState().patchQuick({snap:undefined,x,y})
      return
    }
    const centre=snappedRun(socket,draft.spec)
    useStore.getState().patchQuick({snap:socket.id,x:centre.x,y:centre.y})
    sceneRef.current?.framePreview(centre.x+.5,centre.y+.5,z+1,previewSpan(centre.spec)*1.3)
  }
  const drag = useRef<Gesture|null>(null)
  const [live,setLive] = useState<{angle:number;level:number;handle:Handle}|null>(null)
  const angle = live?.angle ?? spec.angle
  const level = live?.level ?? z
  useEffect(()=>{
    let frame = 0
    function project() {
      const point = sceneRef.current?.sectionScreenPoint([x+.5,y+.5,z+1])
      if (root.current && point) root.current.style.transform = `translate(${point[0]}px,${point[1]}px)`
      if (point) ends.current.forEach((button,i)=>{
        const socket=sockets[i]
        if (!button || !socket) return
        const pos = sceneRef.current?.sectionScreenPoint([socket.x+.5,socket.y+.5,z+1])
        button.hidden=!pos
        if (pos) button.style.transform = `translate(${pos[0]-point[0]}px,${pos[1]-point[1]}px)`
      })
      frame = requestAnimationFrame(project)
    }
    project()
    return ()=>cancelAnimationFrame(frame)
  },[sceneRef,x,y,z,sockets])

  function start(e:PointerEvent<HTMLButtonElement>,handle:Handle) {
    if (e.button !== 0 || !root.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const {left:cx,top:cy} = root.current.getBoundingClientRect()
    drag.current = {handle,cx,cy,start:Math.atan2(cy-e.clientY,e.clientX-cx),x:e.clientX,y:e.clientY,
      angle:spec.angle,height:spec.height,width:spec.width,level:z}
  }

  function move(e:PointerEvent<HTMLButtonElement>,release=false) {
    const d = drag.current
    if (!d) return
    const steps = Math.round((d.y-e.clientY)/12)
    let turn = d.angle, lift = d.level
    if (d.handle === 'turn') {
      const delta = (Math.atan2(d.cy-e.clientY,e.clientX-d.cx)-d.start)/deg
      turn = heading(d.angle+(release && !live && Math.abs(delta)<.5 ? 15 : delta))
    } else if (d.handle === 'lift') {
      lift = Math.min(100,Math.max(-100,d.level+steps))
    } else if (d.handle === 'width') {
      const width = Math.min(64,Math.max(platform?6:0,d.width+Math.round((e.clientX-d.x)/12)))
      if (width !== spec.width) {
        useStore.getState().patchQuick({spec:{...spec,width}})
      }
    } else {
      const height = Math.min(11,Math.max(5,d.height+steps))
      if (height !== spec.height) useStore.getState().patchQuick({spec:{...spec,height}})
    }
    if (release) {
      reset()
      if (turn !== spec.angle) useStore.getState().patchQuick({spec:{...spec,angle:turn}})
      if (lift !== z) useStore.getState().setActiveZ(lift)
    } else {
      if (turn === angle && lift === level && d.handle !== 'height' && d.handle !== 'width') return
      setLive({angle:turn,level:lift,handle:d.handle})
      sceneRef.current?.transformQuick(x,y,(turn-d.angle)*deg,lift-z)
    }
  }

  function reset() {
    if (!drag.current) return
    drag.current = null
    setLive(null)
    sceneRef.current?.transformQuick(x,y,0,0)
  }
  const events = (handle:Handle) => ({
    onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>start(e,handle),
    onPointerMove:(e:PointerEvent<HTMLButtonElement>)=>move(e),
    onPointerUp:(e:PointerEvent<HTMLButtonElement>)=>move(e,true),
    onLostPointerCapture:reset,
  })
  const delta = (spec.angle-angle)*deg
  return <div className="quickOverlay" data-blocked={blocked && !live} data-drag={live?.handle}>
    <div className="quickAnchor" data-snapped={!!snap} ref={root}>
      {sockets.map((socket,i)=>
        <button key={socket.id} ref={b=>{ ends.current[i]=b }} className="quickEnd"
          title={t(socket===snap?'quick_detach':'quick_snap')} aria-pressed={socket===snap}
          onClick={()=>choose(socket)}>
          <LuMagnet/>
        </button>)}
      <div className="quickGrab" title={t('quick_move')}><LuMove/></div>
      <div className="quickXY">{t('quick_xy',x,y)}</div>
      {snap ? <button className="quickRelease" title={t('quick_detach')}
        onClick={()=>useStore.getState().patchQuick({snap:undefined,x,y})}>
        <LuMagnet/>{t('quick_snapped')} · {t('quick_offset_angle',spec.width,angle)} <LuX/>
      </button> : <>
      <button className="quickTurn" title={t('quick_turn')} {...events('turn')}
        style={{transform:`translate(${105*(Math.cos(delta)-1)}px,${105*Math.sin(delta)}px)`}}>
        <LuRotateCcw/>{angle}°
      </button>
      <button className="quickLift" title={t('quick_lift')} {...events('lift')}>
        <LuLayers/>{level} m
      </button>
      <button className="quickWidth" title={t(platform?'quick_width':'quick_gap')} {...events('width')}>
        <LuArrowLeftRight/>{t(platform?'quick_width':'quick_gap')} {spec.width} m
      </button>
      {platform && <button className="quickRise" title={t('quick_rise')} {...events('height')}>
        <LuArrowUpDown/>{t('quick_height')} {spec.height} m
      </button>}
      </>}
    </div>
    <div className="quickBar">
      <button title={t('quick_fit')} onClick={()=>sceneRef.current?.framePreview(x+.5,y+.5,z+1,previewSpan(spec)*(snap?1.3:1.1))}><LuScan/></button>
      {opposite && <button className="quickOpposite" title={t('quick_switch_end')} onClick={()=>choose(opposite)}>
        <LuArrowLeftRight/>{t('quick_switch_end')}
      </button>}
      {data.cells.length!==openData.cells.length && <button aria-pressed={!!draft.roof} title={t('quick_roof')}
        onClick={()=>useStore.getState().patchQuick({roof:!draft.roof})}><LuLayers/>{t('quick_roof')}</button>}
      <span>{blocked && !live ? t('quick_blocked') : snap ? t('quick_snap_active') : sockets.length ? t('quick_snap_hint') : t('quick_hint')}</span>
      <button className="quickConfirm" disabled={blocked || !!live} title={t('quick_place')} onClick={confirmQuick}><LuCheck/>{t('quick_place')}</button>
      <button title={t('quick_cancel')} onClick={()=>useStore.getState().setTool('select')}><LuX/></button>
    </div>
  </div>
}
