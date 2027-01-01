import { type ReactNode, useState, useEffect, useRef } from 'react'
import { LuBlocks, LuCheck, LuChevronDown, LuChevronRight, LuMagnet, LuLock, LuMinus, LuPlus, LuX } from 'react-icons/lu'
import { t } from '../../sim/i18n.ts'
import { bands, tracksOnly, type QuickSource, endStyles, minimumRun, finishes, heading, layouts, room, type Layout, type Prefab } from '../../sim/quickBuild.ts'
import { trackSockets } from '../../build/quickSnap.ts'
import { placeQuick, quickPlacement } from '../../build/quickTemplate.ts'
import { useStore } from '../store.ts'
import { REVEAL_SETTLE_MS } from '../rail/helpers.ts'
import './quick.css'

export function confirmQuick() {
  const st = useStore.getState()
  if (st.tool !== 'quick') return
  const next = placeQuick(st.station,st.quick,st.activeZ,st.railLineId)
  if (next === st.station) return
  st.commit(next)
  if (!st.hideUI && !tracksOnly(st.quick.spec)) st.setAutoCeiling(!st.quick.roof)
  st.setTool('select')
}

function Diagram({layout}: {layout: Layout}) {
  const rows = bands({...room('platform',layout),width:7},4)
  const total = rows.reduce((sum,b)=>sum+b.width,0)
  let y = 1
  return <svg viewBox="0 0 72 28">{rows.map((b,i)=>{
    const h = b.width*26/total
    const top = y
    y += h
    return <g key={i} transform={`translate(${b.z ? 9 : 3},${top})`}>
      {b.rail ? <path d={`M0 ${h*.3}h60M0 ${h*.7}h60`} stroke="currentColor" strokeWidth=".8" opacity=".7"/>
        : <rect y=".5" width="60" height={h-1} rx="1" fill="currentColor"/>}
    </g>
  })}</svg>
}

function Measure({ label,value,min,max,step=1,change,unit='m' }: {
  label:string; value:number; min:number; max:number; step?:number; change:(n:number)=>void; unit?:string
}) {
  const [edit,setEdit] = useState<string|null>(null)
  const apply = (n:number) => change(Math.min(max, Math.max(min,Math.round(n))))
  return <div className="quickMeasure">
    <span>{label}</span>
    <button disabled={value<=min} aria-label={label+' −'} onClick={()=>apply(value-step)}><LuMinus/></button>
    <label><input aria-label={label} type="number" value={edit ?? value} min={min} max={max}
      onChange={e=>setEdit(e.target.value)} onKeyDown={e=>{ if (e.key === 'Enter') e.currentTarget.blur() }}
      onBlur={()=>{ if(edit) apply(+edit); setEdit(null) }}/>{unit}</label>
    <button disabled={value>=max} aria-label={label+' +'} onClick={()=>apply(value+step)}><LuPlus/></button>
  </div>
}

function Junctions({p,update}:{p:Prefab;update:(patch:Partial<Prefab>)=>void}) {
  if (!tracksOnly(p)) return <label className="quickFurnish"><input type="checkbox" checked={p.tracks}
    onChange={e=>update({tracks:e.target.checked})}/>{t('quick_tracks')}</label>
  return <div className="quickJunctions">
    <div className="quickRoutes">
      {endStyles.filter(s=>s!=='none').map(style=><button key={style} data-route={style} aria-pressed={p.end===style}
          title={t(`quick_${style}`)} aria-label={t(`quick_${style}`)} onClick={()=>update({end:style})}>
          <svg viewBox="0 0 36 22" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
              <path d="M2 3V19" opacity=".45" strokeWidth="3"/>
                {style!=='mergeBottom' && <path d="M3 5H34"/>}
                {style!=='mergeTop' && <path d="M3 17H34"/>}
                {(style==='mergeTop'||style==='cross') && <path d="M3 17C16 17 18 5 31 5"/>}
                {(style==='mergeBottom'||style==='cross') && <path d="M3 5C16 5 18 17 31 17"/>}
          </svg>
        </button>)}
    </div>
    <Measure label={t('quick_length')} value={p.run} min={minimumRun(p)} max={240} change={run=>update({run})}/>
  </div>
}

function Panel() {
  const panel = useRef<HTMLDivElement>(null)
  const station = useStore(s=>s.station)
  const draft = useStore(s=>s.quick)
  const z = useStore(s=>s.activeZ)
  const id = useStore(s=>s.railLineId)
  const {spec:p,line,blocked,snap,x,y} = quickPlacement(station,draft,z,id)
  const platform = !tracksOnly(p)
  const hasLine=!!line
  const extended=!platform
  const structure=(level:number)=>t(level<0?'quick_tube':level>0?'quick_viaduct':'quick_grade')
  useEffect(()=>{
    const reveal=()=> {
      const node=panel.current?.parentElement
      if (node?.closest('.subMenu.open')) node.scrollIntoView({block:'nearest'})
    }
    const timer=window.setTimeout(reveal,REVEAL_SETTLE_MS)
    return ()=>window.clearTimeout(timer)
  },[hasLine,p.source,extended])
  const update = (patch:Partial<Prefab>) => {
    const spec = {...(snap ? draft.spec : p),...patch}
    spec.angle = heading(spec.angle)
    useStore.getState().patchQuick({spec})
  }
  return <div className="quickPanel" ref={panel}>
    {!line && <p className="quickPrompt">{t('quick_line_prompt')}</p>}
    {line && platform && <div className="quickService">
      <div title={t('quick_fixed')}><LuLock/>{t('train_formation',line.stock,line.cars)}<b>{p.length} m</b></div>
    </div>}
    {line && <>
    {snap && <button className="quickDetach" onClick={()=>useStore.getState().patchQuick({snap:undefined,x,y})}>
      <LuMagnet/>{t('quick_snapped')} · {t('quick_detach')}<LuX/>
    </button>}
    {platform && <div className="quickKits">{layouts.map(choice=>
      <button key={choice} data-kit={choice} aria-pressed={p.layout===choice} onClick={()=>update({layout:choice})}>
        <Diagram layout={choice}/>{t(`quick_${choice}`)}
      </button>)}</div>}
    {snap ? <div className="quickStructure"><span>{t('quick_gap')} {p.width} m</span><strong>{t('quick_offset_angle',z,p.angle)}</strong></div> : <>
    <Measure label={t(platform?'quick_width':'quick_gap')} value={p.width} min={platform?6:0} max={64} change={width=>update({width})}/>
    {platform && <Measure label={t('quick_height')} value={p.height} min={5} max={11} change={height=>update({height})}/>}
    <Measure label={t('quick_z')} value={z} min={-100} max={100} change={v=>useStore.getState().setActiveZ(v)}/>
    <Measure label={t('quick_angle')} value={p.angle} min={0} max={359} unit="°" change={angle=>update({angle})}/>
    </>}
    {extended && <div className="quickStructure">{t('quick_structure')}<strong>{structure(z)}</strong></div>}
    <Junctions p={p} update={update}/>
    {platform && <>
    <div className="quickFinishes">{finishes.map(f=><button key={f} data-finish={f} aria-pressed={p.finish===f}
      onClick={()=>update({finish:f})}><i/>{t(`quick_${f}`)}</button>)}</div>
    <label className="quickFurnish"><input type="checkbox" checked={p.furnished}
      onChange={e=>update({furnished:e.target.checked})}/>{t('quick_furnished')}</label></>}
    <div className="quickActions">
      <button disabled={blocked} onClick={confirmQuick}><LuCheck/>{t('quick_place')}</button>
      <button title={t('quick_cancel')} onClick={()=>useStore.getState().setTool('select')}><LuX/></button>
    </div>
    </>}
  </div>
}

export function QuickBuild({source,active,lineTiles}:{source:QuickSource;active:boolean;lineTiles:ReactNode}) {
  function toggle() {
    const st = useStore.getState()
    if (active) {
      if (source==='bridge') st.setModuleType('bridge')
      st.setTool(source==='bridge'?'module':source==='platform'?'rail':'tunnel')
      return
    }
    const previous=st.quick.spec
    const spec:Prefab = source==='platform'
      ? {...(tracksOnly(previous)?room('platform'):previous),source,angle:st.buildAxis,start:'none',end:'none'}
      : {...room('platform'),source,angle:st.buildAxis,width:6,end:'parallel'}
    if (tracksOnly(spec) && !trackSockets(st.station,st.activeZ,st.railLineId).length) {
      if (source==='tunnel' && st.activeZ>=0) st.setActiveZ(-5)
      if (source==='bridge' && st.activeZ<0) st.setActiveZ(5)
    }
    st.patchQuick({spec,roof:false,snap:undefined})
    st.setTool('quick')
  }
  return <><div className="quickBuild">
    <button data-tile="quick" data-source={source} aria-expanded={active} onClick={toggle}>
      <LuBlocks/>{t('quick_title')}{active?<LuChevronDown/>:<LuChevronRight/>}
    </button>
  </div>
  {active && lineTiles}
  {active && <div className="quickBuild"><ActivePanel source={source}/></div>}
  </>
}

// Collapsing InlinePanel retains the old children until its animation finishes.
function ActivePanel({source}:{source:QuickSource}) {
  const active=useStore(s=>s.tool==='quick' && (s.quick.spec.source??'platform')===source)
  return active ? <Panel/> : null
}
