import {t} from '../studio-i18n.js';

const TRACK_DESC_ZH={
 'dream-culture':'梦幻钢琴与轻盈打击乐。',
 'skyline':'梦幻且具电影感的城市氛围。',
 'sunset-plains':'轻柔吉他、温暖铺底与舒缓旋律。',
 'vanilla-sky':'柔和的氛围助眠音乐。',
 'blue-lagoon':'放松的氛围助眠音乐。',
 'caller':'氛围 / 加载界面候选配乐。',
 'monoliths':'氛围 / 加载界面候选配乐。',
 'booya-b':'氛围 / 加载界面候选配乐。',
};

export function setupMusic({ready, engine}) {
 const root=document.getElementById('music-tracks'), player=document.getElementById('music-player');
 const now=document.getElementById('music-now');
 let tracks=[], current=-1, token=0, node;
 player.volume=.35;
 async function play(index) {
  const request=++token;
  try {
   player.pause();
   await ready();
   if(request!==token)return;
   if(!node){node=engine.context.createMediaElementSource(player);node.connect(engine.buses.master);}
   current=(index+tracks.length)%tracks.length;
   const track=tracks[current];
   player.src=new URL('./sounds/music/'+track.file,document.baseURI).href;
   now.textContent=`${track.title} · ${track.author}`;
   root.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===current)));
   await player.play();
  } catch(error) {if(request===token)now.textContent=t(`无法播放此预览：${error.message}。请重试或打开来源链接。`,`Could not play this preview: ${error.message}. Try again or open the source.`);}
 }
 function stop(){++token;player.pause();}
 player.onended=()=>{if(document.getElementById('music-cycle').checked)void play(current+1);};
 player.onerror=()=>{now.textContent=t('音乐无法加载，请尝试其他曲目或打开来源链接。','Music unavailable. Try another track or open its source link.');};
 document.getElementById('music-start').onclick=()=>void play(current<0?0:current);
 document.getElementById('music-next').onclick=()=>{if(tracks.length)void play(current+1);};
 fetch(new URL('./sounds/music/manifest.json',document.baseURI)).then(r=>{if(!r.ok)throw Error(r.status);return r.json();}).then(data=>{
  tracks=data;
  for(const [i,track] of tracks.entries()){
   const card=document.createElement('article');
   const title=document.createElement('h3');title.textContent=track.title;
   const description=document.createElement('p');description.textContent=t(TRACK_DESC_ZH[track.id]??track.description,track.description);
   const button=document.createElement('button');button.textContent=t('▶ 试听','▶ Preview');button.setAttribute('aria-label',t('试听 ','Preview ')+track.title);button.setAttribute('aria-pressed','false');button.onclick=()=>void play(i);
   const source=document.createElement('a');source.href=track.source;source.target='_blank';source.rel='noreferrer';source.textContent=t('完整曲目 / 来源 ↗','Full track / source ↗');
   const credit=document.createElement('small');credit.textContent=track.credit;
   const license=document.createElement('a');license.href=track.licenseUrl;license.target='_blank';license.rel='noreferrer';license.textContent=track.license+(track.license==='CC0'?t(' · 可选署名',' · credit optional'):t(' · 需署名',' · credit required'));
   card.append(title,description,button,source,license,credit);root.append(card);
  }
  document.getElementById('music-start').disabled=false;document.getElementById('music-next').disabled=false;
 }).catch(()=>{now.textContent=t('音乐库加载失败，请刷新页面重试。','Music collection could not load. Refresh to try again.');});
 return {stop};
}
