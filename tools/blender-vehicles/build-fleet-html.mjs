// Rebuild .preview/Guangzhou-Fleet.html by embedding fresh base64 GLBs from .preview/vehicles/*.glb,
// plus idempotently wiring a 12-city selector (default Guangzhou) that live-updates BOTH
// GA 36-2018 city/EV/gas license plates AND researched 12-city transit bus liveries!
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  PARKED_VEHICLES,
  CITY_PLATE_RULES,
  PLATE_STYLE_BY_VARIANT,
  CITY_BUS_LIVERIES,
} from '../../game/src/sim/parkedVehicles.ts'

const htmlPath = resolve('.preview/Guangzhou-Fleet.html')
const glbDir = resolve('.preview/vehicles')
const marker = '<script type="application/json" id="assets">'

const CITY_OPTIONS = [
  ['guangzhou', 'Guangzhou · 粤A', 'GUANGZHOU', 'Guangzhou'],
  ['shenzhen',  'Shenzhen · 粤B',  'SHENZHEN',  'Shenzhen'],
  ['shanghai',  'Shanghai · 沪',   'SHANGHAI',  'Shanghai'],
  ['beijing',   'Beijing · 京',    'BEIJING',   'Beijing'],
  ['chengdu',   'Chengdu · 川A/G', 'CHENGDU',   'Chengdu'],
  ['chongqing', 'Chongqing · 渝',  'CHONGQING', 'Chongqing'],
  ['wuhan',     'Wuhan · 鄂A/W',   'WUHAN',     'Wuhan'],
  ['nanjing',   'Nanjing · 苏A',   'NANJING',   'Nanjing'],
  ['tianjin',   'Tianjin · 津',    'TIANJIN',   'Tianjin'],
  ['hangzhou',  'Hangzhou · 浙A',  'HANGZHOU',  'Hangzhou'],
  ['xian',      "Xi'an · 陕A/U",   "XI'AN",     "Xi'an"],
  ['zhengzhou', 'Zhengzhou · 豫A/V', 'ZHENGZHOU', 'Zhengzhou'],
]

const CITY_BUS_TITLES = {
  guangzhou: { 'bus-orange': 'Orange bus',             'bus-mosaic': 'Mosaic bus',             'bus-red': 'Red bus' },
  shenzhen:  { 'bus-orange': 'Blue-white city bus',    'bus-mosaic': 'Green-blue city bus',    'bus-red': 'Gold-blue express bus' },
  shanghai:  { 'bus-orange': 'Bashi green bus',        'bus-mosaic': 'Pudong blue-slate bus',  'bus-red': 'Bashi red bus' },
  beijing:   { 'bus-orange': 'Sky-blue city bus',      'bus-mosaic': 'Heritage green-gold bus','bus-red': 'Changan crimson bus' },
  chengdu:   { 'bus-orange': 'Chengdu blue bus',       'bus-mosaic': 'Green-blue city bus',    'bus-red': 'BRT crimson bus' },
  chongqing: { 'bus-orange': 'Mountain blue bus',      'bus-mosaic': 'River-slate city bus',   'bus-red': 'Gold-blue express bus' },
  wuhan:     { 'bus-orange': 'Wuhan green bus',        'bus-mosaic': 'River blue-green bus',   'bus-red': 'Yangtze gold-red bus' },
  nanjing:   { 'bus-orange': 'Jiangnan sky bus',       'bus-mosaic': 'Emerald-blue city bus',  'bus-red': 'Nanjing crimson bus' },
  tianjin:   { 'bus-orange': 'Tianjin burgundy bus',   'bus-mosaic': 'Blue-burgundy city bus', 'bus-red': 'Haihe red-gold bus' },
  hangzhou:  { 'bus-orange': 'West Lake teal bus',     'bus-mosaic': 'Teal-blue city bus',     'bus-red': 'Qiantang crimson bus' },
  xian:      { 'bus-orange': "Chang'an azure bus",     'bus-mosaic': 'Green-azure city bus',   'bus-red': 'Tang crimson-gold bus' },
  zhengzhou: { 'bus-orange': 'Central Plains green bus','bus-mosaic': 'Bronze-slate city bus', 'bus-red': 'BRT maroon bus' },
}

let html = readFileSync(htmlPath, 'utf8')
const start = html.indexOf(marker)
if (start < 0) throw new Error(`Missing assets script tag in ${htmlPath}`)
const end = html.indexOf('</script>', start)
if (end < 0) throw new Error(`Missing closing </script> tag in ${htmlPath}`)

const existing = JSON.parse(html.slice(start + marker.length, end))
const updated = {}
let totalGlbBytes = 0

for (const { variant } of PARKED_VEHICLES) {
  const entry = existing[variant]
  if (!entry || !Array.isArray(entry) || entry.length < 2) {
    throw new Error(`Missing viewer label entry for variant "${variant}" in ${htmlPath}`)
  }
  const glbPath = resolve(glbDir, `${variant}.glb`)
  const bytes = readFileSync(glbPath)
  if (bytes.length < 12 || bytes.toString('ascii', 0, 4) !== 'glTF') {
    throw new Error(`Invalid GLB header in ${glbPath}`)
  }
  totalGlbBytes += bytes.length
  updated[variant] = [entry[0], entry[1], bytes.toString('base64')]
}

let head = html.slice(0, start)
let tail = html.slice(end)

// Strip previous idempotent injections if re-running on an already-patched HTML.
head = head.replace(/\/\*__CITY_CSS_S__\*\/[\s\S]*?\/\*__CITY_CSS_E__\*\//g, '')
head = head.replace(/<div id="pickers">[\s\S]*?<select id="select"/g, '<select id="select"')
head = head.replace(/<\/select><\/div><!--__PICKERS_E__-->/g, '</select>')
head = head.replace(/<select id="city"[\s\S]*?<\/select>/g, '')
tail = tail.replace(/<button id="plate"[^>]*>.*?<\/button>/g, '')
tail = tail.replace(/\/\*__PLATE_HOOK_S__\*\/[\s\S]*?\/\*__PLATE_HOOK_E__\*\//g, '')
tail = tail.replace(/\/\*__PLATE_BTN_S__\*\/[\s\S]*?\/\*__PLATE_BTN_E__\*\//g, '')
tail = tail.replace(/<script id="plate-runtime">[\s\S]*?<\/script>/g, '')

// 1. Wrap City + Vehicle selectors in a non-overlapping flex container.
head = head.replace(
  '</style>',
  '/*__CITY_CSS_S__*/#pickers{position:fixed;right:5%;top:5%;display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:flex-end;z-index:2}#pickers select{position:static;right:auto;top:auto;padding:12px 16px;font:500 14px system-ui;color:white;background:#11202bd9;border:1px solid #fff4;border-radius:10px}@media(max-width:600px){#pickers{top:15%;flex-direction:column;align-items:flex-end;gap:8px}}/*__CITY_CSS_E__*/</style>',
)
const citySelectHtml = '<div id="pickers"><select id="city" aria-label="City">' +
  CITY_OPTIONS.map(([id, label]) => `<option value="${id}">${label}</option>`).join('') +
  '</select>'
if (!head.includes('<select id="select"')) throw new Error('Could not find vehicle select in Guangzhou-Fleet.html')
head = head.replace(/(<select id="select"[\s\S]*?<\/select>)/, citySelectHtml + '$1</div><!--__PICKERS_E__-->')

// 2. Add "Plate" button to the bottom pill nav.
tail = tail.replace(
  '<button id="reset">Reset</button>',
  '<button id="plate" title="Generate random plate for active city">Plate</button><button id="reset">Reset</button>',
)

// 3. Hook vehicle load, city switch, & "Plate" button cleanly into the viewer script.
const ruAnchor = 'Cu(`select`).dataset.loaded=e,Lu()'
if (!tail.includes(ruAnchor)) throw new Error('Could not find Ru(e) anchor in Guangzhou-Fleet.html')
tail = tail.replace(
  ruAnchor,
  'Cu(`select`).dataset.loaded=e,/*__PLATE_HOOK_S__*/window.__applyFleetCity&&window.__applyFleetCity(e,Pu.root,!1),/*__PLATE_HOOK_E__*/Lu()',
)

const btnAnchor = 'Cu(`reset`).onclick=()=>Bu(.875,.167)'
if (!tail.includes(btnAnchor)) throw new Error('Could not find reset button anchor in Guangzhou-Fleet.html')
tail = tail.replace(
  btnAnchor,
  btnAnchor + '/*__PLATE_BTN_S__*/,Cu(`plate`).onclick=()=>{if(Pu&&Iu&&window.__applyFleetCity){window.__applyFleetCity(Iu,Pu.root,!0);Mu=!0}},Cu(`city`).onchange=()=>{if(Pu&&Iu&&window.__applyFleetCity){window.__applyFleetCity(Iu,Pu.root,!0);Mu=!0}},window.__refreshFleetCity=()=>{if(Pu&&Iu&&window.__applyFleetCity){window.__applyFleetCity(Iu,Pu.root,!0);Mu=!0}},window.__selectFleetVehicle=v=>{if(wu[v]){ku=1;Ru(v);}}/*__PLATE_BTN_E__*/',
)

// 4. Inject 12-city GA 36-2018 random license plate + researched bus livery runtime.
const cityLabels = Object.fromEntries(CITY_OPTIONS.map(([id, , upper]) => [id, upper]))
const cityNames = Object.fromEntries(CITY_OPTIONS.map(([id, , , title]) => [id, title]))
const plateScript = `<script id="plate-runtime">(function(){
const STYLES=${JSON.stringify(PLATE_STYLE_BY_VARIANT)};
const CITY_RULES=${JSON.stringify(CITY_PLATE_RULES)};
const BUS_LIVERIES=${JSON.stringify(CITY_BUS_LIVERIES)};
const CITY_LABELS=${JSON.stringify(cityLabels)};
const CITY_NAMES=${JSON.stringify(cityNames)};
const BUS_TITLES=${JSON.stringify(CITY_BUS_TITLES)};
const LETTERS='ABCDEFGHJKLMNPQRSTUVWXYZ',DIGITS='0123456789';
const assigned=new Map();
let lastPlate='',lastVariant='',lastCity='guangzhou';
const pick=s=>s[Math.floor(Math.random()*s.length)];
function randCode(style){
  const d=()=>pick(DIGITS),l=()=>pick(LETTERS);
  if(style==='ev-small')return Math.random()<0.65?'D'+l()+d()+d()+d()+d():'D'+d()+d()+d()+d()+d();
  if(style==='phev-small')return Math.random()<0.55?'F'+l()+d()+d()+d()+d():'F'+d()+d()+d()+d()+d();
  if(style==='ev-large')return d()+d()+d()+d()+d()+'D';
  const ps=[()=>l()+d()+d()+d()+l(),()=>d()+l()+d()+d()+d(),()=>l()+l()+d()+d()+d(),()=>d()+d()+l()+d()+d(),()=>d()+d()+d()+l()+l()];
  return ps[Math.floor(Math.random()*ps.length)]();
}
function rr(c,x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.lineTo(x+w-r,y);c.quadraticCurveTo(x+w,y,x+w,y+r);c.lineTo(x+w,y+h-r);c.quadraticCurveTo(x+w,y+h,x+w-r,y+h);c.lineTo(x+r,y+h);c.quadraticCurveTo(x,y+h,x,y+h-r);c.lineTo(x,y+r);c.quadraticCurveTo(x,y,x+r,y);c.closePath();}
function draw(style,prov,cityL,code){
  const w=512,h=160,cv=document.createElement('canvas');cv.width=w;cv.height=h;
  const c=cv.getContext('2d');
  const smallNev=style==='ev-small'||style==='phev-small',largeNev=style==='ev-large',blue=style==='gas-small';
  if(smallNev){const g=c.createLinearGradient(0,0,0,h);g.addColorStop(0,'#f7fbf8');g.addColorStop(.24,'#eff7f2');g.addColorStop(.45,'#9ce4b5');g.addColorStop(.68,'#36c269');g.addColorStop(1,'#27ad59');c.fillStyle=g;c.fillRect(0,0,w,h);}
  else if(largeNev){const sx=Math.round(w*.31);const yg=c.createLinearGradient(0,0,0,h);yg.addColorStop(0,'#f9d028');yg.addColorStop(1,'#e8b612');c.fillStyle=yg;c.fillRect(0,0,sx,h);const gg=c.createLinearGradient(0,0,0,h);gg.addColorStop(0,'#44d076');gg.addColorStop(1,'#27ae59');c.fillStyle=gg;c.fillRect(sx,0,w-sx,h);}
  else if(blue){const bg=c.createLinearGradient(0,0,0,h);bg.addColorStop(0,'#1a53b8');bg.addColorStop(.5,'#1549a6');bg.addColorStop(1,'#103b8c');c.fillStyle=bg;c.fillRect(0,0,w,h);}
  else{const yg=c.createLinearGradient(0,0,0,h);yg.addColorStop(0,'#f8ce24');yg.addColorStop(.5,'#f4c418');yg.addColorStop(1,'#e3b00f');c.fillStyle=yg;c.fillRect(0,0,w,h);}
  const fg=blue?'#f6f8fc':'#11151a',pad=Math.round(h*.055),rad=Math.round(h*.085);
  c.strokeStyle=fg;c.lineWidth=Math.max(3,Math.round(h*.028));rr(c,pad,pad,w-pad*2,h-pad*2,rad);c.stroke();
  c.fillStyle=blue?'rgba(255,255,255,.28)':'rgba(17,21,26,.24)';
  for(const fx of[.22,.78])for(const fy of[.135,.865]){c.beginPath();c.arc(w*fx,h*fy,h*.022,0,Math.PI*2);c.fill();}
  const is8=smallNev||largeNev,cy=h*.525,zh=Math.round(h*.62),an=Math.round(h*.74);
  c.fillStyle=fg;c.textAlign='center';c.textBaseline='middle';
  c.save();c.translate(w*(is8?.098:.108),cy);c.scale(.68,1);c.font='900 '+zh+'px "SimHei","Noto Sans SC","Microsoft YaHei",sans-serif';c.fillText(prov,0,0);c.restore();
  c.save();c.translate(w*(is8?.218:.24),cy+h*.015);c.scale(.74,1);c.font='900 '+an+'px "Arial Narrow","Bahnschrift","Microsoft YaHei",sans-serif';c.fillText(cityL,0,0);c.restore();
  const dx=w*(is8?.294:.324);
  if(smallNev){const r=h*.068;c.strokeStyle='#187c3f';c.lineWidth=Math.max(2,h*.018);c.beginPath();c.arc(dx,cy,r,0,Math.PI*2);c.stroke();c.fillStyle='#1d964b';c.beginPath();c.arc(dx,cy,r*.48,0,Math.PI*2);c.fill();c.fillStyle=fg;}
  else{c.beginPath();c.arc(dx,cy,h*.042,0,Math.PI*2);c.fill();}
  const cs=code.split(''),x0=w*(is8?.372:.415),x1=w*(is8?.918:.9),st=cs.length>1?(x1-x0)/(cs.length-1):0,sx=is8?.72:.78;
  c.font='900 '+an+'px "Arial Narrow","Bahnschrift","Segoe UI",sans-serif';
  for(let i=0;i<cs.length;i++){c.save();c.translate(x0+st*i,cy+h*.015);c.scale(sx,1.03);c.fillText(cs[i],0,0);c.restore();}
  return cv;
}
window.__applyFleetCity=function(variant,root,force){
  const cityEl=document.getElementById('city');
  const city=(cityEl&&CITY_RULES[cityEl.value])?cityEl.value:'guangzhou';
  lastCity=city;lastVariant=variant;
  const sub=document.getElementById('subtitle');
  if(sub)sub.textContent=(CITY_LABELS[city]||'GUANGZHOU')+'   /   STREET FLEET';
  document.title=(CITY_NAMES[city]||'Guangzhou')+' \u2022 Street fleet';
  if(cityEl)cityEl.dataset.city=city;
  // Sync bus option labels in the vehicle selector to match active city liveries.
  const sel=document.getElementById('select');
  const titles=BUS_TITLES[city]||BUS_TITLES.guangzhou;
  if(sel){
    for(const opt of sel.options){
      if(titles[opt.value])opt.textContent=titles[opt.value];
    }
  }
  // 1. Apply researched 12-city transit bus livery overrides (restoring exact Guangzhou colors when back on guangzhou).
  const isBus=variant==='bus-orange'||variant==='bus-red'||variant==='bus-mosaic';
  if(isBus){
    const nm=document.getElementById('name');
    if(nm&&titles[variant])nm.textContent=titles[variant];
  }
  if(isBus&&root){
    const livery=BUS_LIVERIES[city]&&BUS_LIVERIES[city][variant];
    root.traverse(o=>{
      if(!o.isMesh||!o.material)return;
      const m=o.material,n=m.name;
      if(n!=='paint'&&n!=='pale'&&n!=='accent'&&n!=='contrast')return;
      if(m.userData.gzHex===undefined)m.userData.gzHex=m.color.getHex();
      const target=(city==='guangzhou')?m.userData.gzHex:(livery&&livery[n]!==undefined?livery[n]:m.userData.gzHex);
      m.color.setHex(target);
      m.needsUpdate=true;
    });
  }
  // 2. Apply city-matched GA 36-2018 random EV/PHEV/Gas/Large-EV/Diesel license plate.
  const btn=document.getElementById('plate');
  const style=STYLES[variant];
  if(btn)btn.style.display=style?'':'none';
  if(!style||!root){lastPlate='';return;}
  const rule=CITY_RULES[city]||CITY_RULES.guangzhou;
  const key=city+':'+variant;
  let info=assigned.get(key);
  if(force||!info){
    const pool=(variant==='taxi'||variant==='taxi-yellow')?rule.taxi:isBus?rule.bus:rule.regular;
    info={prov:rule.province,cityL:pick(pool),code:randCode(style)};
    assigned.set(key,info);
  }
  lastPlate=info.prov+info.cityL+'·'+info.code;
  if(btn)btn.dataset.plate=lastPlate;
  const canvas=draw(style,info.prov,info.cityL,info.code);
  root.traverse(o=>{if(!o.isMesh||!o.material||o.material.name!=='plate'||!o.material.map)return;o.material.map.image=canvas;o.material.map.needsUpdate=true;});
};
window.__setFleetCity=function(city){
  const el=document.getElementById('city');
  if(el&&CITY_RULES[city]){el.value=city;if(window.__refreshFleetCity)window.__refreshFleetCity();}
};
window.__getFleetPlate=function(){return lastPlate;};
window.__getFleetState=function(){return {city:lastCity,variant:lastVariant,plate:lastPlate,name:document.getElementById('name')?.textContent||'',subtitle:document.getElementById('subtitle')?.textContent||''};};
})();</script>`

tail = tail.replace('</html>', plateScript + '</html>')

const out = head + marker + JSON.stringify(updated) + tail
const tmpPath = `${htmlPath}.tmp`
writeFileSync(tmpPath, out, 'utf8')
renameSync(tmpPath, htmlPath)
console.log(
  `Rebuilt ${htmlPath}: ${Object.keys(updated).length} vehicles x ${CITY_OPTIONS.length} cities, ` +
  `${(totalGlbBytes / (1024 * 1024)).toFixed(2)} MiB GLB -> ${(Buffer.byteLength(out, 'utf8') / (1024 * 1024)).toFixed(2)} MiB HTML`,
)
