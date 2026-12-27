import './style.css';
import {SoundEngine} from './audio.js';
import {EFFECTS as effects} from './effects.js';
import {sanitizeMix, spatialMix} from './spatial.js';
import {setupMusic} from './music.js';
import {SPEEDS,TACTICS,sanitizeTactics,defaultTactics,ambientPolicy,trainPass} from './ambient.js';
import {initStudioChrome,setAttr,setText,t} from '../studio-i18n.js';

const EFFECT_I18N=[
 {name:['放置','Place'],label:['轻柔敲击','Soft impact'],hint:['去除沉闷低音，更圆润柔和的落位反馈。','A softer, rounded contact without the heavy thump.']},
 {name:['拾取','Pick'],label:['轻快点选','Digital pick'],hint:['拿起组件时更柔和的电子提示音。','A gentler digital cue as you lift a piece.']},
 {name:['移动','Move'],label:['轻放落位','Set down'],hint:['移动释放时音调更低的落位声。','A lower-pitched set down on move release.']},
 {name:['选中','Select'],label:['毛毡轻点','Felt tap'],hint:['适合连续选中操作的安静毛毡轻击。','A quiet felt tap for repeated selections.']},
 {name:['删除','Delete'],label:['轻刷抹除','Soft brush'],hint:['移除组件时带有刷拭质感的柔和木声。','A soft wooden tap with a brushed texture as a piece leaves.']},
 {name:['拒绝','Refused'],label:['开关咔哒','Switch click'],hint:['操作被拒绝时音调更低的开关提示音。','A lower-pitched switch click for a refused action.']},
];
const TACTIC_I18N={
 natural:{label:['原速原调 / 1×','Normal pitch / 1×'],detail:['保持录音原始播放速度与音高。','Keep the recording at its original speed.']},
 cap2:{label:['最高 2× 加速','Cap at 2×'],detail:['随模拟加速，但最高不超过 2×，音调会随之升高。','Speed up the recording, but never beyond 2×. Pitch rises too.']},
 rate:{label:['全速同步','Full speed'],detail:['播放速度与模拟速度一致，音调随之升高。','Playback rate matches simulation speed. Pitch rises with it.']},
 skip:{label:['跳帧采样 / 保持原调','Skip samples / keep pitch'],detail:['以原调播放短促淡入淡出片段，并随模拟时间跳跃推进。','Play short crossfaded slices at normal pitch, skipping ahead with simulation time.']},
 mute:{label:['静音','Mute'],detail:['在此速度下关闭该声层。','Silence this layer at this speed.']},
};
const PASS_PHASE_ZH={
 'Held at platform':'停靠站台',
 'Between trains':'列车间隔',
 'Arriving':'进站中',
 'At platform':'停靠中',
 'Departing':'出站中',
};
const MIXER_LABELS={
 master:['主音量','Master volume'],
 effects:['交互音效','Interaction effects'],
 ambience:['环境声景','Ambient sound'],
 crowd:['乘客人群','Passengers'],
 train:['列车运行','Trains'],
 traffic:['地面交通','Traffic'],
};

initStudioChrome('sounds');
function applySoundsLocale(){
 setAttr('.page-switch','aria-label','音效工坊分区','Sound studio sections');
 const secLinks=document.querySelectorAll('.page-switch a');
 const secCopy=[['交互音效','Interactions'],['环境声景','Ambience'],['背景音乐','Music'],['音频来源','Sources']];
 secLinks.forEach((a,i)=>{if(secCopy[i])a.textContent=t(secCopy[i][0],secCopy[i][1]);});
 setText('#settings-toggle','混音器','Mixer');
 setText('.intro .eyebrow','车站的声音','THE SOUND OF A STATION');
 setText('.intro h1','音效工坊','Sound Studio');
 setText('.intro p:not(.eyebrow)','试听交互提示音、体验随视角变化的空间环境声，并预览背景音乐候选曲目。','Audition interaction cues, explore a camera-aware soundscape, and preview background music candidates.');
 setText('#enable','开启音频','Enable audio');
 setText('#stop','全部停止','Stop all');
 setText('#status','音频未开启，准备好后点击开始。','Audio is off. Start when you’re ready.');
 setText('#interactions .eyebrow','01 / 交互音效','01 / INTERACTIONS');
 setText('#interactions h2','轻巧操作，清晰反馈。','Small actions, clear feedback.');
 setText('#interactions .tag','6 组精选音效','6 selected sounds');
 setText('#interactions > p.muted','经过柔和调校的精选提示音，点击逐一试听或播放完整建造序列。','Your selected set, tuned for gentler feedback. Tap each action or play the full sequence.');
 setText('#block-icon','▧','▧');
 setText('#last-action','你的下一个建造方块','Your next building block');
 setText('#last-detail','试听放置、拾取、移动或选中音效。','Audition a placement, pick, move, or selection.');
 setText('#sequence','播放建造序列','Building sequence');
 setText('#ambience-section .eyebrow','02 / 环境声景','02 / AMBIENCE');
 setText('#ambience-section h2','从这里聆听车站。','Listen from here.');
 setText('#ambience-section .tag','建议佩戴耳机','Headphones recommended');
 setText('.speed-heading strong','模拟速度','Simulation speed');
 setAttr('#speeds','aria-label','环境声模拟速度','Ambient simulation speed');
 setText('#replay-pass','重放列车进出站','Replay train pass');
 setText('.speed-lab > p.muted','对比各声层在 1×、4×、16× 与 64× 下的表现。列车位置与进出站音量包络随模拟时间同步。','Compare each layer at 1×, 4×, 16×, and 64×. Train movement and its arrival / departure envelope follow simulation time.');
 setText('.tactic-presets > span','在此速度下试听','Try at this speed');
 const presetCopy={natural:['原调原速','Natural pitch'],skip:['列车跳帧采样','Skip train samples'],rate:['全速同步','Full speed'],game:['游戏默认','Current game']};
 document.querySelectorAll('[data-preset]').forEach(btn=>{const pair=presetCopy[btn.dataset.preset];if(pair)btn.textContent=t(pair[0],pair[1]);});
 setText('.tactic-table caption','各声层与模拟速度的播放策略','Playback tactic for each sound and simulation speed');
 setText('.tactic-table thead th:first-child','声层','Sound');
 const speedFootnotes=document.querySelectorAll('.speed-lab > .footnote');
 if(speedFootnotes[1])speedFootnotes[1].textContent=t('原速保持原始录音。最高 2× 与全速同步会升高音调。跳帧采样以原调播放 120 毫秒交叉淡化片段，并随模拟时间推进。独奏可单独监听某一层。','Normal keeps the original recording. Cap at 2× and Full speed also raise pitch. Skip samples plays 120 ms crossfaded slices at original pitch, advancing through the recording with simulation time. Solo isolates one layer.');
 const mapTexts=document.querySelectorAll('#map text');
 if(mapTexts[0])mapTexts[0].textContent=t('地面街道 / 0 米','STREET / +0 m');
 if(mapTexts[1])mapTexts[1].textContent=t('站厅层 / −6 米','CONCOURSE / −6 m');
 if(mapTexts[2])mapTexts[2].textContent=t('站台层 / −8 米','PLATFORM / −8 m');
 const listenerText=document.querySelector('#listener text');
 if(listenerText)listenerText.textContent=t('相机','CAMERA');
 const mapCaps=document.querySelectorAll('.map-caption span');
 if(mapCaps[0])mapCaps[0].textContent=t('↔ 点击 / 拖动移动相机','↔ Click / drag to move camera');
 if(mapCaps[1])mapCaps[1].textContent=t('示意图 · 距离单位为米','Schematic plan · distances in metres');
 const setLabelPrefix=(id,zh,en)=>{
  const input=document.getElementById(id);
  const label=input?.closest('label');
  if(label?.firstChild)label.firstChild.textContent=t(zh,en);
 };
 setLabelPrefix('height','相机高度 ','Camera height ');
 setLabelPrefix('bearing','相机朝向 ','Camera bearing ');
 const motionLabel=document.getElementById('motion')?.closest('label');
 if(motionLabel?.lastChild)motionLabel.lastChild.textContent=' '+t('移动列车','Moving train');
 setText('#ambience','播放场景','Play scene');
 const ambFootnotes=document.querySelectorAll('#ambience-section > .footnote');
 if(ambFootnotes[0])ambFootnotes[0].textContent=t('距离基于相机完整 3D 位置计算，朝向会旋转左右声道。预览不含墙体遮挡与混响。','Distance uses the camera’s full 3D position. Camera bearing rotates stereo left/right. Preview has no wall occlusion or reverberation.');
 setText('#settings .eyebrow','混音器','MIXER');
 setText('#settings h2','音量混合','Mix levels');
 setText('#settings > p.muted','开关各声层。你的混音设置仅保存在当前浏览器中。','Switch each layer on or off. Your mix stays on this browser.');
 setText('#reset','重置混音','Reset mix');
 setText('#settings .note strong','两种聆听方式','Two kinds of listening');
 setText('#settings .note p','交互音效保持稳定清晰的反馈；环境声会随距离衰减，并跟随相机朝向变化。','Interaction sounds provide steady feedback. Ambient sources get quieter with distance and follow the camera’s orientation.');
 setText('#settings > .footnote','研究预览页面，此处的设置与声音不会改变游戏本身。','A research preview. Settings and sounds here do not change the game.');
 setText('#music .eyebrow','03 / 背景音乐','03 / BACKGROUND MUSIC');
 setText('#music h2','留白与空间感。','Room to build. Space to listen.');
 setText('#music .tag','8 首候选配乐','8 music candidates');
 setText('#music > p.muted','柔和开阔的配乐候选，营造类似《都市：天际线》的建造氛围。每首试听为前 90 秒柔和淡出，完整曲目请打开来源链接。','Soft, spacious candidates for a Cities: Skylines-inspired building mood. Each preview is the opening 90 seconds with a gentle fade out. Open the source for the full track.');
 setText('#music-start','播放轮播','Play rotation');
 setText('#music-next','下一首 →','Next →');
 const cycleLabel=document.getElementById('music-cycle')?.closest('label');
 if(cycleLabel?.lastChild)cycleLabel.lastChild.textContent=' '+t('循环播放','Cycle through tracks');
 setText('#music-now','选择一首曲目进行试听。音乐默认较低音量启动，可在下方调节。','Choose a track to preview. Music starts quietly; adjust its volume below.');
 setAttr('#music-player','aria-label','音乐预览播放器','Music preview player');
 const musicFootnotes=document.querySelectorAll('#music > .footnote');
 if(musicFootnotes[0])musicFootnotes[0].textContent=t('音乐受主音量控制；可使用播放器调节音乐音量和暂停。可与环境声景叠加播放，全部停止会同时结束。','Music follows Master volume; use the player for music volume and pause. You can layer it over a scene. Stop all ends both.');
 if(musicFootnotes[1]){
  const link=musicFootnotes[1].querySelector('a');
  if(link)link.textContent=t('音乐来源、署名、节选说明与 SHA-256 校验值 ↗','Music sources, credits, excerpt edits and SHA-256 hashes ↗');
 }
 setText('#library .eyebrow','04 / 音频来源','04 / THE COLLECTION');
 setText('#library h2','开放素材与原始出处。','Open sounds. Known origins.');
 setText('#library .tag','CC0 素材 + 原创柔和提示音','CC0 sources + original soft cues');
 setText('#library > p.muted','所选交互音效结合了 CC0 采样与原创毛毡/木质轻击音效。实地录音为试听候选，可能包含部分背景声。','The selected interaction set combines CC0 samples with original felt and brushed wooden cues. Field recordings are audition candidates, with some background sound baked in.');
 setText('#library details summary','交互音效包与研究笔记','Interaction packs & research notes');
 const detailPs=document.querySelectorAll('#library details > p');
 if(detailPs[0]){
  detailPs[0].innerHTML=t(
   '<a href="https://kenney.nl/assets/interface-sounds" target="_blank" rel="noreferrer">Kenney / 界面音效 ↗</a> — 点击、选中、拾取、移动、删除、拒绝。<a href="https://kenney.nl/assets/impact-sounds" target="_blank" rel="noreferrer">Kenney / 碰撞音效 ↗</a> — 通用、木质与金属放置声以及混凝土脚步声。均为 CC0。',
   '<a href="https://kenney.nl/assets/interface-sounds" target="_blank" rel="noreferrer">Kenney / Interface Sounds ↗</a> — clicks, selection, pick, move, delete, refusal. <a href="https://kenney.nl/assets/impact-sounds" target="_blank" rel="noreferrer">Kenney / Impact Sounds ↗</a> — generic, wood and metal placements, concrete footsteps. Both CC0.'
  );
 }
 if(detailPs[1]){
  const btn=detailPs[1].querySelector('button');
  if(btn)btn.textContent=t('▶ 混凝土脚步声备用','▶ Concrete footstep reserve');
 }
 if(detailPs[2]){
  detailPs[2].innerHTML=t(
   '完整文件名、下载地址、作者、许可与 SHA-256 校验值：<a href="./sounds/manifest.json">素材清单 ↗</a>。<a href="./sounds/soft-manifest.json">原创柔和提示音 ↗</a>。设计与集成方案：<a href="./sounds/RESEARCH.md">研究笔记 ↗</a>。',
   'Full file names, download URLs, authors, licenses and SHA-256 hashes: <a href="./sounds/manifest.json">collection manifest ↗</a>. <a href="./sounds/soft-manifest.json">Original soft cues ↗</a>. Design and integration proposal: <a href="./sounds/RESEARCH.md">research notes ↗</a>.'
  );
 }
 const footer=document.querySelector('footer');
 if(footer){
  footer.innerHTML=t(
   '车站设计师 <span>音效工坊 · 游戏集成前预览</span>',
   'STATION DESIGNER <span>Sound studio · Preview before game integration</span>'
  );
 }
}
applySoundsLocale();
const $=id=>document.getElementById(id);
const audio=new SoundEngine();
const music=setupMusic({ready,engine:audio});
let mix=sanitizeMix(null);
try {mix=sanitizeMix(JSON.parse(localStorage.getItem('metro-sound-study')));}catch{}
const listener={x:0,y:8,z:12,bearing:0};
const sources=[
 {id:'crowd',label:t('乘客人群','Passengers'),color:'#78866b',x:-15,y:-6,z:0,reference:12,radius:95,file:'crowd.mp3'},
 {id:'train',label:t('列车','Train'),color:'#64869b',x:0,y:-8,z:25,reference:10,radius:130,file:'train.mp3'},
 {id:'traffic',label:t('地面交通','Traffic'),color:'#ac8d5c',x:15,y:0,z:-35,reference:14,radius:150,file:'traffic.mp3'},
];
const scenarios=[
 {name:t('安静站厅','Quiet concourse'),detail:t('站厅内有少量乘客，无列车与地面交通声。','A small crowd in the concourse. Train and street layers are absent.'),weights:[.45,0,0],camera:[0,8,12]},
 {name:t('早晚高峰','Rush hour'),detail:t('繁忙的站厅人群、经过的列车以及远处的街道交通。','A busy concourse, passing train, and distant street traffic.'),weights:[1,.85,.6],camera:[0,8,12]},
 {name:t('列车进站','Platform arrival'),detail:t('站台层以运行列车为主，周围伴随候车乘客声。','At platform level, a moving train dominates with passengers nearby.'),weights:[.55,1,.15],camera:[0,-5,20]},
 {name:t('街道入口','Street entrance'),detail:t('地面以交通声为主，地下车站声音显得更远。','Traffic at the surface, with the station sounding farther below.'),weights:[.3,.3,1],camera:[12,3,-25]},
];
let scene=1,playing=false,starting=false,run=0,sequenceRun=0;
let speed=1,solo=null,travel=0,tactics=defaultTactics();
try{tactics=sanitizeTactics(JSON.parse(localStorage.getItem('metro-sound-tactics-v2')));}catch{}
function saveTactics(){try{localStorage.setItem('metro-sound-tactics-v2',JSON.stringify(tactics));}catch{}}
function policy(id){return ambientPolicy(tactics[id][speed],speed);}
function applyTactics(){for(const s of sources)audio.loops.get(s.id)?.setPolicy(policy(s.id));updateSpatial();}
function drawTactics(){
 $('speeds').innerHTML=SPEEDS.map(value=>`<button data-speed="${value}" aria-pressed="${value===speed}">${value}×</button>`).join('');
 $('speeds').querySelectorAll('button').forEach(button=>button.onclick=()=>{speed=Number(button.dataset.speed);drawTactics();applyTactics();});
 $('tactics').innerHTML=sources.map(s=>`<tr><th scope="row">${s.label}<button class="solo" data-solo="${s.id}" aria-pressed="${solo===s.id}" aria-label="${t(`独奏 ${s.label}`,`Solo ${s.label}`)}">${t('独奏','Solo')}</button></th>${SPEEDS.map(value=>`<td class="${value===speed?'active-speed':''}"><select data-tactic="${s.id}" data-at-speed="${value}" aria-label="${t(`${s.label} 在 ${value}× 的策略`,`${s.label} tactic at ${value}×`)}">${TACTICS.map(tc=>{const loc=TACTIC_I18N[tc.id];return `<option value="${tc.id}" ${tactics[s.id][value]===tc.id?'selected':''}>${loc?t(loc.label[0],loc.label[1]):tc.label}</option>`;}).join('')}</select></td>`).join('')}</tr>`).join('');
 $('tactics').querySelectorAll('select').forEach(select=>select.onchange=()=>{tactics[select.dataset.tactic][select.dataset.atSpeed]=select.value;saveTactics();drawTactics();applyTactics();});
 $('tactics').querySelectorAll('[data-solo]').forEach(button=>button.onclick=()=>{solo=solo===button.dataset.solo?null:button.dataset.solo;drawTactics();updateSpatial();});
 $('tactic-details').innerHTML=sources.map(s=>{const tactic=TACTICS.find(tc=>tc.id===tactics[s.id][speed]);const loc=TACTIC_I18N[tactic.id];return `<p><strong>${s.label} · ${speed}×</strong><span>${loc?t(loc.detail[0],loc.detail[1]):tactic.detail}</span></p>`;}).join('');
}
document.querySelectorAll('[data-preset]').forEach(button=>button.onclick=()=>{
 const preset=button.dataset.preset,defaults=defaultTactics();
 for(const s of sources)tactics[s.id][speed]=preset==='game'?defaults[s.id][speed]:preset==='skip'?(s.id==='train'?'skip':defaults[s.id][speed]):preset;
 saveTactics();drawTactics();applyTactics();
});
function replayPass(){travel=0;audio.loops.get('train')?.replay();updateSpatial();}
$('replay-pass').onclick=replayPass;
$('replay-pass').before($('ambience'));
function status(text){$('status').textContent=text;}
function fail(error){status(t(`音频不可用：${error.message}。请重试点击“开启音频”。`,`Audio unavailable: ${error.message}. Try Enable audio again.`));console.error(error);}
async function ready(){await audio.enable(mix);$('enable').textContent=t('音频已开启','Audio enabled');}
$('enable').onclick=()=>ready().then(()=>status(t('就绪。点击任意交互音效或播放场景。','Ready. Tap an interaction or play a scene.'))).catch(fail);
function persist(){try{localStorage.setItem('metro-sound-study',JSON.stringify(mix));}catch{}audio.apply(mix);}
function drawMixer(){
 $('mixer').innerHTML=Object.entries(mix).map(([id,v])=>{const pair=MIXER_LABELS[id];const label=pair?t(pair[0],pair[1]):id;return `<div class="mixer-row"><label class="mix-title"><input type="checkbox" data-enable="${id}" ${v.enabled?'checked':''}>${label}</label><output id="${id}-value">${Math.round(v.volume*100)}%</output><input aria-label="${t(`${label}音量`,`${id} volume`)}" type="range" min="0" max="100" value="${v.volume*100}" data-volume="${id}"></div>`;}).join('');
 $('mixer').querySelectorAll('[data-enable]').forEach(el=>el.onchange=()=>{mix[el.dataset.enable].enabled=el.checked;persist();});
 $('mixer').querySelectorAll('[data-volume]').forEach(el=>el.oninput=()=>{mix[el.dataset.volume].volume=Number(el.value)/100;$(el.dataset.volume+'-value').textContent=el.value+'%';persist();});
}
drawMixer();$('reset').onclick=()=>{mix=sanitizeMix(null);drawMixer();persist();};
$('settings-toggle').onclick=()=>{const hidden=$('settings').hidden=!$('settings').hidden;$('settings-toggle').setAttribute('aria-expanded',String(!hidden));document.querySelector('.workspace').classList.toggle('settings-hidden',hidden);};
document.querySelectorAll('.page-switch a').forEach(link=>link.addEventListener('click',()=>{document.querySelectorAll('.page-switch a').forEach(a=>a.classList.toggle('active',a===link));}));
$('effects').innerHTML=effects.map(({name,icon,hint,label},i)=>{const loc=EFFECT_I18N[i];const n=loc?t(loc.name[0],loc.name[1]):name;const h=loc?t(loc.hint[0],loc.hint[1]):hint;const l=loc?t(loc.label[0],loc.label[1]):label;return `<article class="effect"><button class="effect-play" data-effect="${i}" aria-label="${t(`播放${n}`,`Play ${n}`)}"><span>${icon}</span>${n} <small>▶</small></button><p>${h}</p><div class="chosen-sound">${l}</div></article>`;}).join('');
async function effect(i){
 const epoch=audio.epoch;await ready();if(epoch!==audio.epoch)return;await audio.play(effects[i].file,'effects',{epoch});
 const loc=EFFECT_I18N[i];
 const n=loc?t(loc.name[0],loc.name[1]):effects[i].name;
 const h=loc?t(loc.hint[0],loc.hint[1]):effects[i].hint;
 const l=loc?t(loc.label[0],loc.label[1]):effects[i].label;
 $('last-action').textContent=n;$('last-detail').textContent=h;$('block-icon').textContent=effects[i].icon;
 status(`${n} · ${l}`);
}
$('effects').querySelectorAll('button').forEach(button=>button.onclick=()=>effect(Number(button.dataset.effect)).catch(fail));
$('sequence').onclick=async()=>{const token=++sequenceRun;try{await ready();for(const i of [0,3,1,2,4,5]){if(token!==sequenceRun)return;await effect(i);await new Promise(r=>setTimeout(r,450));}}catch(error){fail(error);}};
function stop(){++run;++sequenceRun;playing=false;starting=false;music.stop();audio.stop();$('ambience').textContent=t('播放场景','Play scene');status(t('已停止所有声音。','All sounds stopped.'));}
$('stop').onclick=stop;
$('scenarios').innerHTML=scenarios.map((s,i)=>`<button data-scene="${i}" aria-pressed="${i===scene}">${s.name}</button>`).join('');
$('scenarios').querySelectorAll('button').forEach(button=>button.onclick=()=>{
 scene=Number(button.dataset.scene);const c=scenarios[scene].camera;[listener.x,listener.y,listener.z]=c;
 $('height').value=listener.y;updateScene();updateSpatial();
});
function updateScene(){
 $('scenario-description').textContent=scenarios[scene].detail;
 $('scenarios').querySelectorAll('button').forEach((button,i)=>button.setAttribute('aria-pressed',String(i===scene)));
}
updateScene();
$('ambience').onclick=async()=>{
 if(playing||starting){stop();return;}
 audio.stop();
 starting=true;const token=++run;$('ambience').textContent=t('取消加载','Cancel loading');status(t('正在加载本地环境录音…','Loading local field recordings…'));
 try{
  await ready();if(token!==run)return;
  // Install only after every buffer is ready; cancellation cannot leak a late loop.
  await Promise.all(sources.map(s=>audio.load(s.file)));if(token!==run)return;
  for(const s of sources){const voice=await audio.ambient(s.file,s.id,policy(s.id));if(token!==run){voice?.stop();return;}}
  travel=0;
  playing=true;starting=false;$('ambience').textContent=t('停止场景','Stop scene');updateSpatial();status(t('场景播放中。拖动相机位置改变空间听感。','Scene playing. Move the camera to change what you hear.'));
 }catch(error){if(token===run){stop();fail(error);}}
};
const svgNS='http://www.w3.org/2000/svg';
sources.forEach(s=>{
 const group=document.createElementNS(svgNS,'g');group.id='marker-'+s.id;
 group.innerHTML=`<circle r="32" fill="${s.color}" opacity=".12"/><circle r="7" fill="${s.color}"/><text x="14" y="-8">${s.label.toUpperCase()}</text>`;
 $('source-markers').append(group);
});
$('sources').innerHTML=sources.map(s=>`<div><span class="dot" style="background:${s.color}"></span><strong>${s.label}</strong><span id="distance-${s.id}"></span><meter id="level-${s.id}" min="0" max="1" value="0" aria-label="${t(`${s.label}距离增益`,`${s.label} distance gain`)}"></meter></div>`).join('');
function updateSpatial(){
 const pass=trainPass(travel,$('motion').checked);sources[1].x=pass.x;
 const phaseText=t(PASS_PHASE_ZH[pass.phase]??pass.phase,pass.phase);
 const soloText=solo?t(` · 独奏 ${sources.find(s=>s.id===solo).label}`,` · Solo ${sources.find(s=>s.id===solo).label}`):'';
 $('pass-status').textContent=t(
  `${speed}× 模拟 · ${phaseText} · 已模拟 ${travel.toFixed(1)} 秒${soloText}`,
  `${speed}× simulation · ${phaseText} · ${travel.toFixed(1)} simulated seconds${soloText}`
 );
 const px=x=>380+x*7.6,pz=z=>175+z*3.5;
 $('listener').setAttribute('transform',`translate(${px(listener.x)} ${pz(listener.z)})`);
 $('heading').setAttribute('transform',`rotate(${-listener.bearing*180/Math.PI})`);
 $('height-value').textContent=`${listener.y} ${t('米','m')}`;$('bearing-value').textContent=`${Math.round(listener.bearing*180/Math.PI)}°`;
 sources.forEach((s,i)=>{
  const spatial=spatialMix(listener,s,s),gain=spatial.gain*scenarios[scene].weights[i]*(s.id==='train'?pass.gain:1)*(solo&&solo!==s.id?0:1)*(policy(s.id).mode==='mute'?0:1);
  const voice=audio.loops.get(s.id);
  if(voice){const ct=audio.context.currentTime;voice.tick();voice.level.gain.setTargetAtTime(gain*.65,ct,s.id==='train'?.015:.08);voice.pan.pan.setTargetAtTime(spatial.pan,ct,.025);}
  $('marker-'+s.id).setAttribute('transform',`translate(${px(s.x)} ${pz(s.z)})`);
  $('distance-'+s.id).textContent=`${spatial.distance.toFixed(1)} ${t('米','m')} · ${Math.round(gain*100)}%`;
  $('level-'+s.id).value=gain;
 });
}
$('height').oninput=()=>{listener.y=Number($('height').value);updateSpatial();};
$('bearing').oninput=()=>{listener.bearing=Number($('bearing').value)*Math.PI/180;updateSpatial();};
$('motion').onchange=updateSpatial;
function move(event){const rect=$('map').getBoundingClientRect();listener.x=Math.max(-50,Math.min(50,((event.clientX-rect.left)/rect.width*760-380)/7.6));listener.z=Math.max(-50,Math.min(50,((event.clientY-rect.top)/rect.height*350-175)/3.5));updateSpatial();}
$('map').onpointerdown=event=>{if(event.button!==0)return;$('map').setPointerCapture(event.pointerId);move(event);};
$('map').onpointermove=event=>{if($('map').hasPointerCapture(event.pointerId))move(event);};
// Keyboard alternative to map drag; the visible controls cover height and bearing.
$('map').setAttribute('tabindex','0');$('map').setAttribute('aria-label',t('车站声音地图。拖动或使用方向键每次移动相机两米。','Camera sound map. Drag or use arrow keys to move the camera by two metres.'));
$('map').onkeydown=event=>{const d={ArrowLeft:[-2,0],ArrowRight:[2,0],ArrowUp:[0,-2],ArrowDown:[0,2]}[event.key];if(d){event.preventDefault();listener.x=Math.max(-50,Math.min(50,listener.x+d[0]));listener.z=Math.max(-50,Math.min(50,listener.z+d[1]));updateSpatial();}};
let last=0;
function frame(now){const dt=Math.min((now-last)/1000,.25);last=now;if(playing){if($('motion').checked)travel+=dt*speed;updateSpatial();}requestAnimationFrame(frame);}
drawTactics();requestAnimationFrame(frame);updateSpatial();
const recordingInfo=[
 ['crowd',t('车站人群','Station crowd'),'mrrap4food','619010',t('车站环境底噪录音；人声与交通声可能重叠，适合作为人群区域声源，而非单个乘客。','A recorded station bed; voices and transport can overlap. Use as a crowd-area source, not individual passengers.')],
 ['train',t('地铁 / 地下列车','Subway / underground'),'Syphon64','135209',t('格拉斯哥地铁实地录音。本预览采用循环播放，正式版进出站建议使用剪辑后的单次片段。','A Glasgow subway recording. For this preview it loops; a final arrival/departure should use edited one-shot regions.')],
 ['traffic',t('轻度街道交通','Light street traffic'),'ViaTorci','66794',t('路边录制的车流声。使用宽范围道路声源比每辆车单独发声更自然。','A roadside recording with passing vehicles. A broad road source is more convincing than a source on every car.')],
];
$('recordings').innerHTML=recordingInfo.map(([id,title,author,soundId,description])=>`<article><p class="eyebrow">${t('实地录音 / CC0','FIELD RECORDING / CC0')}</p><h3>${title}</h3><p>${description}</p><button data-recording="${id}">${t('▶ 试听录音','▶ Audition recording')}</button><a href="https://freesound.org/people/${author}/sounds/${soundId}/" target="_blank" rel="noreferrer">${author} / Freesound ↗</a><small id="duration-${id}">${t('高品质 MP3 预览 · 本地副本','HQ MP3 preview · local copy')}</small></article>`).join('');
$('recordings').querySelectorAll('button').forEach(button=>button.onclick=async()=>{try{stop();const epoch=audio.epoch;await ready();if(epoch!==audio.epoch)return;await audio.play(button.dataset.recording+'.mp3',button.dataset.recording,{gain:.65,epoch});const label=sources.find(s=>s.id===button.dataset.recording)?.label??button.dataset.recording;status(t(`正在居中试听${label}录音，点击“全部停止”可结束播放。`,`Auditioning ${button.dataset.recording} recording, centered. Stop all ends playback.`));}catch(error){fail(error);}});
document.querySelectorAll('[data-sample]').forEach(button=>button.onclick=async()=>{try{const epoch=audio.epoch;await ready();if(epoch===audio.epoch){await audio.play(button.dataset.sample,'effects',{epoch});status(t('正在试听混凝土脚步声。','Auditioning concrete footstep.'));}}catch(error){fail(error);}});
document.addEventListener('visibilitychange',()=>{if(document.hidden){stop();audio.context?.suspend();}});
